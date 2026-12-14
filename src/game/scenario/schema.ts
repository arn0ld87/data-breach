/**
 * Declarative scenario format: a station (or a sandbox exercise) as plain data.
 *
 * A `Scenario` contains no functions and survives `JSON.parse(JSON.stringify(x))` unchanged, so it
 * can live in a .ts file, a .json file or come from an editor. `compileScenario` (compile.ts) turns
 * it into the `Station` the game runs; `validateScenario` (validate.ts) reports mistakes with paths.
 *
 * Documentation with a worked example: docs/SCENARIO_FORMAT.md
 */
import type { DiskSpec, ManEntry, ProcSpec } from '../../shell/types';
import type { FxId, PulseId, SectorId } from '../../world/api';
import type { SfxName } from '../../audio/api';
import type { RadioLine, StepEffect } from '../types';

export const SCENARIO_FORMAT = 1;

// ---------------------------------------------------------------- conditions

/**
 * A fact about the line the player just entered or about the system it left behind.
 * Conditions describe results, never the command that produced them.
 */
export type Condition =
  // --- combinators
  | { all: Condition[] }
  | { any: Condition[] }
  | { not: Condition }
  // --- what the line printed
  /** Some command of the line wrote `printed` to its stdout (also into a pipe or a file). */
  | { printed: string; by?: string[] }
  /** The terminal output of the whole line contains `output`; `times` = at least that often. */
  | { output: string; times?: number }
  // --- what the line ran
  /** One of these commands ran and succeeded. */
  | { used: string[] }
  /** One of these commands ran (any exit code) with an argument matching the regular expression. */
  | { ran: string[]; arg?: string; code?: number }
  /** One command of the line passes all the tests in `record` (they bind to the same record). */
  | { record: RecordTest }
  /** The file with this program id was run (see FileNode.program); `code` restricts the exit code. */
  | { program: string; code?: number }
  /** The raw line matches this regular expression. Last resort; prefer the others. */
  | { raw: string }
  /** Named facts with a tolerant built-in definition (see checks.ts). */
  | { fact: 'showed-working-dir' | 'listed-files' }
  // --- the system afterwards
  /** The working directory is `cwd` or (with `orBelow`) inside it. */
  | { cwd: string; orBelow?: boolean }
  /** A regular file; with `contains` also its content, with `executable` its mode for the user. */
  | { file: string; contains?: string; executable?: boolean }
  | { dir: string }
  /** Neither a file nor a directory exists at this path. */
  | { missing: string }
  /** A process with this name is running (`alive: false`: is gone). */
  | { process: string; alive?: boolean }
  /** The line killed a process with this name; `signal` restricts the signal number. */
  | { killed: string; signal?: number; notSignal?: number }
  // --- scenario state
  /** A flag set by a scenario command (see CommandRule.set). */
  | { flag: string }
  /** An earlier step of this scenario is solved. */
  | { stepDone: string };

/**
 * Tests on ONE command record of the line. All given tests must hold for the same record, which is
 * what `all` over line-wide conditions cannot express.
 */
export interface RecordTest {
  /** The command name is one of these. */
  name?: string[];
  /** Exit code equals / does not equal. */
  code?: number;
  notCode?: number;
  /** Some argument matches this regular expression. */
  arg?: string;
  /** Positional tests on the arguments (same as in a command rule). */
  args?: ArgTest[];
  stdout?: StdoutTest;
  /** Regular expression flags for `arg` and `stdout.matches`: any of i, m, s, u. */
  flags?: string;
}

/** Tests on the stdout of one command. */
export interface StdoutTest {
  contains?: string;
  /** stdout does not contain this text. */
  lacks?: string;
  /** stdout matches this regular expression. */
  matches?: string;
  /** Run the tests on the trimmed stdout. */
  trim?: boolean;
  /** Number of lines, counted as the pieces of stdout split at newlines. `lt`: fewer than, `gt`: more than. */
  lines?: { lt?: number; gt?: number };
}

// ---------------------------------------------------------------- file system

/** A generated log file (deterministic for a given seed, see loggen.ts). */
export interface LogNode {
  type: 'log';
  seed: number;
  lines: number;
  host: string;
  templates: string[];
  /** Fixed lines by index (0-based), e.g. the one line the player has to find. */
  inject?: Record<number, string>;
  owner?: string;
  mode?: number;
  /** Lines that `tail -f` appends over time. */
  follow?: string[];
}

export interface FileNode {
  /** Optional: a node with `content` and no `type` is a file. */
  type?: 'file';
  content: string;
  owner?: string;
  group?: string;
  mode?: number;
  /** Id of a scenario program: running the file runs that program (needs the x bit for `./file`). */
  program?: string;
  /** The file is an archive (tar, zip) holding these entries; `tar -x` and `unzip` extract them. */
  archive?: Record<string, FsNode>;
  /** Lines that `tail -f` appends over time. */
  follow?: string[];
  /** Size in bytes shown by `ls -l` and `du`; default is the length of `content`. */
  size?: number;
}

export interface DirNode {
  type: 'dir';
  owner?: string;
  group?: string;
  mode?: number;
  children: Record<string, FsNode>;
}

/** A plain string is a file owned by the scenario user with mode 644. */
export type FsNode = string | FileNode | DirNode | LogNode;

// ---------------------------------------------------------------- scenario commands

