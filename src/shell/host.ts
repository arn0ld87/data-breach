import type { DiskSpec, Proc, ShellEvents } from './types';
import type { Vfs } from './vfs';

/**
 * The shell state the extracted modules work on. `ShellImpl` implements it;
 * each module narrows it with `Pick<>` to the fields it really uses.
 */
export interface ShellHost {
  readonly hostname: string;
  readonly user: string;
  readonly home: string;
  readonly shellPid: number;
  vfs: Vfs;
  cwdPath: string;
  oldpwd: string | null;
  hist: string[];
  histOffset: number;
  env: Record<string, string>;
  procs: Proc[];
  disks: DiskSpec[];
  sudoPassword?: string;
  sudoAuthed: boolean;
  lastCode: number;
  uidOf(name: string): number;
  emit<K extends keyof ShellEvents>(event: K, payload: ShellEvents[K]): void;
}
