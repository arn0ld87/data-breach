/** Small pure helpers shared by the shell engine. */

export type Errno = 'ENOENT' | 'ENOTDIR' | 'EACCES' | 'EISDIR' | 'EEXIST' | 'ENOTEMPTY' | 'EPERM' | 'EINVAL' | 'ELOOP' | 'EBUSY';

export const ERRMSG: Record<Errno, string> = {
  ENOENT: 'No such file or directory',
  ENOTDIR: 'Not a directory',
  EACCES: 'Permission denied',
  EISDIR: 'Is a directory',
  EEXIST: 'File exists',
  ENOTEMPTY: 'Directory not empty',
  EPERM: 'Operation not permitted',
  EINVAL: 'Invalid argument',
  ELOOP: 'Too many levels of symbolic links',
  EBUSY: 'Device or resource busy',
};

export class FsErr extends Error {
  constructor(public errno: Errno) {
    super(ERRMSG[errno]);
  }
}

export function errMsg(e: unknown): string {
  if (e instanceof FsErr) return ERRMSG[e.errno];
  if (e instanceof Error) return e.message;
  return String(e);
}

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function p2(n: number): string {
  return String(n).padStart(2, '0');
}

/** `ls -l` style date (UTC). */
export function lsDate(ms: number, now: number): string {
  const d = new Date(ms);
  const head = `${MONTHS[d.getUTCMonth()]} ${String(d.getUTCDate()).padStart(2, ' ')}`;
  const sixMonths = 182 * 24 * 3600 * 1000;
  if (Math.abs(now - ms) > sixMonths) return `${head}  ${d.getUTCFullYear()}`;
  return `${head} ${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}`;
}

