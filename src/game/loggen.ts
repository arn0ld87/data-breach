/** Deterministic pseudo-random helpers for generating believable log files. */

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pad(n: number, w = 2): string {
  return String(n).padStart(w, '0');
}

export interface LogOptions {
  seed: number;
  lines: number;
  /** Start time in seconds since midnight. */
  start?: number;
  host: string;
  /** Message templates; `{n}` → random number, `{ip}` → random ip, `{user}` → random user. */
  templates: string[];
  /** Fixed lines injected at given 0-based line indexes (timestamp is prefixed automatically). */
  inject?: Record<number, string>;
  date?: string;
}

const USERS = ['micha', 'tkessler', 'nbrem', 'svc-backup', 'operator', 'root', 'mostwind', 'guest'];

export function makeLog(o: LogOptions): string {
  const rnd = mulberry32(o.seed);
  const out: string[] = [];
  let t = o.start ?? 3 * 3600 + 12 * 60;
  const date = o.date ?? 'Mar 14';
  for (let i = 0; i < o.lines; i++) {
    t += 1 + Math.floor(rnd() * 37);
    const stamp = `${date} ${pad(Math.floor(t / 3600) % 24)}:${pad(Math.floor(t / 60) % 60)}:${pad(t % 60)}`;
    let msg = o.inject?.[i];
    if (msg === undefined) {
      msg = o.templates[Math.floor(rnd() * o.templates.length)]
        .replace(/\{n\}/g, () => String(1000 + Math.floor(rnd() * 9000)))
        .replace(/\{ip\}/g, () => `10.9.${Math.floor(rnd() * 255)}.${1 + Math.floor(rnd() * 253)}`)
        .replace(/\{user\}/g, () => USERS[Math.floor(rnd() * USERS.length)]);
    }
    out.push(`${stamp} ${o.host} ${msg}`);
  }
  return out.join('\n') + '\n';
}

/** True if any successful command record with that name exists in the context. */
export function ran(records: { name: string; code: number }[], name: string): boolean {
  return records.some((r) => r.name === name && r.code === 0);
}
