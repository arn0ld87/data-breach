import type {
  CompletionResult,
  DiskSpec,
  ExecResult,
  FileSpec,
  ManEntry,
  Proc,
  ProcSpec,
  ProgramHandler,
  Shell,
  ShellEvents,
  ShellOptions,
  ShellSnapshot,
  StatInfo,
  VfsView,
} from './types';
import type { CmdCtx, CmdDef, RunEnv } from './ctx';
import { getopt } from './ctx';
import { ParseError, parse, wordIs } from './parser';
import type { ListItem, Pipeline, SimpleCmd, Word } from './parser';
import { Vfs } from './vfs';
import type { DirNode, FileNode, VNode } from './vfs';
import { FsErr, basename, errMsg, fnmatchRe, hash, nameCmp } from './util';
import { fsCommands } from './commands/fs';
import { textCommands } from './commands/text';
import { procCommands } from './commands/proc';
import { sysCommands } from './commands/sys';
import { archiveCommands } from './commands/archive';
import { HELP_CATEGORIES, builtinMan, renderMan, renderUsage } from './man';

/** Game clock start: Mar 14 2088, 04:41:00 UTC. */
const BASE_TIME = Date.UTC(2088, 2, 14, 4, 41, 0);
const MAX_DEPTH = 16;
const HIST_CAP = 200;

interface IO {
  stdin: string;
  stdinTerm: boolean;
  stdoutTerm: boolean;
  out(s: string): void;
  err(s: string): void;
}

interface Base {
  out(s: string): void;
  err(s: string): void;
  stdoutTerm: boolean;
}

interface Pending {
  items: ListItem[];
  idx: number;
  code: number;
  attempts: number;
  env: RunEnv;
}

type Sink = { kind: 'term' } | { kind: 'err' } | { kind: 'pipe' } | { kind: 'null' } | { kind: 'file'; node: FileNode };

const NO_SUDO = new Set(['cd', 'export', 'unset', 'source', '.', 'history', 'exit', 'logout', 'type']);
const KEYWORDS = new Set(['if', 'then', 'else', 'elif', 'fi', 'for', 'while', 'until', 'do', 'done', 'case', 'esac', 'function', 'in']);
const SBIN = new Set(['killall', 'reboot', 'shutdown']);

function trimNl(s: string): string {
  return s.endsWith('\n') ? s.slice(0, -1) : s;
}

function escGlob(s: string): string {
  return s.replace(/[*?[\]\\]/g, '\\$&');
}

function hasUnescapedGlob(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\') {
      i++;
      continue;
    }
    if (s[i] === '*' || s[i] === '?' || s[i] === '[') return true;
  }
  return false;
}

function unescapeGlob(s: string): string {
  return s.replace(/\\(.)/g, '$1');
}

function toProc(p: ProcSpec): Proc {
  const first = p.command.trim().split(/\s+/)[0] ?? '';
  const name = basename(first.replace(/^\[(.*)\]$/, '$1')) || first;
  const cpu = p.cpu ?? 0;
  return {
    pid: p.pid,
    user: p.user,
    command: p.command,
    name,
    cpu,
    mem: p.mem ?? 0,
    tty: p.tty ?? '?',
    stat: p.stat ?? (cpu > 50 ? 'R' : 'S'),
    ignoresTerm: !!p.ignoresTerm,
    protected: !!p.protected,
  };
}

const DEFAULT_DISKS: DiskSpec[] = [
  { filesystem: '/dev/sda1', sizeKb: 41_943_040, usedKb: 15_728_640, mount: '/' },
  { filesystem: 'tmpfs', sizeKb: 2_097_152, usedKb: 1_024, mount: '/tmp' },
];

export class ShellImpl implements Shell {
  readonly hostname: string;
  readonly user: string;
  readonly home: string;
  vfs: Vfs;
  cwdPath: string;
  oldpwd: string | null = null;
  hist: string[] = [];
  histOffset = 0;
  env: Record<string, string> = {};
  procs: Proc[] = [];
  disks: DiskSpec[] = [];
  sudoPassword?: string;
  sudoAuthed = false;
  lastCode = 0;
  readonly shellPid: number;
  readonly startTime: number;
  readonly fs: VfsView;

  private t0 = Date.now();
  private programs = new Map<string, ProgramHandler>();
  private custom = new Map<string, { handler: ProgramHandler; man?: ManEntry }>();
  private listeners: Partial<Record<keyof ShellEvents, Set<(p: never) => void>>> = {};
  private pending: Pending | null = null;
  private psPid: number;
  private chunks: string[] = [];
  private clearFlag = false;
  private followRes: { lines: string[]; intervalMs: number } | null = null;
  private scriptExit: number | null = null;
  private commands: Record<string, CmdDef>;

  constructor(options: ShellOptions, snapshot?: ShellSnapshot) {
    this.hostname = options.hostname;
    this.user = options.user;
    this.home = this.normAbs(options.home);
    this.sudoPassword = options.sudoPassword;
    this.shellPid = 2000 + (hash(options.hostname) % 900);
    this.psPid = this.shellPid + 150;
    this.startTime = BASE_TIME - 20 * 60 * 1000;
    this.vfs = new Vfs(this.user, () => this.now(), (path) => this.emit('fs', { path }));
    this.cwdPath = this.home;
    this.commands = { ...fsCommands, ...textCommands, ...procCommands, ...sysCommands, ...archiveCommands, ...this.shellCommands() };
    if (snapshot) this.loadSnapshot(snapshot, options);
    else this.init(options);
    this.fs = this.makeView();
  }

  private normAbs(p: string): string {
    const parts = p.split('/').filter((x) => x && x !== '.');
    return '/' + parts.join('/');
  }

  // ------------------------------------------------------------ setup

