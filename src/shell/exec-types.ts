import type { RunEnv } from './ctx';
import type { ListItem } from './parser';
import type { FileNode } from './vfs';

/** Maximum script / command-substitution nesting. */
export const MAX_DEPTH = 16;

export function trimNl(s: string): string {
  return s.endsWith('\n') ? s.slice(0, -1) : s;
}

/** Streams a single command runs with. */
export interface IO {
  stdin: string;
  stdinTerm: boolean;
  stdoutTerm: boolean;
  out(s: string): void;
  err(s: string): void;
}

/** Output side of the enclosing context (terminal buffer or substitution capture). */
export interface Base {
  out(s: string): void;
  err(s: string): void;
  stdoutTerm: boolean;
}

/** A command list paused at a sudo password prompt. */
export interface Pending {
  items: ListItem[];
  idx: number;
  code: number;
  attempts: number;
  env: RunEnv;
}

export type Sink = { kind: 'term' } | { kind: 'err' } | { kind: 'pipe' } | { kind: 'null' } | { kind: 'file'; node: FileNode };
