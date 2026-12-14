import type { CommandRecord, Shell } from '../../shell/types';
import type { ExecContext } from '../types';
import { countInOutput, listedFiles, printed, showedWorkingDir, used } from '../checks.ts';
import type { ArgTest, Condition, RecordTest } from './schema';

/** Mutable facts of one running scenario that conditions can read. */
export interface ScenarioState {
  /** Flags set by scenario commands. */
  flags: ReadonlySet<string>;
  /** Whether the step with this id is solved. */
  isStepDone: (id: string) => boolean;
}

/** Keys that select the kind of a condition. Exactly one of them must be present. */
export const CONDITION_KEYS = [
  'all',
  'any',
  'not',
  'printed',
  'output',
  'used',
  'ran',
  'record',
  'program',
  'raw',
  'fact',
  'cwd',
  'file',
  'dir',
  'missing',
  'process',
  'killed',
  'flag',
  'stepDone',
] as const;

/** Extra keys each kind accepts next to its main key. */
export const CONDITION_MODIFIERS: Record<(typeof CONDITION_KEYS)[number], readonly string[]> = {
  all: [],
  any: [],
  not: [],
  printed: ['by'],
  output: ['times'],
  used: [],
  ran: ['arg', 'code'],
  record: [],
  program: ['code'],
  raw: [],
  fact: [],
  cwd: ['orBelow'],
  file: ['contains', 'executable'],
  dir: [],
  missing: [],
  process: ['alive'],
  killed: ['signal', 'notSignal'],
  flag: [],
  stepDone: [],
};

const regexCache = new Map<string, RegExp | null>();

/** Compiles a regular expression from data once; null if it is invalid. Flags: i, m, s, u. */
export function compileRegex(source: string, flags = ''): RegExp | null {
  const key = `${flags}/${source}`;
  let re = regexCache.get(key);
  if (re === undefined) {
    try {
      re = /^[imsu]*$/.test(flags) ? new RegExp(source, flags) : null;
    } catch {
      re = null;
    }
    regexCache.set(key, re);
  }
  return re;
}

function matches(source: string, text: string, flags = ''): boolean {
  return compileRegex(source, flags)?.test(text) ?? false;
}

/** The text of argument `index`, or an empty string. */
export function argValue(args: string[], index: number): string {
  return args[index] ?? '';
}

/** Whether one argument test holds for these arguments. */
export function argMatches(test: ArgTest, args: string[]): boolean {
  let value = argValue(args, test.arg);
  if (test.part) value = value.split(test.part.sep)[test.part.index] ?? '';
  if ('missing' in test) return value === '';
  if ('digits' in test) return value !== '' && value.replace(/\D/g, '') === test.digits;
  const wanted = Array.isArray(test.is) ? test.is : [test.is];
  if (test.ignoreCase) return wanted.some((w) => w.toUpperCase() === value.toUpperCase());
  return wanted.includes(value);
}

/** Whether one command record passes all tests of a `record` condition. */
function recordHolds(r: CommandRecord, t: RecordTest): boolean {
  if (t.name && !t.name.includes(r.name)) return false;
  if (t.code !== undefined && r.code !== t.code) return false;
  if (t.notCode !== undefined && r.code === t.notCode) return false;
  const arg = t.arg;
  if (arg !== undefined && !r.args.some((a) => matches(arg, a, t.flags))) return false;
  if (t.args && !t.args.every((a) => argMatches(a, r.args))) return false;
  const o = t.stdout;
  if (o) {
    const text = o.trim ? r.stdout.trim() : r.stdout;
    if (o.contains !== undefined && !text.includes(o.contains)) return false;
    if (o.lacks !== undefined && text.includes(o.lacks)) return false;
    if (o.matches !== undefined && !matches(o.matches, text, t.flags)) return false;
    if (o.lines) {
      const n = text.split('\n').length;
      if (o.lines.lt !== undefined && !(n < o.lines.lt)) return false;
      if (o.lines.gt !== undefined && !(n > o.lines.gt)) return false;
    }
  }
  return true;
}