  private init(o: ShellOptions): void {
    const vfs = this.vfs;
    const silent = vfs.onChange;
    vfs.onChange = () => {};
    vfs.loadSpec(vfs.root, o.fs ?? {}, this.user);
    this.ensureDir('/dev', 'root', 0o755);
    const dev = vfs.tryGet('/dev') as DirNode;
    if (!dev.children.has('null')) {
      const n = vfs.newFile('null', 'root', '', 0o666, dev);
      n.dev = 'null';
      dev.children.set('null', n);
    }
    if (!vfs.tryGet('/tmp')) this.ensureDir('/tmp', 'root', 0o1777);
    if (!vfs.tryGet('/root')) this.ensureDir('/root', 'root', 0o700);
    // home: parents root-owned, home owned by user
    const parts = this.home.split('/').filter(Boolean);
    let cur = '';
    parts.forEach((part, i) => {
      cur += '/' + part;
      if (!vfs.tryGet(cur)) this.ensureDir(cur, i === parts.length - 1 ? this.user : 'root', 0o755);
    });
    vfs.onChange = silent;
    this.env = {
      HOME: this.home,
      USER: this.user,
      LOGNAME: this.user,
      SHELL: '/bin/bash',
      PATH: '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin',
      PWD: this.home,
      HOSTNAME: this.hostname,
      TERM: 'xterm-256color',
      LANG: 'C.UTF-8',
      ...(o.env ?? {}),
    };
    this.procs = (o.processes ?? []).map(toProc);
    this.disks = (o.disks ?? DEFAULT_DISKS).map((d) => ({ ...d }));
    this.cwdPath = this.home;
  }

  private ensureDir(path: string, owner: string, mode: number): void {
    const idx = path.lastIndexOf('/');
    const parent = this.vfs.tryGet(idx <= 0 ? '/' : path.slice(0, idx)) as DirNode;
    const name = path.slice(idx + 1);
    const d = this.vfs.newDir(name, owner, mode, parent);
    parent.children.set(name, d);
  }

  private loadSnapshot(s: ShellSnapshot, o: ShellOptions): void {
    if (!s || typeof s !== 'object') throw new Error('bad snapshot');
    const fsj = s.fs as Record<string, unknown> | undefined;
    if (!fsj || typeof fsj !== 'object' || fsj.type !== 'dir') throw new Error('bad snapshot fs');
    const root = this.vfs.fromJson(fsj, '', null);
    if (root.kind !== 'dir') throw new Error('bad root');
    this.vfs.root = root;
    const str = (v: unknown, d: string) => (typeof v === 'string' ? v : d);
    const env = s.env && typeof s.env === 'object' ? (s.env as Record<string, unknown>) : {};
    this.env = {};
    for (const [k, v] of Object.entries(env)) if (typeof v === 'string') this.env[k] = v;
    this.hist = Array.isArray(s.history) ? (s.history as unknown[]).filter((x): x is string => typeof x === 'string').slice(-HIST_CAP) : [];
    const procs = Array.isArray(s.processes) ? (s.processes as unknown[]) : [];
    this.procs = procs
      .filter((p): p is Record<string, unknown> => !!p && typeof p === 'object' && typeof (p as Proc).pid === 'number' && typeof (p as Proc).command === 'string')
      .map((p) => {
        const base = toProc({ pid: p.pid as number, user: str(p.user, 'root'), command: p.command as string });
        return {
          ...base,
          name: str(p.name, base.name),
          cpu: typeof p.cpu === 'number' ? p.cpu : 0,
          mem: typeof p.mem === 'number' ? p.mem : 0,
          tty: str(p.tty, '?'),
          stat: str(p.stat, 'S'),
          ignoresTerm: !!p.ignoresTerm,
          protected: !!p.protected,
        };
      });
    const disks = Array.isArray(s.disks) ? (s.disks as DiskSpec[]) : o.disks ?? DEFAULT_DISKS;
    this.disks = disks.filter((d) => d && typeof d.mount === 'string').map((d) => ({ ...d }));
    const cwd = str(s.cwd, this.home);
    const cn = this.vfs.tryGet(cwd);
    this.cwdPath = cn && cn.kind === 'dir' ? cwd : this.vfs.tryGet(this.home) ? this.home : '/';
    this.oldpwd = typeof s.oldpwd === 'string' ? s.oldpwd : null;
    this.lastCode = typeof s.lastCode === 'number' ? s.lastCode : 0;
  }

  serialize(): ShellSnapshot {
    return JSON.parse(
      JSON.stringify({
        version: 1,
        fs: this.vfs.toJson(),
        cwd: this.cwdPath,
        oldpwd: this.oldpwd,
        history: this.hist.slice(-HIST_CAP),
        env: this.env,
        processes: this.procs,
        disks: this.disks,
        lastCode: this.lastCode,
      }),
    ) as ShellSnapshot;
  }

  // ------------------------------------------------------------ public API

  get cwd(): string {
    return this.cwdPath;
  }

  get history(): string[] {
    return this.hist;
  }

  get processes(): Proc[] {
    return this.procs;
  }

  now(): number {
    return BASE_TIME + (Date.now() - this.t0);
  }

  getPrompt(): string {
    let d = this.cwdPath;
    if (d === this.home) d = '~';
    else if (d.startsWith(this.home + '/')) d = '~' + d.slice(this.home.length);
    return `${this.user}@${this.hostname}:${d}${this.user === 'root' ? '#' : '$'} `;
  }

  on<K extends keyof ShellEvents>(event: K, cb: (payload: ShellEvents[K]) => void): () => void {
    const set = (this.listeners[event] ??= new Set()) as unknown as Set<(p: ShellEvents[K]) => void>;
    set.add(cb);
    return () => {
      set.delete(cb);
    };
  }

  private emit<K extends keyof ShellEvents>(event: K, payload: ShellEvents[K]): void {
    const set = this.listeners[event] as unknown as Set<(p: ShellEvents[K]) => void> | undefined;
    if (!set) return;
    for (const cb of [...set]) {
      try {
        cb(payload);
      } catch {
        /* listener errors never break the shell */
      }
    }
  }

  registerProgram(id: string, handler: ProgramHandler): void {
    this.programs.set(id, handler);
  }

  registerCommand(name: string, handler: ProgramHandler, man?: ManEntry): void {
    this.custom.set(name, { handler, man });
  }

  commandNames(): string[] {
    const names = new Set([...Object.keys(this.commands), ...this.custom.keys()]);
    return [...names].sort();
  }

  addProcess(spec: ProcSpec): void {
    this.procs = this.procs.filter((p) => p.pid !== spec.pid);
    this.procs.push(toProc(spec));
  }

  removeProcess(pid: number): void {
    this.procs = this.procs.filter((p) => p.pid !== pid);
  }

  setDisks(disks: DiskSpec[]): void {
    this.disks = disks.map((d) => ({ ...d }));
  }

  // ------------------------------------------------------------ helpers used by commands

  setCwd(path: string): void {
    this.oldpwd = this.cwdPath;
    this.cwdPath = path;
    this.env.OLDPWD = this.oldpwd;
    this.env.PWD = path;
  }

  setVar(name: string, value: string): void {
    this.env[name] = value;
  }

  unsetVar(name: string): void {
    delete this.env[name];
  }

  hashPath(p: string): number {
    return hash(p);
  }