/**
 * A line of command output: fixed text, or one of two texts depending on a condition. Without
 * `else` the line is left out when the condition does not hold, so lists can have a varying length.
 *
 * In the text, `{{arg0}}`, `{{arg1}}`, ... stand for the arguments of the command (empty if absent)
 * and `{{name}}` for a value of the rule (see CommandRule.values). A placeholder may be followed by
 * transforms, joined with `|`: `upper`, `lower`, `strip:SUFFIX` (removes the suffix if present).
 * Example: `{{arg1|strip:.service}}`.
 */
export type OutputLine = string | { if: Condition; then: string; else?: string };

/**
 * A test on the arguments of a scenario command (index 0 = first argument after the name).
 * `part` first cuts the argument at `sep` and takes the piece at `index` (empty if there is none).
 */
export type ArgTest = (
  | { arg: number; is: string | string[]; ignoreCase?: boolean }
  /** The argument is absent or an empty string. */
  | { arg: number; missing: true }
  /** The digits of the argument equal `digits` (so "73-91" matches "7391"). */
  | { arg: number; digits: string }
) & { part?: { sep: string; index: number } };

/** A value computed from the arguments, usable in output as `{{name}}`. */
export type ValueExpr =
  /** How many of these tests hold (a number from 0 to the list length). */
  { matches: ArgTest[] };

/** A change to the file system made when a rule answers. */
export type RuleAction =
  /** Create or overwrite a file. */
  | { write: string; content: string; mode?: number; program?: string }
  /** Add text to the end of a file (created if missing). */
  | { append: string; content: string }
  /** Remove a file or directory. */
  | { remove: string };

/**
 * One branch of a scenario command or program. Rules are tried top to bottom; the first whose
 * `args`, `root` and `when` all hold answers. With no matching rule the command prints its usage
 * with exit code 2.
 */
export interface CommandRule {
  args?: ArgTest[];
  /** Only when run with `sudo` (true) or without (false). */
  root?: boolean;
  when?: Condition;
  /** Values for `{{name}}` in `output`, computed from the arguments. */
  values?: Record<string, ValueExpr>;
  output: OutputLine[];
  /** Exit code, default 0. */
  code?: number;
  /** Flags to set when this rule answers (readable with the `flag` condition). */
  set?: string[];
  /** File system changes, made in order when this rule answers. */
  actions?: RuleAction[];
}

/** A device or service utility that exists only in this scenario (e.g. `airlock`). */
export interface ScenarioCommand {
  name: string;
  man: ManEntry;
  /** Printed with exit code 2 when no rule matches. */
  usage: string;
  rules: CommandRule[];
}

/**
 * What a file runs when executed (a node with `program: id`, see FileNode). Uses the same rules as
 * a command. With no matching rule it prints `usage` (default empty) with exit code 2.
 */
export interface ScenarioProgram {
  id: string;
  usage?: string;
  rules: CommandRule[];
}

// ---------------------------------------------------------------- objectives

export interface ScenarioStep {
  id: string;
  title: string;
  /** What the companion says when the step becomes active (voice clip key `<id>-brief`). */
  brief: string;
  /** Three escalating hints; the third may be the full command, prefixed with "Tippe: ". */
  hints: [string, string, string];
  /** Cheatsheet entries unlocked by solving the step. */
  teaches: string[];
  /** Why the command matters on real systems (voice clip key `<id>-why`). */
  why: string;
  /** Solving line if it differs from the third hint; used by `rollback`. */
  solution?: string;
  /** Files without which the step cannot be solved: in `system.fs` or written by a rule (`actions`). */
  needs?: string[];
  /** The win condition. */
  done: Condition;
  /** Persistent world reactions when solved. */
  effects?: StepEffect[];
  /** Replace the table shown by `df` when solved. */
  setDisks?: DiskSpec[];
  /** Companion lines for typical mistakes; the first matching one is spoken. */
  mistakes?: { when: Condition; say: string }[];
  /** Radio comment after solving (voice clip key `<id>-radio`). */
  radio?: RadioLine;
}

/** A short world reaction to an attempt that solves nothing; may fire any number of times. */
export interface ScenarioFeedback {
  id: string;
  when: Condition;
  pulse?: PulseId;
  sound?: SfxName;
}

/** Optional evidence; never blocks progress. */
export interface ScenarioEvidence {
  id: string;
  label: string;
  found: Condition;
  radio: RadioLine;
}

// ---------------------------------------------------------------- the scenario

export interface Scenario {
  /** Format version, currently 1. */
  format: typeof SCENARIO_FORMAT;
  /** Unique id, e.g. "storage-bay". */
  id: string;
  /** The 3D sector this scenario plays in. */
  sector: SectorId;
  name: string;
  tagline: string;
  /** Companion on arrival (voice clip key `s<sector>-intro`). */
  intro: string;
  /** Companion when all steps are done (voice clip key `s<sector>-outro`). */
  outro: string;
  radioIntro?: RadioLine;
  radioOutro?: RadioLine;

  system: {
    hostname: string;
    user: string;
    home: string;
    env?: Record<string, string>;
    disks?: DiskSpec[];
    processes?: ProcSpec[];
    /** Password `sudo` asks for. Without it sudo needs none. */
    sudoPassword?: string;
    /** Root directory content. */
    fs: Record<string, FsNode>;
  };

  commands?: ScenarioCommand[];
  programs?: ScenarioProgram[];
  steps: ScenarioStep[];
  feedback?: ScenarioFeedback[];
  evidence?: ScenarioEvidence[];
}

/** World effects a scenario may reference; exported for editors and the validator. */
export type { FxId, PulseId };
