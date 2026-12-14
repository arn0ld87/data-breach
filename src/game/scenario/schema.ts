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
}

export interface FileNode {
  type: 'file';
  content: string;
  owner?: string;
  group?: string;
  mode?: number;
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
 * A line of command output: fixed text, or one of two texts depending on a condition.
 * In the text, `{{arg0}}`, `{{arg1}}`, ... stand for the arguments of the command (empty if absent).
 */
export type OutputLine = string | { if: Condition; then: string; else: string };

/** A test on the arguments of a scenario command (index 0 = first argument after the name). */
export type ArgTest =
  | { arg: number; is: string | string[] }
  /** The argument is absent or an empty string. */
  | { arg: number; missing: true }
  /** The digits of the argument equal `digits` (so "73-91" matches "7391"). */
  | { arg: number; digits: string };

/**
 * One branch of a scenario command. Rules are tried top to bottom; the first whose `args` and
 * `when` all hold answers. A command with no matching rule prints its usage with exit code 2.
 */
export interface CommandRule {
  args?: ArgTest[];
  when?: Condition;
  output: OutputLine[];
  /** Exit code, default 0. */
  code?: number;
  /** Flags to set when this rule answers (readable with the `flag` condition). */
  set?: string[];
}

/** A device or service utility that exists only in this scenario (e.g. `airlock`). */
export interface ScenarioCommand {
  name: string;
  man: ManEntry;
  /** Printed with exit code 2 when no rule matches. */
  usage: string;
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
  /** Files without which the step cannot be solved. */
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
    /** Root directory content. */
    fs: Record<string, FsNode>;
  };

  commands?: ScenarioCommand[];
  steps: ScenarioStep[];
  feedback?: ScenarioFeedback[];
  evidence?: ScenarioEvidence[];
}

/** World effects a scenario may reference; exported for editors and the validator. */
export type { FxId, PulseId };
