import type { CompletionResult } from './types';
import type { ShellHost } from './host';
import type { Registry } from './registry';
import { nameCmp } from './util';

export type CompleteHost = Pick<ShellHost, 'vfs' | 'cwdPath' | 'home' | 'user'>;

/** Tab completion for a command line. Never throws. */
export function complete(sh: CompleteHost, registry: Registry, line: string): CompletionResult {
  try {
    return completeInner(sh, registry, line);
  } catch {
    return { line, candidates: [] };
  }
}

function completeInner(sh: CompleteHost, registry: Registry, line: string): CompletionResult {
  let segStart = 0;
  let quote: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '\\') {
      i++;
      continue;
    }
    if (ch === "'" || ch === '"') quote = ch;
    else if ('|;&('.includes(ch)) segStart = i + 1;
  }
  const seg = line.slice(segStart);
  const words: string[] = [];
  {
    let cur = '';
    let q: string | null = null;
    let has = false;
    for (let i = 0; i < seg.length; i++) {
      const ch = seg[i];
      if (q) {
        cur += ch;
        if (ch === q) q = null;
        continue;
      }
      if (ch === '\\' && i + 1 < seg.length) {
        cur += ch + seg[++i];
        has = true;
        continue;
      }
      if (ch === ' ' || ch === '\t') {
        if (has) words.push(cur);
        cur = '';
        has = false;
        continue;
      }
      if (ch === "'" || ch === '"') q = ch;
      cur += ch;
      has = true;
    }
    if (has) words.push(cur);
  }
  const trailing = seg === '' || /[ \t]$/.test(seg) && !/\\[ \t]$/.test(seg);
  const partial = trailing ? '' : words[words.length - 1] ?? '';
  let prev = trailing ? words : words.slice(0, -1);
  while (prev.length && /^[A-Za-z_]\w*=/.test(prev[0])) prev = prev.slice(1);
  let cmdName = prev[0];
  let commandMode = prev.length === 0;
  if (prev[0] === 'sudo') {
    const after = prev.slice(1).filter((w) => !w.startsWith('-'));
    if (after.length === 0) commandMode = true;
    cmdName = after[0];
  } else if (prev.length === 1 && ['which', 'man', 'type', 'help', 'whatis', 'xargs'].includes(prev[0])) commandMode = true;
  const dirsOnly = !commandMode && (cmdName === 'cd' || cmdName === 'rmdir' || cmdName === 'pushd');
  const esc = (s: string) => s.replace(/([ \t'"\\$&|;<>()*?[\]!#`])/g, '\\$1');
  const finish = (names: string[], base: string, suffixFor: (n: string) => string): CompletionResult => {
    if (!names.length) return { line, candidates: [] };
    if (names.length === 1) {
      const n = names[0];
      return { line: line + esc(n.slice(base.length)) + suffixFor(n), candidates: [] };
    }
    let lcp = names[0];
    for (const n of names) while (!n.startsWith(lcp)) lcp = lcp.slice(0, -1);
    return { line: line + esc(lcp.slice(base.length)), candidates: names.map((n) => n + (suffixFor(n) === '/' ? '/' : '')) };
  };
  if (commandMode && !partial.includes('/') && !partial.startsWith('~')) {
    const names = registry.commandNames().filter((n) => n.startsWith(partial) && n !== '.');
    return finish(names, partial, () => ' ');
  }
  // path completion
  const unq = partial.replace(/^["']/, '').replace(/\\(.)/g, '$1');
  if (unq === '~') return { line: line + '/', candidates: [] };
  const slash = unq.lastIndexOf('/');
  const dirPart = slash >= 0 ? unq.slice(0, slash + 1) : '';
  const base = slash >= 0 ? unq.slice(slash + 1) : unq;
  const dirAbs = dirPart === '' ? sh.cwdPath : sh.vfs.norm(dirPart, sh.cwdPath, sh.home);
  const dir = sh.vfs.tryGet(dirAbs, true);
  if (!dir || dir.kind !== 'dir' || !sh.vfs.can(dir, sh.user, 'r')) return { line, candidates: [] };
  const isDir = new Map<string, boolean>();
  const names: string[] = [];
  for (const [n, ch] of dir.children) {
    if (!n.startsWith(base)) continue;
    if (n.startsWith('.') && !base.startsWith('.')) continue;
    const t = ch.kind === 'link' ? sh.vfs.tryGet(dirAbs === '/' ? '/' + n : dirAbs + '/' + n, true) : ch;
    const d = !!t && t.kind === 'dir';
    if (dirsOnly && !d) continue;
    if (commandMode && !d && !(t && t.kind === 'file' && (t.mode & 0o111))) continue;
    isDir.set(n, d);
    names.push(n);
  }
  names.sort(nameCmp);
  return finish(names, base, (n) => (isDir.get(n) ? '/' : ' '));
}
