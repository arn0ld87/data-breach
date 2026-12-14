import type { CmdCtx, RunEnv } from './ctx';
import { ParseError, parse } from './parser';
import type { ListItem, Pipeline, SimpleCmd, Word } from './parser';
import type { FileNode, VNode } from './vfs';
import type { ShellImpl } from './shell';
import type { Base, IO, Pending, Sink } from './exec-types';
import { MAX_DEPTH, trimNl } from './exec-types';
import type { Registry } from './registry';
import { Expander } from './expand';
import { SudoFlow } from './sudo';
import { FsErr, errMsg } from './util';
import { builtinMan, renderUsage } from './man';

/**
 * Execution engine: command lists, pipelines, redirects, command dispatch and
 * program/script execution. Works on the state of the owning shell.
 */
export class Engine {
  /** Set by `exit` inside a script; consumed by the innermost running script. */
  scriptExit: number | null = null;
  private readonly expander: Expander;
  private readonly sudo: SudoFlow;

  constructor(
    private readonly sh: ShellImpl,
    private readonly registry: Registry,
  ) {
    this.expander = new Expander(sh, (line, env, base) => this.runLine(line, env, base));
    this.sudo = new SudoFlow(sh, registry, (argv, io, env) => this.invoke(argv, io, env));
  }

  expandWord(w: Word, env: RunEnv, base: Base, splitGlob = true): string[] {
    return this.expander.expandWord(w, env, base, splitGlob);
  }

  glob(pat: string): string[] {
    return this.expander.glob(pat);
  }

  /** Run a command list; with `pause` set, stops before a sudo that needs the password. */
  runItems(
    items: ListItem[],
    start: number,
    code: number,
    resumed: boolean,
    env: RunEnv,
    base: Base,
    pause: ((p: Pending) => void) | null,
  ): { code: number; paused: boolean } {
    for (let k = start; k < items.length; k++) {
      if (!(resumed && k === start) && k > 0) {
        const op = items[k - 1].op;
        if (op === '&&' && code !== 0) continue;
        if (op === '||' && code === 0) continue;
      }
      if (pause && this.sudo.needsPrompt(items[k].pipeline, env)) {
        pause({ items, idx: k, code, attempts: 0, env });
        return { code, paused: true };
      }
      code = this.runPipeline(items[k].pipeline, env, base);
      this.sh.lastCode = code;
      if (this.scriptExit !== null && env.depth > 0) break;
    }
    return { code, paused: false };
  }

  /** Run one line in a nested context (scripts, command substitution). */
  /** Run one line in a nested context (scripts, command substitution). */
  runLine(line: string, env: RunEnv, base: Base): number {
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
    return this.runItems(items, 0, this.sh.lastCode, false, env, base, null).code;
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
    const abs = this.sh.vfs.norm(path, this.sh.cwdPath);
    const existing = this.sh.vfs.tryGet(abs, true);
    if (existing && existing.kind === 'file' && existing.dev) return { kind: 'null' };
    try {
      const node = this.sh.vfs.writeFile(abs, env.root ? 'root' : this.sh.user, '', append);
      return { kind: 'file', node };
    } catch (e) {
      base.err(`bash: ${path}: ${errMsg(e)}\n`);
      return null;
    }
  }