/** True if the condition holds for the line just entered (`ctx`) and the system it left behind. */
export function evaluate(cond: Condition, ctx: ExecContext, state: ScenarioState): boolean {
  return run(cond, ctx.shell, ctx, state);
}

/**
 * Like `evaluate` but without a line: used inside scenario commands. Conditions about what a line
 * printed or ran (`printed`, `output`, `used`, `ran`, `record`, `program`, `raw`, `fact`, `killed`)
 * are false here.
 */
export function evaluateStatic(cond: Condition, shell: Shell, state: ScenarioState): boolean {
  return run(cond, shell, null, state);
}

function run(cond: Condition, shell: Shell, ctx: ExecContext | null, state: ScenarioState): boolean {
  const c = cond as Record<string, unknown>;
  const key = CONDITION_KEYS.find((k) => k in c);
  switch (key) {
    case 'all':
      return (c.all as Condition[]).every((x) => run(x, shell, ctx, state));
    case 'any':
      return (c.any as Condition[]).some((x) => run(x, shell, ctx, state));
    case 'not':
      return !run(c.not as Condition, shell, ctx, state);
    case 'printed': {
      if (!ctx) return false;
      const by = c.by as string[] | undefined;
      const text = c.printed as string;
      if (!by) return printed(ctx, text);
      return ctx.records.some((r) => by.includes(r.name) && r.stdout.includes(text));
    }
    case 'output':
      return ctx ? countInOutput(ctx, c.output as string) >= ((c.times as number | undefined) ?? 1) : false;
    case 'used':
      return ctx ? used(ctx, ...(c.used as string[])) : false;
    case 'ran': {
      if (!ctx) return false;
      const names = c.ran as string[];
      const arg = c.arg as string | undefined;
      const code = c.code as number | undefined;
      return ctx.records.some(
        (r) => names.includes(r.name) && (code === undefined || r.code === code) && (arg === undefined || r.args.some((a) => matches(arg, a))),
      );
    }
    case 'record':
      return ctx ? ctx.records.some((r) => recordHolds(r, c.record as RecordTest)) : false;
    case 'program': {
      if (!ctx) return false;
      const code = c.code as number | undefined;
      return ctx.programs.some((p) => p.id === c.program && (code === undefined || p.code === code));
    }
    case 'raw':
      return ctx ? matches(c.raw as string, ctx.raw) : false;
    case 'fact':
      if (!ctx) return false;
      return c.fact === 'showed-working-dir' ? showedWorkingDir(ctx) : c.fact === 'listed-files' ? listedFiles(ctx) : false;
    case 'cwd': {
      const path = c.cwd as string;
      const cwd = shell.cwd;
      if (cwd === path) return true;
      return c.orBelow === true && cwd.startsWith(path.endsWith('/') ? path : `${path}/`);
    }
    case 'file': {
      const path = c.file as string;
      if (!shell.fs.isFile(path)) return false;
      if (typeof c.contains === 'string' && !(shell.fs.readFile(path) ?? '').includes(c.contains)) return false;
      if (c.executable === true && ((shell.fs.stat(path)?.mode ?? 0) & 0o100) === 0) return false;
      return true;
    }
    case 'dir':
      return shell.fs.isDir(c.dir as string);
    case 'missing':
      return !shell.fs.exists(c.missing as string);
    case 'process': {
      const alive = shell.processes.some((p) => p.name === c.process);
      return c.alive === false ? !alive : alive;
    }
    case 'killed': {
      if (!ctx) return false;
      const signal = c.signal as number | undefined;
      const notSignal = c.notSignal as number | undefined;
      return ctx.kills.some(
        (k) => k.name === c.killed && (signal === undefined || k.signal === signal) && (notSignal === undefined || k.signal !== notSignal),
      );
    }
    case 'flag':
      return state.flags.has(c.flag as string);
    case 'stepDone':
      return state.isStepDone(c.stepDone as string);
    default:
      return false;
  }
}
