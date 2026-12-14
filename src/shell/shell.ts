import type {
  CompletionResult,
  DiskSpec,
  ExecResult,
  ManEntry,
  Proc,
  ProcSpec,
  ProgramHandler,
  Shell,
  ShellEvents,
  ShellOptions,
  ShellSnapshot,
  VfsView,
} from './types';
import type { CmdCtx, RunEnv } from './ctx';
import type { ShellHost } from './host';
import type { Word } from './parser';
import type { Base } from './exec-types';
import { Vfs } from './vfs';
import type { VNode } from './vfs';
import { hash } from './util';
import { fsCommands } from './commands/fs';
import { textCommands } from './commands/text';
import { procCommands } from './commands/proc';
import { sysCommands } from './commands/sys';
import { archiveCommands } from './commands/archive';
import { Emitter } from './events';
import { Registry } from './registry';
import { Engine } from './engine';
import { Session } from './session';
import { makeShellCommands } from './builtins';
import { complete } from './complete';
import { makeView } from './vfsview';
import { BASE_TIME, initState, loadSnapshot, normAbs, serializeState, toProc } from './state';

/**
 * The shell facade: owns the state and wires the registry, execution engine,
 * session (top-level lines, sudo prompt) and completion together.
 */
export class ShellImpl implements Shell, ShellHost {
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
  private psPid: number;
  private readonly bus = new Emitter();
  private readonly registry = new Registry();
  private readonly engine: Engine;
  private readonly session: Session;

  constructor(options: ShellOptions, snapshot?: ShellSnapshot) {
    this.hostname = options.hostname;
    this.user = options.user;
    this.home = normAbs(options.home);
    this.sudoPassword = options.sudoPassword;
    this.shellPid = 2000 + (hash(options.hostname) % 900);
    this.psPid = this.shellPid + 150;
    this.startTime = BASE_TIME - 20 * 60 * 1000;
    this.vfs = new Vfs(this.user, () => this.now(), (path) => this.emit('fs', { path }));
    this.cwdPath = this.home;
    this.engine = new Engine(this, this.registry);
    this.session = new Session(this, this.engine);
    this.registry.commands = {
      ...fsCommands,
      ...textCommands,
      ...procCommands,
      ...sysCommands,
      ...archiveCommands,
      ...makeShellCommands(this.engine, this, this.registry),
    };
    if (snapshot) loadSnapshot(this, snapshot, options);
    else initState(this, options);
    this.fs = makeView(this);
  }

  serialize(): ShellSnapshot {
    return serializeState(this);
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
    return this.bus.on(event, cb);
  }

  emit<K extends keyof ShellEvents>(event: K, payload: ShellEvents[K]): void {
    this.bus.emit(event, payload);
  }

  exec(line: string): ExecResult {
    return this.session.exec(line);
  }

  answerPrompt(input: string): ExecResult {
    return this.session.answerPrompt(input);
  }

  cancelPrompt(): void {
    this.session.cancelPrompt();
  }

  complete(line: string): CompletionResult {
    return complete(this, this.registry, line);
  }

  registerProgram(id: string, handler: ProgramHandler): void {
    this.registry.programs.set(id, handler);
  }

  registerCommand(name: string, handler: ProgramHandler, man?: ManEntry): void {
    this.registry.custom.set(name, { handler, man });
  }

  commandNames(): string[] {
    return this.registry.commandNames();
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
    this.session.setFollow(lines);
  }

  requestClear(): void {
    this.session.requestClear();
  }

  requestScriptExit(code: number): void {
    this.engine.scriptExit = code;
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
    return this.engine.invoke(argv, { stdin: '', stdinTerm: true, stdoutTerm: c.stdoutTerm, out: c.out, err: c.err }, { ...c.env, piped: false });
  }

  /** Where a command name resolves: absolute path, 'builtin', 'keyword' or null. */
  locate(name: string, forType = false): string | null {
    return this.registry.locate(name, forType, this.vfs, this.cwdPath);
  }

  manEntry(name: string): ManEntry | null {
    return this.registry.manEntry(name);
  }

  expandWord(w: Word, env: RunEnv, base: Base, splitGlob = true): string[] {
    return this.engine.expandWord(w, env, base, splitGlob);
  }

  /** Expand a glob pattern (backslash-escaped literals) against the VFS. */
  glob(pat: string): string[] {
    return this.engine.glob(pat);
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