export function isoDate(ms: number): string {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}`;
}

export function hhmm(ms: number): string {
  const d = new Date(ms);
  return `${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}`;
}

export function hhmmss(ms: number): string {
  const d = new Date(ms);
  return `${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}:${p2(d.getUTCSeconds())}`;
}

/** GNU style human readable size (powers of 1024, rounded up). Input in bytes. */
export function humanSize(bytes: number): string {
  if (bytes < 1024) return String(Math.ceil(bytes));
  const units = ['K', 'M', 'G', 'T', 'P', 'E'];
  let v = bytes / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  if (v < 10) {
    const r = Math.ceil(v * 10 - 1e-9) / 10;
    if (r >= 10) return `10${units[i]}`;
    return `${r.toFixed(1)}${units[i]}`;
  }
  const r = Math.ceil(v - 1e-9);
  if (r >= 1024 && i < units.length - 1) return `1.0${units[i + 1]}`;
  return `${r}${units[i]}`;
}

export function byteLen(s: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff) {
      n += 4;
      i++;
    } else n += 3;
  }
  return n;
}

export function basename(p: string): string {
  if (p === '/') return '/';
  const s = p.replace(/\/+$/, '');
  if (s === '') return '/';
  const i = s.lastIndexOf('/');
  return i < 0 ? s : s.slice(i + 1);
}

export function dirname(p: string): string {
  const s = p.replace(/\/+$/, '');
  if (s === '') return '/';
  const i = s.lastIndexOf('/');
  if (i < 0) return '.';
  if (i === 0) return '/';
  return s.slice(0, i).replace(/\/+$/, '') || '/';
}

export function joinPath(dir: string, name: string): string {
  if (dir === '/') return '/' + name;
  return dir.replace(/\/+$/, '') + '/' + name;
}

/** Split into lines; a trailing newline does not create an extra empty line. */
export function splitLines(s: string): string[] {
  if (s === '') return [];
  const lines = s.split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  return lines;
}

export function hasGlob(s: string): boolean {
  return /[*?[]/.test(s);
}

/** fnmatch pattern -> RegExp. Backslash escapes the next char. */
export function fnmatchRe(pat: string, flags = ''): RegExp {
  let re = '^';
  for (let i = 0; i < pat.length; i++) {
    const c = pat[i];
    if (c === '\\' && i + 1 < pat.length) {
      re += escapeRe(pat[++i]);
    } else if (c === '*') re += '.*';
    else if (c === '?') re += '.';
    else if (c === '[') {
      const end = pat.indexOf(']', i + 2);
      if (end < 0) {
        re += '\\[';
        continue;
      }
      let body = pat.slice(i + 1, end);
      let neg = false;
      if (body[0] === '!' || body[0] === '^') {
        neg = true;
        body = body.slice(1);
      }
      body = body
        .replace(/\[:alpha:\]/g, 'a-zA-Z')
        .replace(/\[:digit:\]/g, '0-9')
        .replace(/\[:alnum:\]/g, 'a-zA-Z0-9')
        .replace(/\[:upper:\]/g, 'A-Z')
        .replace(/\[:lower:\]/g, 'a-z')
        .replace(/\[:space:\]/g, '\\s')
        .replace(/\\/g, '\\\\')
        .replace(/\]/g, '\\]');
      re += `[${neg ? '^' : ''}${body}]`;
      i = end;
    } else re += escapeRe(c);
  }
  return new RegExp(re + '$', flags);
}

export function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
}

/** Approximation of the en_US collation GNU ls uses. */
export function nameCmp(a: string, b: string): number {
  const ka = a.replace(/^[._]+/, '').toLowerCase();
  const kb = b.replace(/^[._]+/, '').toLowerCase();
  if (ka < kb) return -1;
  if (ka > kb) return 1;
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Column layout like ls to a terminal (column-major). */
export function columnate(names: string[], width = 80): string[] {
  if (names.length === 0) return [];
  const sep = 2;
  for (let cols = Math.min(names.length, Math.floor(width / 3)); cols >= 1; cols--) {
    const rows = Math.ceil(names.length / cols);
    const widths: number[] = [];
    for (let c = 0; c < cols; c++) {
      let w = 0;
      for (let r = 0; r < rows; r++) {
        const n = names[c * rows + r];
        if (n !== undefined) w = Math.max(w, n.length);
      }
      widths.push(w);
    }
    const realCols = widths.filter((w, c) => names[c * rows] !== undefined).length;
    const total = widths.slice(0, realCols).reduce((a, b) => a + b, 0) + sep * (realCols - 1);
    if (total <= width || cols === 1) {
      const out: string[] = [];
      for (let r = 0; r < rows; r++) {
        let line = '';
        for (let c = 0; c < realCols; c++) {
          const n = names[c * rows + r];
          if (n === undefined) continue;
          const isLast = c === realCols - 1 || names[(c + 1) * rows + r] === undefined;
          line += isLast ? n : n.padEnd(widths[c] + sep);
        }
        out.push(line);
      }
      return out;
    }
  }
  return names.slice();
}

export function isValidName(s: string): boolean {
  return s !== '' && s !== '.' && s !== '..' && !s.includes('/');
}

/** Deterministic 32-bit string hash. */
export function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Shell-style quoting for messages: 'name' */
export function q(s: string): string {
  return `'${s}'`;
}

/** GNU curly quoting: ‘name’ */
export function cq(s: string): string {
  return `‘${s}’`;
}

export function modeString(kind: 'file' | 'dir' | 'link' | 'chr', mode: number): string {
  const t = kind === 'dir' ? 'd' : kind === 'link' ? 'l' : kind === 'chr' ? 'c' : '-';
  const bit = (m: number, ch: string) => ((mode & m) !== 0 ? ch : '-');
  let s = t;
  s += bit(0o400, 'r') + bit(0o200, 'w');
  s += mode & 0o4000 ? (mode & 0o100 ? 's' : 'S') : bit(0o100, 'x');
  s += bit(0o40, 'r') + bit(0o20, 'w');
  s += mode & 0o2000 ? (mode & 0o10 ? 's' : 'S') : bit(0o10, 'x');
  s += bit(0o4, 'r') + bit(0o2, 'w');
  s += mode & 0o1000 ? (mode & 0o1 ? 't' : 'T') : bit(0o1, 'x');
  return s;
}

export function padL(s: string | number, w: number): string {
  return String(s).padStart(w, ' ');
}

export function padR(s: string | number, w: number): string {
  return String(s).padEnd(w, ' ');
}

/** Interpret echo -e / printf backslash escapes. Returns [text, stop] where stop means \c was seen. */
export function unescapeC(s: string): [string, boolean] {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c !== '\\' || i + 1 >= s.length) {
      out += c;
      continue;
    }
    const n = s[++i];
    switch (n) {
      case 'n': out += '\n'; break;
      case 't': out += '\t'; break;
      case 'r': out += '\r'; break;
      case 'a': out += '\x07'; break;
      case 'b': out += '\b'; break;
      case 'e': out += '\x1b'; break;
      case 'v': out += '\v'; break;
      case 'f': out += '\f'; break;
      case '\\': out += '\\'; break;
      case 'c': return [out, true];
      case '0': {
        let oct = '';
        while (oct.length < 3 && /[0-7]/.test(s[i + 1] ?? '')) oct += s[++i];
        out += String.fromCharCode(parseInt(oct || '0', 8));
        break;
      }
      case 'x': {
        let hex = '';
        while (hex.length < 2 && /[0-9a-fA-F]/.test(s[i + 1] ?? '')) hex += s[++i];
        out += hex ? String.fromCharCode(parseInt(hex, 16)) : '\\x';
        break;
      }
      default:
        out += '\\' + n;
    }
  }
  return [out, false];
}