  uidOf(name: string): number {
    if (name === 'root') return 0;
    if (name === this.user) return 1000;
    const sys: Record<string, number> = { daemon: 1, bin: 2, sys: 3, adm: 4, sudo: 27, 'www-data': 33, nobody: 65534 };
    if (sys[name] !== undefined) return sys[name];
    return 1001 + (hash(name) % 400);
  }

  knownUsers(): Set<string> {
    const s = new Set(['root', this.user, 'daemon', 'bin', 'sys', 'adm', 'sudo', 'www-data', 'nobody']);
    for (const p of this.procs) s.add(p.user);
    const walk = (n: VNode) => {
      s.add(n.owner);
      s.add(n.group);
      if (n.kind === 'dir') for (const c of n.children.values()) walk(c);
    };
    walk(this.vfs.root);
    return s;
  }

  setFollow(lines: string[]): void {
    this.followRes = { lines, intervalMs: 700 };
  }

  requestClear(): void {
    this.clearFlag = true;
    this.chunks.length = 0;
  }

  requestScriptExit(code: number): void {
    this.scriptExit = code;
  }

  bashProc(): Proc {
    return { pid: this.shellPid, user: this.user, command: '-bash', name: 'bash', cpu: 0, mem: 0.1, tty: 'pts/0', stat: 'Ss', ignoresTerm: true, protected: false };
  }

  nextTransientPid(): number {
    this.psPid += 1 + (this.psPid % 3);
    return this.psPid;
  }

  terminate(p: Proc, signal: number): void {
    this.procs = this.procs.filter((x) => x !== p);
    this.emit('kill', { pid: p.pid, name: p.name, signal });
  }

  /** Run argv as a nested command (xargs, find -exec, env). */
  runNested(argv: string[], c: CmdCtx): number {
    return this.invoke(argv, { stdin: '', stdinTerm: true, stdoutTerm: c.stdoutTerm, out: c.out, err: c.err }, { ...c.env, piped: false });
  }

  /** Where a command name resolves: absolute path, 'builtin', 'keyword' or null. */
  locate(name: string, forType = false): string | null {
    if (name.includes('/')) {
      const n = this.vfs.tryGet(this.vfs.norm(name, this.cwdPath));
      return n && n.kind === 'file' && (n.mode & 0o111) !== 0 ? name : null;
    }
    if (forType && KEYWORDS.has(name)) return 'keyword';
    if (this.custom.has(name)) return `/usr/local/bin/${name}`;
    const def = this.commands[name];
    if (!def) return null;
    if (forType && def.builtin) return 'builtin';
    if (NO_SUDO.has(name)) return forType ? 'builtin' : null;
    return SBIN.has(name) ? `/usr/sbin/${name}` : `/usr/bin/${name}`;
  }

  manEntry(name: string): ManEntry | null {
    const c = this.custom.get(name);
    if (c) return c.man ?? null;
    if (!this.commands[name]) return null;
    return builtinMan(name);
  }

  // ------------------------------------------------------------ VfsView

  private makeView(): VfsView {
    const vfs = this.vfs;
    const resolve = (p: string, cwd?: string) => vfs.norm(p, cwd ?? this.cwdPath, this.home);
    return {
      resolve,
      exists: (p) => vfs.tryGet(resolve(p)) !== null,
      isDir: (p) => vfs.tryGet(resolve(p))?.kind === 'dir',
      isFile: (p) => vfs.tryGet(resolve(p))?.kind === 'file',
      readFile: (p) => {
        const n = vfs.tryGet(resolve(p));
        return n && n.kind === 'file' ? n.content : null;
      },
      stat: (p): StatInfo | null => {
        const n = vfs.tryGet(resolve(p));
        if (!n || n.kind === 'link') return null;
        return { type: n.kind, mode: n.mode, owner: n.owner, group: n.group, size: vfs.nodeSize(n) };
      },
      list: (p) => {
        const n = vfs.tryGet(resolve(p));
        return n && n.kind === 'dir' ? [...n.children.keys()].sort() : [];
      },
      writeFile: (p: string, content: string, spec?: Partial<FileSpec>) => {
        const path = resolve(p);
        const parts = path.split('/').filter(Boolean);
        let dir = vfs.root;
        for (const part of parts.slice(0, -1)) {
          let ch = dir.children.get(part);
          if (!ch || ch.kind !== 'dir') {
            if (ch) vfs.detach(ch);
            ch = vfs.newDir(part, spec?.owner ?? this.user, 0o755, dir);
            vfs.attach(dir, part, ch);
          }
          dir = ch;
        }
        const name = parts[parts.length - 1];
        if (!name) return;
        let f = dir.children.get(name);
        if (!f || f.kind !== 'file') {
          if (f) vfs.detach(f);
          f = vfs.newFile(name, spec?.owner ?? this.user, content, spec?.mode ?? 0o644, dir);
          dir.children.set(name, f);
        }
        f.content = content;
        delete f.size;
        if (spec?.mode !== undefined) f.mode = spec.mode;
        if (spec?.owner !== undefined) f.owner = spec.owner;
        f.group = spec?.group ?? (spec?.owner !== undefined ? spec.owner : f.group);
        if (spec?.program !== undefined) f.program = spec.program;
        if (spec?.archive !== undefined) f.archive = JSON.parse(JSON.stringify(spec.archive));
        if (spec?.follow !== undefined) f.follow = spec.follow.slice();
        if (spec?.size !== undefined) f.size = spec.size;
        vfs.touchChanged(f);
      },
      remove: (p) => {
        const n = vfs.tryGet(resolve(p), false);
        if (n && n.parent) vfs.detach(n);
      },
    };
  }

  // ------------------------------------------------------------ exec

  private topBase(): Base {
    return { out: (s) => this.chunks.push(s), err: (s) => this.chunks.push(s), stdoutTerm: true };
  }

  private topEnv(raw: string): RunEnv {
    return { root: false, depth: 0, params: ['bash'], piped: false, raw, sudo: false };
  }

  private beginResult(): void {
    this.chunks = [];
    this.clearFlag = false;
    this.followRes = null;
  }

  private finish(code: number, prompt?: ExecResult['prompt']): ExecResult {
    const res: ExecResult = { output: trimNl(this.chunks.join('')), code };
    if (this.clearFlag) res.clear = true;
    if (this.followRes) res.follow = this.followRes;
    if (prompt) res.prompt = prompt;
    this.chunks = [];
    return res;
  }

