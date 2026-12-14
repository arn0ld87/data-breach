import type { ShellEvents } from './types';

/** Minimal typed event emitter for shell events. */
export class Emitter {
  private listeners: Partial<Record<keyof ShellEvents, Set<(p: never) => void>>> = {};

  on<K extends keyof ShellEvents>(event: K, cb: (payload: ShellEvents[K]) => void): () => void {
    const set = (this.listeners[event] ??= new Set()) as unknown as Set<(p: ShellEvents[K]) => void>;
    set.add(cb);
    return () => {
      set.delete(cb);
    };
  }

  emit<K extends keyof ShellEvents>(event: K, payload: ShellEvents[K]): void {
    const set = this.listeners[event] as unknown as Set<(p: ShellEvents[K]) => void> | undefined;
    if (!set) return;
    for (const cb of [...set]) {
      try {
        cb(payload);
      } catch {
        /* listener errors never break the shell */
      }
    }
  }
}
