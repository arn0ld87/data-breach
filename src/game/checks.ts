import type { Shell } from '../shell/types';
import type { ExecContext, Step } from './types';

/**
 * Building blocks for step checks. A check asks what the player found out or changed, not which
 * command they typed: any command line that prints the fact or leaves the right state counts.
 */

type Record = ExecContext['records'][number];

/** Some command of the line printed `text` (also when its output went into a pipe or a file). */
export function printed(c: ExecContext, text: string): boolean {
  return c.records.some((r) => r.stdout.includes(text));
}

/** Some command of the line succeeded and is one of `names`. */
export function used(c: ExecContext, ...names: string[]): boolean {
  return c.records.some((r) => r.code === 0 && names.includes(r.name));
}

/** A command of the line that is one of `names` and passes `test` (exit code is not checked). */
export function usedWith(c: ExecContext, names: string[], test: (r: Record) => boolean): boolean {
  return c.records.some((r) => names.includes(r.name) && test(r));
}

/** The line showed where the player is: pwd, or anything that prints exactly the working directory. */
export function showedWorkingDir(c: ExecContext): boolean {
  return c.records.some((r) => r.code === 0 && (r.name === 'pwd' || r.stdout.trim() === c.shell.cwd));
}

/** The line listed directory contents: ls, dir, tree, find, or echo with a glob. */
export function listedFiles(c: ExecContext): boolean {
  return used(c, 'ls', 'dir', 'tree', 'find') || (used(c, 'echo') && /[*?]/.test(c.raw));
}

/** How often `needle` shows up in what the whole line printed to the terminal. */
export function countInOutput(c: ExecContext, needle: string): number {
  return c.result.output.split(needle).length - 1;
}

/** The line that solves a step on a system where the earlier steps are solved. */
export function solutionOf(step: Step): string {
  return step.solution ?? step.hints[2].replace(/^Tippe:\s*/, '');
}

/** Files the step needs that are gone or empty (so the step can no longer be solved). */
export function missingFor(step: Step, shell: Shell): string[] {
  return (step.needs ?? []).filter((path) => !shell.fs.isFile(path) || shell.fs.stat(path)?.size === 0);
}