  private sudoPrompt(): ExecResult['prompt'] {
    return { kind: 'password', text: `[sudo] password for ${this.user}: ` };
  }

  exec(line: string): ExecResult {
    try {
      this.pending = null;
      this.beginResult();
      if (line.trim()) {
        this.hist.push(line);
        if (this.hist.length > 1000) {
          this.histOffset += this.hist.length - 1000;
          this.hist.splice(0, this.hist.length - 1000);
        }
      }
      let items: ListItem[];
      try {
        items = parse(line);
      } catch (e) {
        if (e instanceof ParseError) {
          this.lastCode = 2;
          this.chunks.push(e.message + '\n');
          return this.finish(2);
        }
        throw e;
      }
      const env = this.topEnv(line);
      const r = this.runItems(items, 0, this.lastCode, false, env, this.topBase(), true);
      if (r.paused) return this.finish(0, this.sudoPrompt());
      return this.finish(r.code);
    } catch (e) {
      this.chunks = [];
      this.lastCode = 1;
      return { output: `bash: internal error: ${errMsg(e)}`, code: 1 };
    }
  }

  answerPrompt(input: string): ExecResult {
    try {
      const p = this.pending;
      if (!p) return { output: '', code: this.lastCode };
      this.beginResult();
      if (input === this.sudoPassword) {
        this.pending = null;
        this.sudoAuthed = true;
        const r = this.runItems(p.items, p.idx, p.code, true, p.env, this.topBase(), true);
        if (r.paused) return this.finish(0, this.sudoPrompt());
        return this.finish(r.code);
      }
      p.attempts++;
      if (p.attempts < 3) {
        this.chunks.push('Sorry, try again.\n');
        return this.finish(1, this.sudoPrompt());
      }
      this.pending = null;
      this.chunks.push('sudo: 3 incorrect password attempts\n');
      this.lastCode = 1;
      this.emit('command', { name: 'sudo', args: [], code: 1, stdout: '', sudo: false, piped: false, raw: p.env.raw, cwd: this.cwdPath });
      const r = this.runItems(p.items, p.idx + 1, 1, false, p.env, this.topBase(), true);
      if (r.paused) return this.finish(0, this.sudoPrompt());
      return this.finish(r.code);
    } catch (e) {
      this.pending = null;
      return { output: `bash: internal error: ${errMsg(e)}`, code: 1 };
    }
  }

  cancelPrompt(): void {
    this.pending = null;
  }

  private runItems(
    items: ListItem[],
    start: number,
    code: number,
    resumed: boolean,
    env: RunEnv,
    base: Base,
    allowPrompt: boolean,
  ): { code: number; paused: boolean } {
    for (let k = start; k < items.length; k++) {
      if (!(resumed && k === start) && k > 0) {
        const op = items[k - 1].op;
        if (op === '&&' && code !== 0) continue;
        if (op === '||' && code === 0) continue;
      }
      if (allowPrompt && this.needsSudoPrompt(items[k].pipeline, env)) {
        this.pending = { items, idx: k, code, attempts: 0, env };
        return { code, paused: true };
      }
      code = this.runPipeline(items[k].pipeline, env, base);
      this.lastCode = code;
      if (this.scriptExit !== null && env.depth > 0) break;
    }
    return { code, paused: false };
  }

  private sudoNeedsPassword(env: RunEnv): boolean {
    return this.sudoPassword !== undefined && !this.sudoAuthed && !env.root;
  }

  private needsSudoPrompt(p: Pipeline, env: RunEnv): boolean {
    if (!this.sudoNeedsPassword(env)) return false;
    for (const cmd of p.cmds) {
      const w = cmd.words;
      if (!w[0] || !wordIs(w[0], 'sudo')) continue;
      const a = w[1];
      if (!a) continue;
      if (['-k', '-K', '-h', '--help', '-V', '--version'].some((x) => wordIs(a, x))) continue;
      return true;
    }
    return false;
  }

  /** Run one line in a nested context (scripts, command substitution). */
  private runLine(line: string, env: RunEnv, base: Base): number {
    let items: ListItem[];
    try {
      items = parse(line);
    } catch (e) {
      if (e instanceof ParseError) {
        base.err(e.message + '\n');
        return 2;
      }
      throw e;
    }
    return this.runItems(items, 0, this.lastCode, false, env, base, false).code;
  }

  private runPipeline(p: Pipeline, env: RunEnv, base: Base): number {
    let stdin = '';
    let stdinTerm = true;
    let code = 0;
    const piped = p.cmds.length > 1;
    p.cmds.forEach((cmd, i) => {
      const last = i === p.cmds.length - 1;
      const pipeOut: string[] | null = last ? null : [];
      code = this.runSimple(cmd, stdin, stdinTerm, pipeOut, base, { ...env, piped });
      stdin = pipeOut ? pipeOut.join('') : '';
      stdinTerm = false;
    });
    return code;
  }

  private openOut(path: string, append: boolean, env: RunEnv, base: Base): Sink | null {
    const abs = this.vfs.norm(path, this.cwdPath);
    const existing = this.vfs.tryGet(abs, true);
    if (existing && existing.kind === 'file' && existing.dev) return { kind: 'null' };
    try {
      const node = this.vfs.writeFile(abs, env.root ? 'root' : this.user, '', append);
      return { kind: 'file', node };
    } catch (e) {
      base.err(`bash: ${path}: ${errMsg(e)}\n`);
      return null;
    }
  }