  private runSimple(cmd: SimpleCmd, stdin: string, stdinTerm: boolean, toPipe: string[] | null, base: Base, env: RunEnv): number {
    let argv: string[] = [];
    for (const w of cmd.words) argv.push(...this.expander.expandWord(w, env, base));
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
      const words = this.expander.expandWord(r.target!, env, base);
      if (words.length !== 1) {
        base.err(`bash: ${r.target!.raw}: ambiguous redirect\n`);
        this.sh.lastCode = 1;
        return 1;
      }
      const path = words[0];
      if (r.op === '<') {
        try {
          input = this.sh.vfs.readFile(this.sh.vfs.norm(path, this.sh.cwdPath), env.root ? 'root' : this.sh.user);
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
    const assigns = cmd.assigns.map((a) => [a.name, this.expander.expandWord(a.value, env, base, false).join(' ')] as const);
    if (!argv.length) {
      for (const [k, v] of assigns) this.sh.env[k] = v;
      return 0;
    }
    const saved: Array<[string, string | undefined]> = assigns.map(([k]) => [k, this.sh.env[k]]);
    for (const [k, v] of assigns) this.sh.env[k] = v;
    const io: IO = {
      stdin: input,
      stdinTerm: inTerm,
      stdoutTerm: fd1.kind === 'term' && base.stdoutTerm,
      out: (s) => write(fd1, s),
      err: (s) => write(fd2, s),
    };
    const code = this.invoke(argv, io, env);
    for (const [k, v] of saved) {
      if (v === undefined) delete this.sh.env[k];
      else this.sh.env[k] = v;
    }
    return code;
  }

  // ------------------------------------------------------------ command invocation

  invoke(argv: string[], io: IO, env: RunEnv): number {
    const name = argv[0];
    const args = argv.slice(1);
    if (name === 'sudo') return this.sudo.sudoCmd(args, io, env);
    const cwd0 = this.sh.cwdPath;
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
    this.sh.emit('command', { name, args, code, stdout: trimNl(captured), sudo: env.sudo, piped: env.piped, raw: env.raw, cwd: cwd0 });
    return code;
  }

  private dispatch(name: string, args: string[], io: IO, env: RunEnv): number {
    if (name.includes('/')) return this.execPath(name, args, io, env);
    const custom = this.registry.custom.get(name);
    if (custom) {
      const r = custom.handler({ shell: this.sh, args, root: env.root, cwd: this.sh.cwdPath, stdin: io.stdin });
      if (r.output) io.out(r.output.endsWith('\n') ? r.output : r.output + '\n');
      return r.code;
    }
    const def = this.registry.commands[name];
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
      sh: this.sh,
      name,
      args,
      stdin: io.stdin,
      stdinTerm: io.stdinTerm,
      stdoutTerm: io.stdoutTerm,
      root: env.root,
      user: env.root ? 'root' : this.sh.user,
      cwd: this.sh.cwdPath,
      env,
      out: io.out,
      err: io.err,
    };
    return def.fn(ctx);
  }

  private execPath(pathStr: string, args: string[], io: IO, env: RunEnv): number {
    const user = env.root ? 'root' : this.sh.user;
    const abs = this.sh.vfs.norm(pathStr, this.sh.cwdPath);
    let node: VNode;
    try {
      node = this.sh.vfs.lookup(abs, user, true);
    } catch (e) {
      io.err(`bash: ${pathStr}: ${errMsg(e)}\n`);
      return e instanceof FsErr && e.errno === 'ENOENT' ? 127 : 126;
    }
    if (node.kind === 'dir') {
      io.err(`bash: ${pathStr}: Is a directory\n`);
      return 126;
    }
    if (node.kind !== 'file' || !this.sh.vfs.can(node, user, 'x')) {
      io.err(`bash: ${pathStr}: Permission denied\n`);
      return 126;
    }
    return this.runFile(node, abs, pathStr, args, io, env, false);
  }

  /** Run a file node: registered program or interpreted script. */
  runFile(node: FileNode, abs: string, disp: string, args: string[], io: IO, env: RunEnv, source: boolean): number {
    const user = env.root ? 'root' : this.sh.user;
    if (node.program !== undefined) {
      const h = this.registry.programs.get(node.program);
      if (h) {
        let r: { output: string; code: number };
        try {
          r = h({ shell: this.sh, args, root: env.root, cwd: this.sh.cwdPath, stdin: io.stdin });
        } catch (e) {
          r = { output: `${disp}: ${errMsg(e)}`, code: 1 };
        }
        if (r.output) io.out(r.output.endsWith('\n') ? r.output : r.output + '\n');
        this.sh.emit('program', { id: node.program, path: abs, args, code: r.code });
        return r.code;
      }
    }
    if (!this.sh.vfs.can(node, user, 'r')) {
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

  runScript(content: string, name: string, args: string[], io: IO, env: RunEnv, source: boolean): number {
    if (env.depth >= MAX_DEPTH) {
      io.err(`bash: ${name}: maximum script nesting level exceeded (${MAX_DEPTH})\n`);
      return 1;
    }
    const env2: RunEnv = { ...env, depth: env.depth + 1, params: source ? env.params : [name, ...args], piped: false };
    const base: Base = { out: io.out, err: io.err, stdoutTerm: io.stdoutTerm };
    const savedCwd = this.sh.cwdPath;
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
    if (!source && this.sh.cwdPath !== savedCwd) {
      // scripts run in a child shell: the caller's cwd is unchanged
      this.sh.cwdPath = savedCwd;
      this.sh.env.PWD = savedCwd;
    }
    return code;
  }
}
