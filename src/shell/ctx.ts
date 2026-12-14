import type { ShellImpl } from './shell';
import type { VNode } from './vfs';
import { FsErr, errMsg } from './util';

export interface RunEnv {
  /** Effective root (sudo). */
  root: boolean;
  /** Script nesting depth. */
  depth: number;
  /** Positional parameters, [0] = $0. */
  params: string[];
  piped: boolean;
  raw: string;
  sudo: boolean;
}

export interface CmdCtx {
  sh: ShellImpl;
  name: string;
  args: string[];
  stdin: string;
  /** stdin is the (empty) terminal, not a pipe or file. */
  stdinTerm: boolean;
  /** stdout goes to the terminal (affects ls column output). */
  stdoutTerm: boolean;
  root: boolean;
  /** Effective user name. */
  user: string;
  cwd: string;
  env: RunEnv;
  out(s: string): void;
  err(s: string): void;
}

export type CmdFn = (c: CmdCtx) => number;

export interface CmdDef {
  fn: CmdFn;
  /** Shell builtin (not runnable via sudo, `which` finds nothing). */
  builtin?: boolean;
  /** Do not intercept --help. */
  noHelp?: boolean;
}

export interface OptSpec {
  /** Boolean short flags, e.g. 'laAhR1'. */
  flags?: string;
  /** Short options taking an argument, e.g. 'nC'. */
  args?: string;
  /** Long options: name -> short key. Append '=' to the name if it takes an argument. */
  long?: Record<string, string>;
  /** Accept -NUM (head/tail): stored under '#'. */
  numeric?: boolean;
  /** Stop option parsing at the first operand. */
  stopAtOperand?: boolean;
}

export interface Parsed {
  o: Record<string, string | true>;
  /** Every value given for arg options, in order. */
  multi: Record<string, string[]>;
  rest: string[];
}

/** GNU getopt_long style parser (permuting). Prints errors itself and returns null on failure. */
export function getopt(c: CmdCtx, spec: OptSpec, argv: string[] = c.args): Parsed | null {
  const o: Record<string, string | true> = {};
  const multi: Record<string, string[]> = {};
  const rest: string[] = [];
  const flags = spec.flags ?? '';
  const withArg = spec.args ?? '';
  const setArg = (k: string, v: string) => {
    o[k] = v;
    (multi[k] ??= []).push(v);
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--') {
      rest.push(...argv.slice(i + 1));
      break;
    }
    if (a.startsWith('--') && a.length > 2) {
      const eq = a.indexOf('=');
      const name = eq >= 0 ? a.slice(2, eq) : a.slice(2);
      const long = spec.long ?? {};
      const candidates = Object.keys(long).filter((k) => k.replace(/=$/, '').startsWith(name));
      const exact = Object.keys(long).find((k) => k.replace(/=$/, '') === name);
      const key = exact ?? (candidates.length === 1 ? candidates[0] : undefined);
      if (!key) {
        c.err(`${c.name}: unrecognized option '${a}'\nTry '${c.name} --help' for more information.\n`);
        return null;
      }
      const short = long[key];
      if (key.endsWith('=')) {
        let v: string | undefined = eq >= 0 ? a.slice(eq + 1) : argv[++i];
        if (v === undefined) {
          c.err(`${c.name}: option '--${key.slice(0, -1)}' requires an argument\nTry '${c.name} --help' for more information.\n`);
          return null;
        }
        setArg(short, v);
      } else o[short] = true;
      continue;
    }
    if (a.startsWith('-') && a.length > 1) {
      if (spec.numeric && /^-\d+$/.test(a)) {
        o['#'] = a.slice(1);
        continue;
      }
      for (let j = 1; j < a.length; j++) {
        const ch = a[j];
        if (withArg.includes(ch)) {
          let v: string | undefined = a.slice(j + 1);
          if (v === '') v = argv[++i];
          if (v === undefined) {
            c.err(`${c.name}: option requires an argument -- '${ch}'\nTry '${c.name} --help' for more information.\n`);
            return null;
          }
          setArg(ch, v);
          break;
        }
        if (flags.includes(ch)) {
          o[ch] = true;
          continue;
        }
        c.err(`${c.name}: invalid option -- '${ch}'\nTry '${c.name} --help' for more information.\n`);
        return null;
      }
      continue;
    }
    rest.push(a);
    if (spec.stopAtOperand) {
      rest.push(...argv.slice(i + 1));
      break;
    }
  }
  return { o, multi, rest };
}

/** Resolve a user-supplied path to an absolute path. */
export function abs(c: CmdCtx, p: string): string {
  return c.sh.vfs.norm(p, c.cwd);
}

/** Lookup with permission checks; returns node or prints `${prefix}: msg` and returns null. */
export function lookupOr(c: CmdCtx, p: string, fmt: (msg: string) => string, follow = true): VNode | null {
  try {
    return c.sh.vfs.lookup(abs(c, p), c.user, follow);
  } catch (e) {
    c.err(fmt(errMsg(e)) + '\n');
    return null;
  }
}

/** Read the content of a file operand for text tools (cat, grep, ...). Prints errors. */
export function readText(c: CmdCtx, p: string, prog = c.name): string | null {
  if (p === '-') return c.stdin;
  try {
    return c.sh.vfs.readFile(abs(c, p), c.user);
  } catch (e) {
    c.err(`${prog}: ${p}: ${errMsg(e)}\n`);
    return null;
  }
}

export function isErr(e: unknown, errno: string): boolean {
  return e instanceof FsErr && e.errno === errno;
}