  private runSimple(cmd: SimpleCmd, stdin: string, stdinTerm: boolean, toPipe: string[] | null, base: Base, env: RunEnv): number {
    let argv: string[] = [];
    for (const w of cmd.words) argv.push(...this.expandWord(w, env, base));
    let fd1: Sink = toPipe ? { kind: 'pipe' } : { kind: 'term' };
    let fd2: Sink = { kind: 'err' };
    let input = stdin;
    let inTerm = stdinTerm;
    for (const r of cmd.redirects) {
      if (r.op === 'dup') {
        const src: Sink | null = r.dupFd === 1 ? fd1 : r.dupFd === 2 ? fd2 : r.dupFd === -1 ? { kind: 'null' } : null;
        if (!src) {
          base.err(`bash: ${r.dupFd}: Bad file descriptor\n`);
          return 1;
        }
        if (r.fd === 1) fd1 = src;
        else if (r.fd === 2) fd2 = src;
        continue;
      }
      const words = this.expandWord(r.target!, env, base);
      if (words.length !== 1) {
        base.err(`bash: ${r.target!.raw}: ambiguous redirect\n`);
        this.lastCode = 1;
        return 1;
      }
      const path = words[0];
      if (r.op === '<') {
        try {
          input = this.vfs.readFile(this.vfs.norm(path, this.cwdPath), env.root ? 'root' : this.user);
          inTerm = false;
        } catch (e) {
          base.err(`bash: ${path}: ${errMsg(e)}\n`);
          return 1;
        }
        continue;
      }
      const sink = this.openOut(path, r.op === '>>' || r.op === '&>>', env, base);
      if (!sink) return 1;
      if (r.op === '&>' || r.op === '&>>') {
        fd1 = sink;
        fd2 = sink;
      } else if (r.fd === 1) fd1 = sink;
      else if (r.fd === 2) fd2 = sink;
    }
    const write = (sink: Sink, s: string) => {
      switch (sink.kind) {
        case 'term':
          base.out(s);
          break;
        case 'err':
          base.err(s);
          break;
        case 'pipe':
          toPipe!.push(s);
          break;
        case 'file':
          if (!sink.node.dev) sink.node.content += s;
          break;
        default:
          break;
      }
    };
    const assigns = cmd.assigns.map((a) => [a.name, this.expandWord(a.value, env, base, false).join(' ')] as const);
    if (!argv.length) {
      for (const [k, v] of assigns) this.env[k] = v;
      return 0;
    }
    const saved: Array<[string, string | undefined]> = assigns.map(([k]) => [k, this.env[k]]);
    for (const [k, v] of assigns) this.env[k] = v;
    const io: IO = {
      stdin: input,
      stdinTerm: inTerm,
      stdoutTerm: fd1.kind === 'term' && base.stdoutTerm,
      out: (s) => write(fd1, s),
      err: (s) => write(fd2, s),
    };
    const code = this.invoke(argv, io, env);
    for (const [k, v] of saved) {
      if (v === undefined) delete this.env[k];
      else this.env[k] = v;
    }
    return code;
  }

  // ------------------------------------------------------------ expansion

  private getVar(name: string, env: RunEnv): string {
    if (name === '?') return String(this.lastCode);
    if (name === '#') return String(Math.max(0, env.params.length - 1));
    if (name === '@' || name === '*') return env.params.slice(1).join(' ');
    if (name === '$') return String(this.shellPid);
    if (name === '!') return '';
    if (name === '-') return 'himBH';
    if (/^\d+$/.test(name)) return env.params[parseInt(name, 10)] ?? '';
    if (name === 'PWD') return this.cwdPath;
    if (name === 'RANDOM') return String(Math.floor(Math.random() * 32768));
    if (name === 'UID') return String(this.uidOf(env.root ? 'root' : this.user));
    return this.env[name] ?? '';
  }

  private cmdSubst(src: string, env: RunEnv, base: Base): string {
    if (env.depth >= MAX_DEPTH) return '';
    let buf = '';
    const saved = this.lastCode;
    this.runLine(src, { ...env, depth: env.depth + 1, piped: false }, { out: (s) => (buf += s), err: base.err, stdoutTerm: false });
    void saved;
    return buf.replace(/\n+$/, '');
  }

