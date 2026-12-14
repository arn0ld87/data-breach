// Minimal browser globals for running the game logic under Node. Import this before src/game.
const store = new Map<string, string>();

const storage = {
  getItem: (k: string): string | null => (store.has(k) ? store.get(k)! : null),
  setItem: (k: string, v: string): void => void store.set(k, String(v)),
  removeItem: (k: string): void => void store.delete(k),
  clear: (): void => store.clear(),
};

const g = globalThis as Record<string, unknown>;
g.localStorage = storage;
g.document = { hidden: false };
g.window = {
  addEventListener: () => {},
  setInterval: () => 0,
  // security-cam cuts wait several seconds in the real game; tests do not
  setTimeout: (fn: () => void) => {
    queueMicrotask(fn);
    return 0;
  },
};

export const fakeStorage = storage;
