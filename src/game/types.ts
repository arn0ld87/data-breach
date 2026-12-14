import type { CommandRecord, ExecResult, KillRecord, ProgramRecord, Shell, ShellOptions } from '../shell/types';
import type { FxId, PulseId, SectorId } from '../world/api';
import type { SfxName } from '../audio/api';

/** Everything that happened during one entered terminal line. */
export interface ExecContext {
  shell: Shell;
  raw: string;
  result: ExecResult;
  records: CommandRecord[];
  kills: KillRecord[];
  programs: ProgramRecord[];
}

export interface StepEffect {
  fx: FxId;
  /** Camera viewpoint name for the security-cam cut (see world debug.viewpoint). */
  cam?: string;
  /** Sound to play together with the effect. */
  sound?: 'door' | 'powerup' | 'vault' | 'explosion' | 'spark' | 'unlock';
}

/**
 * A short reaction of the 3D world to something typed at the terminal that is not a solved step:
 * a wrong code, a signal the process ignored, a refused restart. May fire any number of times.
 */
export interface Feedback {
  id: string;
  when: (ctx: ExecContext) => boolean;
  pulse?: PulseId;
  sound?: SfxName;
}

/** A radio message from a human colleague (not TUX-9). */
export interface RadioLine {
  from: 'alex';
  text: string;
}

/** Optional evidence the player can find while working; never blocks progress. */
export interface Evidence {
  id: string;
  /** Short label for the toast and the final report. */
  label: string;
  check: (ctx: ExecContext) => boolean;
  radio: RadioLine;
}

export interface Step {
  id: string;
  /** Short objective title for the HUD. */
  title: string;
  /** What TUX-9 says when the step becomes active (the task, without the solution). */
  brief: string;
  /** Three escalating hints; the last one may show the full command. */
  hints: [string, string, string];
  /** Commands unlocked in the cheatsheet when this step is solved. */
  teaches: string[];
  /** TUX-9 after solving: why this command matters on real systems. */
  why: string;
  /**
   * One line that solves the step on a system where the earlier steps are solved. Defaults to the
   * third hint without its "Tippe: " prefix. Used to rebuild a station after `rollback`.
   */
  solution?: string;
  /** Files this step cannot be solved without. If one is gone or empty, Alex points to `rollback`. */
  needs?: string[];
  /** Win condition, evaluated after every entered line on this station. */
  check: (ctx: ExecContext) => boolean;
  /** World reactions when solved. */
  effects?: StepEffect[];
  /** Side effect on the station shell when solved (e.g. update the disk table). */
  onDone?: (shell: Shell) => void;
  /** Optional reaction to a typical mistake (returns a TUX line or null). */
  react?: (ctx: ExecContext) => string | null;
  /** Radio comment after the step is solved (voice clip `<id>-radio`). */
  radio?: RadioLine;
}

export interface GameHooks {
  /** Mark programs/commands that need game state. */
  isStepDone(id: string): boolean;
  say(text: string): void;
}

export interface Station {
  sector: SectorId;
  name: string;
  /** Shown as HUD subtitle. */
  tagline: string;
  /** TUX-9 when the player first arrives. */
  intro: string;
  shellOptions: () => ShellOptions;
  /** Register station-specific commands/programs (called for fresh and restored shells). */
  setup: (shell: Shell, hooks: GameHooks) => void;
  steps: Step[];
  /** TUX-9 when all steps are done. */
  outro: string;
  /** Radio after the intro / outro (voice clips `s<n>-radio-intro`, `s<n>-radio-outro`). */
  radioIntro?: RadioLine;
  radioOutro?: RadioLine;
  /** World reactions to attempts that do not solve a step. */
  feedback?: Feedback[];
  /** Optional evidence about who caused the outage. */
  evidence?: Evidence[];
}

export interface CheatEntry {
  cmd: string;
  category: 'Navigation' | 'Dateien' | 'Rechte' | 'Suche & Pipes' | 'Prozesse' | 'System';
  desc: string;
  examples: string[];
}