  expandWord(w: Word, env: RunEnv, base: Base, splitGlob = true): string[] {
    interface F {
      v: string;
      pat: string;
      glob: boolean;
    }
    const fields: F[] = [];
    let cur: F | null = null;
    const ensure = (): F => (cur ??= { v: '', pat: '', glob: false });
    let quotedAny = false;
    for (const part of w.parts) {
      if (part.k === 'lit') {
        const f = ensure();
        f.v += part.v;
        if (part.q) {
          f.pat += escGlob(part.v);
          quotedAny = true;
        } else {
          f.pat += part.v;
          if (/[*?[]/.test(part.v)) f.glob = true;
        }
        continue;
      }
      if (part.k === 'tilde') {
        const h = this.env.HOME ?? this.home;
        const f = ensure();
        f.v += h;
        f.pat += escGlob(h);
        continue;
      }
      let val: string;
      if (part.k === 'var') {
        val = this.getVar(part.name, env);
        if (part.len) val = String(val.length);
        else if (part.def !== undefined && val === '') val = part.def;
      } else val = this.cmdSubst(part.src, env, base);
      if (part.q || !splitGlob) {
        const f = ensure();
        f.v += val;
        f.pat += escGlob(val);
        quotedAny = true;
        continue;
      }
      const pieces = val.split(/[ \t\n]+/);
      pieces.forEach((pc, idx) => {
        if (idx > 0 && cur) {
          fields.push(cur);
          cur = null;
        }
        if (pc !== '') {
          const f = ensure();
          f.v += pc;
          f.pat += escGlob(pc);
        }
      });
    }
    if (cur) fields.push(cur);
    else if (quotedAny && fields.length === 0) fields.push({ v: '', pat: '', glob: false });
    const out: string[] = [];
    for (const f of fields) {
      if (splitGlob && f.glob && hasUnescapedGlob(f.pat)) {
        const m = this.glob(f.pat);
        if (m.length) {
          out.push(...m);
          continue;
        }
      }
      out.push(f.v);
    }
    return out;
  }

  /** Expand a glob pattern (backslash-escaped literals) against the VFS. */
  glob(pat: string): string[] {
    const vfs = this.vfs;
    const absPat = pat.startsWith('/');
    const dirOnly = pat.endsWith('/');
    const comps = pat.split('/').filter((c) => c !== '');
    let cur: Array<[string, string]> = [[absPat ? '/' : '', absPat ? '/' : this.cwdPath]];
    const join = (disp: string, name: string) => (disp === '' ? name : disp.endsWith('/') ? disp + name : disp + '/' + name);
    comps.forEach((comp, i) => {
      const last = i === comps.length - 1;
      const next: Array<[string, string]> = [];
      for (const [disp, path] of cur) {
        if (!hasUnescapedGlob(comp)) {
          const lit = unescapeGlob(comp);
          next.push([join(disp, lit), vfs.norm(lit, path)]);
          continue;
        }
        const node = vfs.tryGet(path, true);
        if (!node || node.kind !== 'dir' || !vfs.can(node, this.user, 'r') || !vfs.can(node, this.user, 'x')) continue;
        let re: RegExp;
        try {
          re = fnmatchRe(comp);
        } catch {
          continue;
        }
        const names = [...node.children.keys()].sort(nameCmp);
        for (const name of names) {
          if (name.startsWith('.') && !comp.startsWith('.') && !comp.startsWith('\\.')) continue;
          if (!re.test(name)) continue;
          const childPath = path === '/' ? '/' + name : path + '/' + name;
          if (!last || dirOnly) {
            const t = vfs.tryGet(childPath, true);
            if (!t || t.kind !== 'dir') continue;
          }
          next.push([join(disp, name), childPath]);
        }
      }
      cur = next;
    });
    return cur.filter(([, p]) => vfs.tryGet(p, false) !== null).map(([d]) => (dirOnly ? d + '/' : d));
  }

  // ------------------------------------------------------------ command invocation

  private invoke(argv: string[], io: IO, env: RunEnv): number {
    const name = argv[0];
    const args = argv.slice(1);
    if (name === 'sudo') return this.sudoCmd(args, io, env);
    const cwd0 = this.cwdPath;
    let captured = '';
    const io2: IO = {
      ...io,
      out: (s) => {
        captured += s;
        io.out(s);
      },
    };
    let code: number;
    try {
      code = this.dispatch(name, args, io2, env);
    } catch (e) {
      io.err(`bash: ${name}: internal error: ${errMsg(e)}\n`);
      code = 1;
    }
    this.emit('command', { name, args, code, stdout: trimNl(captured), sudo: env.sudo, piped: env.piped, raw: env.raw, cwd: cwd0 });
    return code;
  }

  private exists(name: string): boolean {
    return name.includes('/') || this.custom.has(name) || !!this.commands[name];
  }

  private dispatch(name: string, args: string[], io: IO, env: RunEnv): number {
    if (name.includes('/')) return this.execPath(name, args, io, env);
    const custom = this.custom.get(name);
    if (custom) {
      const r = custom.handler({ shell: this, args, root: env.root, cwd: this.cwdPath, stdin: io.stdin });
      if (r.output) io.out(r.output.endsWith('\n') ? r.output : r.output + '\n');
      return r.code;
    }
    const def = this.commands[name];
    if (!def) {
      if (env.sudo) {
        io.err(`sudo: ${name}: command not found\n`);
        return 1;
      }
      io.err(`${name}: command not found\n`.replace(/^/, 'bash: '));
      return 127;
    }
    if (!def.noHelp && args.includes('--help')) {
      const e = builtinMan(name);
      if (e) {
        io.out(renderUsage(e) + '\n');
        return 0;
      }
    }
    const ctx: CmdCtx = {
      sh: this,
      name,
      args,
      stdin: io.stdin,
      stdinTerm: io.stdinTerm,
      stdoutTerm: io.stdoutTerm,
      root: env.root,
      user: env.root ? 'root' : this.user,
      cwd: this.cwdPath,
      env,
      out: io.out,
      err: io.err,
    };
    return def.fn(ctx);
  }

  private execPath(pathStr: string, args: string[], io: IO, env: RunEnv): number {
    const user = env.root ? 'root' : this.user;
    const abs = this.vfs.norm(pathStr, this.cwdPath);
    let node: VNode;
    try {
      node = this.vfs.lookup(abs, user, true);
    } catch (e) {
      io.err(`bash: ${pathStr}: ${errMsg(e)}\n`);
      return e instanceof FsErr && e.errno === 'ENOENT' ? 127 : 126;
    }
    if (node.kind === 'dir') {
      io.err(`bash: ${pathStr}: Is a directory\n`);
      return 126;
    }
    if (node.kind !== 'file' || !this.vfs.can(node, user, 'x')) {
      io.err(`bash: ${pathStr}: Permission denied\n`);
      return 126;
    }
    return this.runFile(node, abs, pathStr, args, io, env, false);
  }

  /** Run a file node: registered program or interpreted script. */
  private runFile(node: FileNode, abs: string, disp: string, args: string[], io: IO, env: RunEnv, source: boolean): number {
    const user = env.root ? 'root' : this.user;
    if (node.program !== undefined) {
      const h = this.programs.get(node.program);
      if (h) {
        let r: { output: string; code: number };
        try {
          r = h({ shell: this, args, root: env.root, cwd: this.cwdPath, stdin: io.stdin });
        } catch (e) {
          r = { output: `${disp}: ${errMsg(e)}`, code: 1 };
        }
        if (r.output) io.out(r.output.endsWith('\n') ? r.output : r.output + '\n');
        this.emit('program', { id: node.program, path: abs, args, code: r.code });
        return r.code;
      }
    }
    if (!this.vfs.can(node, user, 'r')) {
      io.err(`bash: ${disp}: Permission denied\n`);
      return 126;
    }
    const ct = node.content;
    if (ct.startsWith('\x7fELF') || ct.startsWith('ELF') || node.archive) {
      io.err(`bash: ${disp}: cannot execute binary file: Exec format error\n`);
      return 126;
    }
    return this.runScript(ct, disp, args, io, env, source);
  }

  private runScript(content: string, name: string, args: string[], io: IO, env: RunEnv, source: boolean): number {
    if (env.depth >= MAX_DEPTH) {
      io.err(`bash: ${name}: maximum script nesting level exceeded (${MAX_DEPTH})\n`);
      return 1;
    }
    const env2: RunEnv = { ...env, depth: env.depth + 1, params: source ? env.params : [name, ...args], piped: false };
    const base: Base = { out: io.out, err: io.err, stdoutTerm: io.stdoutTerm };
    const savedCwd = this.cwdPath;
    let code = 0;
    let errexit = false;
    for (const raw of content.split('\n')) {
      const t = raw.trim();
      if (!t || t.startsWith('#')) continue;
      if (/^set(\s|$)/.test(t)) {
        if (/\s-[a-z]*e/.test(t) || /-o\s+errexit/.test(t)) errexit = true;
        continue;
      }
      code = this.runLine(t, env2, base);
      if (this.scriptExit !== null) {
        code = this.scriptExit;
        this.scriptExit = null;
        break;
      }
      if (errexit && code !== 0) break;
    }
    if (!source && this.cwdPath !== savedCwd) {
      // scripts run in a child shell: the caller's cwd is unchanged
      this.cwdPath = savedCwd;
      this.env.PWD = savedCwd;
    }
    return code;
  }

  // ------------------------------------------------------------ sudo

  private sudoCmd(args: string[], io: IO, env: RunEnv): number {
    const record = (code: number, out = '') =>
      this.emit('command', { name: 'sudo', args, code, stdout: trimNl(out), sudo: false, piped: env.piped, raw: env.raw, cwd: this.cwdPath });
    let i = 0;
    let list = false;
    let reset = false;
    let validate = false;
    let shell = false;
    for (; i < args.length; i++) {
      const a = args[i];
      if (a === '--') {
        i++;
        break;
      }
      if (!a.startsWith('-') || a === '-') break;
      if (a === '-u') {
        const u = args[++i];
        if (u !== 'root' && u !== undefined) {
          io.err(`sudo: running commands as ${u} is not permitted on this console\n`);
          record(1);
          return 1;
        }
        continue;
      }
      if (a === '-h' || a === '--help') {
        const t = renderUsage(builtinMan('sudo')!) + '\n';
        io.out(t);
        record(0, t);
        return 0;
      }
      if (a === '-V' || a === '--version') {
        io.out('Sudo version 1.9.15p5\n');
        record(0);
        return 0;
      }
      for (const ch of a.slice(1)) {
        if (ch === 'l') list = true;
        else if (ch === 'k' || ch === 'K') reset = true;
        else if (ch === 'v') validate = true;
        else if (ch === 'i' || ch === 's') shell = true;
        else if (ch === 'E' || ch === 'H' || ch === 'S' || ch === 'n') continue;
        else {
          io.err(`sudo: invalid option -- '${ch}'\nusage: sudo -h | -K | -k | -V\nusage: sudo [-u user] command [arg ...]\n`);
          record(1);
          return 1;
        }
      }
    }
    const rest = args.slice(i);
    if (reset) {
      this.sudoAuthed = false;
      if (!rest.length && !list) {
        record(0);
        return 0;
      }
    }
    if (!list && !validate && !shell && !rest.length) {
      io.err('usage: sudo -h | -K | -k | -V\nusage: sudo -v [-ABkNnS] [-g group] [-h host] [-p prompt] [-u user]\nusage: sudo -l [-ABkNnS] [-g group] [-h host] [-p prompt] [-U user] [-u user] [command [arg ...]]\nusage: sudo [-ABbEHkNnPS] [-C num] [-D directory] [-g group] [-h host] [-p prompt] [-R directory] [-T timeout] [-u user] [VAR=value] [-i | -s] [command [arg ...]]\n');
      record(1);
      return 1;
    }
    if (this.sudoNeedsPassword(env)) {
      io.err('sudo: a terminal is required to read the password; either use the -S option to read from standard input or configure an askpass helper\nsudo: a password is required\n');
      record(1);
      return 1;
    }
    if (validate && !rest.length) {
      record(0);
      return 0;
    }
    if (list) {
      const t =
        `Matching Defaults entries for ${this.user} on ${this.hostname}:\n    env_reset, mail_badpass, secure_path=/usr/local/sbin\\:/usr/local/bin\\:/usr/sbin\\:/usr/bin\\:/sbin\\:/bin, use_pty\n\n` +
        `User ${this.user} may run the following commands on ${this.hostname}:\n    (ALL : ALL) ALL\n`;
      io.out(t);
      record(0, t);
      return 0;
    }
    if (shell || ['su', 'bash', 'sh', 'zsh'].includes(rest[0]) && rest.length === 1) {
      io.err('sudo: interactive root shells are disabled on this emergency console.\nRun single commands as root: sudo COMMAND\n');
      record(1);
      return 1;
    }
    const cmd = rest[0];
    if (cmd === 'sudo') return this.sudoCmd(rest.slice(1), io, { ...env, root: true, sudo: true });
    if (!this.exists(cmd) || NO_SUDO.has(cmd)) {
      io.err(`sudo: ${cmd}: command not found\n`);
      this.emit('command', { name: cmd, args: rest.slice(1), code: 1, stdout: '', sudo: true, piped: env.piped, raw: env.raw, cwd: this.cwdPath });
      return 1;
    }
    return this.invoke(rest, io, { ...env, root: true, sudo: true });
  }

  // ------------------------------------------------------------ commands that need shell internals

  private shellCommands(): Record<string, CmdDef> {
    const runInterp = (c: CmdCtx, source: boolean): number => {
      const prog = c.name;
      if (!source && (c.args[0] === '-c')) {
        if (c.args[1] === undefined) {
          c.err(`${prog}: -c: option requires an argument\n`);
          return 2;
        }
        return this.runLine(c.args[1], { ...c.env, depth: c.env.depth + 1, params: [prog, ...c.args.slice(2)] }, { out: c.out, err: c.err, stdoutTerm: c.stdoutTerm });
      }
      const file = c.args.find((a) => !a.startsWith('-') || a === '-');
      if (file === undefined) {
        if (source) {
          c.err(`bash: ${prog}: filename argument required\n${prog}: usage: ${prog} filename [arguments]\n`);
          return 2;
        }
        if (!c.stdinTerm) return this.runScript(c.stdin, prog, [], c, c.env, false);
        c.err(`${prog}: nested interactive shells are not available on this emergency console\n`);
        return 1;
      }
      const idx = c.args.indexOf(file);
      const fargs = c.args.slice(idx + 1);
      const abs = this.vfs.norm(file, this.cwdPath);
      let node: VNode;
      try {
        node = this.vfs.lookup(abs, c.user, true);
      } catch (e) {
        c.err(source ? `bash: ${file}: ${errMsg(e)}\n` : `${prog}: ${file}: ${errMsg(e)}\n`);
        return source ? 1 : 127;
      }
      if (node.kind === 'dir') {
        c.err(source ? `bash: ${file}: is a directory\n` : `${prog}: ${file}: Is a directory\n`);
        return source ? 1 : 126;
      }
      if (node.kind !== 'file') return 1;
      if (node.program === undefined && !this.vfs.can(node, c.user, 'r')) {
        c.err(`${source ? 'bash' : prog}: ${file}: Permission denied\n`);
        return 126;
      }
      return this.runFile(node, abs, file, fargs, c, c.env, source);
    };
    return {
      bash: { noHelp: true, fn: (c) => runInterp(c, false) },
      sh: { noHelp: true, fn: (c) => runInterp(c, false) },
      source: { builtin: true, fn: (c) => runInterp(c, true) },
      '.': { builtin: true, fn: (c) => runInterp(c, true) },
      man: {
        fn: (c) => {
          const p = getopt(c, { flags: 'kfa' });
          if (!p) return 1;
          if (!p.rest.length) {
            c.err('What manual page do you want?\nFor example, try \'man man\'.\n');
            return 1;
          }
          let code = 0;
          const pages: string[] = [];
          for (const n of p.rest) {
            if (p.o.k || p.o.f) {
              const e = this.manEntry(n);
              if (e) pages.push(`${n} (1)${' '.repeat(Math.max(1, 14 - n.length))}- ${e.summary}`);
              else {
                c.err(`${n}: nothing appropriate.\n`);
                code = 16;
              }
              continue;
            }
            const e = this.manEntry(n);
            if (!e) {
              c.err(`No manual entry for ${n}\n`);
              code = 16;
              continue;
            }
            pages.push(renderMan(e));
          }
          if (pages.length) c.out(pages.join('\n\n') + '\n');
          return code;
        },
      },
      help: {
        builtin: true,
        fn: (c) => {
          if (c.args.length) {
            const e = this.manEntry(c.args[0]);
            if (!e) {
              c.err(`bash: help: no help topics match \`${c.args[0]}'.  Try \`help help' or \`man -k ${c.args[0]}' or \`info ${c.args[0]}'.\n`);
              return 1;
            }
            c.out(renderUsage(e) + '\n');
            return 0;
          }
          const lines = ['FacilityOS emergency console - available commands', ''];
          const row = (n: string) => {
            const e = this.manEntry(n);
            return `  ${n.padEnd(10)}${e ? e.summary : ''}`;
          };
          for (const [cat, names] of HELP_CATEGORIES) {
            lines.push(`${cat}:`);
            for (const n of names) if (this.commands[n]) lines.push(row(n));
            lines.push('');
          }
          if (this.custom.size) {
            lines.push('Station tools:');
            for (const n of [...this.custom.keys()].sort()) lines.push(row(n));
            lines.push('');
          }
          lines.push("Use 'man COMMAND' for a manual page and 'COMMAND --help' for a short usage.");
          lines.push('Operators: |  >  >>  <  2>  2>&1  &&  ||  ;   Run scripts with ./script.sh');
          c.out(lines.join('\n') + '\n');
          return 0;
        },
      },
    };
  }

  // ------------------------------------------------------------ completion

  complete(line: string): CompletionResult {
    try {
      return this.completeInner(line);
    } catch {
      return { line, candidates: [] };
    }
  }

  private completeInner(line: string): CompletionResult {
    let segStart = 0;
    let quote: string | null = null;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (quote) {
        if (ch === quote) quote = null;
        continue;
      }
      if (ch === '\\') {
        i++;
        continue;
      }
      if (ch === "'" || ch === '"') quote = ch;
      else if ('|;&('.includes(ch)) segStart = i + 1;
    }
    const seg = line.slice(segStart);
    const words: string[] = [];
    {
      let cur = '';
      let q: string | null = null;
      let has = false;
      for (let i = 0; i < seg.length; i++) {
        const ch = seg[i];
        if (q) {
          cur += ch;
          if (ch === q) q = null;
          continue;
        }
        if (ch === '\\' && i + 1 < seg.length) {
          cur += ch + seg[++i];
          has = true;
          continue;
        }
        if (ch === ' ' || ch === '\t') {
          if (has) words.push(cur);
          cur = '';
          has = false;
          continue;
        }
        if (ch === "'" || ch === '"') q = ch;
        cur += ch;
        has = true;
      }
      if (has) words.push(cur);
    }
    const trailing = seg === '' || /[ \t]$/.test(seg) && !/\\[ \t]$/.test(seg);
    const partial = trailing ? '' : words[words.length - 1] ?? '';
    let prev = trailing ? words : words.slice(0, -1);
    while (prev.length && /^[A-Za-z_]\w*=/.test(prev[0])) prev = prev.slice(1);
    let cmdName = prev[0];
    let commandMode = prev.length === 0;
    if (prev[0] === 'sudo') {
      const after = prev.slice(1).filter((w) => !w.startsWith('-'));
      if (after.length === 0) commandMode = true;
      cmdName = after[0];
    } else if (prev.length === 1 && ['which', 'man', 'type', 'help', 'whatis', 'xargs'].includes(prev[0])) commandMode = true;
    const dirsOnly = !commandMode && (cmdName === 'cd' || cmdName === 'rmdir' || cmdName === 'pushd');
    const esc = (s: string) => s.replace(/([ \t'"\\$&|;<>()*?[\]!#`])/g, '\\$1');
    const finish = (names: string[], base: string, suffixFor: (n: string) => string): CompletionResult => {
      if (!names.length) return { line, candidates: [] };
      if (names.length === 1) {
        const n = names[0];
        return { line: line + esc(n.slice(base.length)) + suffixFor(n), candidates: [] };
      }
      let lcp = names[0];
      for (const n of names) while (!n.startsWith(lcp)) lcp = lcp.slice(0, -1);
      return { line: line + esc(lcp.slice(base.length)), candidates: names.map((n) => n + (suffixFor(n) === '/' ? '/' : '')) };
    };
    if (commandMode && !partial.includes('/') && !partial.startsWith('~')) {
      const names = this.commandNames().filter((n) => n.startsWith(partial) && n !== '.');
      return finish(names, partial, () => ' ');
    }
    // path completion
    const unq = partial.replace(/^["']/, '').replace(/\\(.)/g, '$1');
    if (unq === '~') return { line: line + '/', candidates: [] };
    const slash = unq.lastIndexOf('/');
    const dirPart = slash >= 0 ? unq.slice(0, slash + 1) : '';
    const base = slash >= 0 ? unq.slice(slash + 1) : unq;
    const dirAbs = dirPart === '' ? this.cwdPath : this.vfs.norm(dirPart, this.cwdPath, this.home);
    const dir = this.vfs.tryGet(dirAbs, true);
    if (!dir || dir.kind !== 'dir' || !this.vfs.can(dir, this.user, 'r')) return { line, candidates: [] };
    const isDir = new Map<string, boolean>();
    const names: string[] = [];
    for (const [n, ch] of dir.children) {
      if (!n.startsWith(base)) continue;
      if (n.startsWith('.') && !base.startsWith('.')) continue;
      const t = ch.kind === 'link' ? this.vfs.tryGet(dirAbs === '/' ? '/' + n : dirAbs + '/' + n, true) : ch;
      const d = !!t && t.kind === 'dir';
      if (dirsOnly && !d) continue;
      if (commandMode && !d && !(t && t.kind === 'file' && (t.mode & 0o111))) continue;
      isDir.set(n, d);
      names.push(n);
    }
    names.sort(nameCmp);
    return finish(names, base, (n) => (isDir.get(n) ? '/' : ' '));
  }
}

export function createShell(options: ShellOptions): Shell {
  return new ShellImpl(options);
}

export function restoreShell(options: ShellOptions, snapshot: ShellSnapshot): Shell {
  try {
    return new ShellImpl(options, snapshot);
  } catch {
    return new ShellImpl(options);
  }
}
