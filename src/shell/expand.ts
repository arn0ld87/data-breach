import type { RunEnv } from './ctx';
import type { Word } from './parser';
import type { ShellHost } from './host';
import type { Base } from './exec-types';
import { MAX_DEPTH } from './exec-types';
import { fnmatchRe, nameCmp } from './util';

export type ExpandHost = Pick<ShellHost, 'vfs' | 'env' | 'home' | 'cwdPath' | 'user' | 'lastCode' | 'shellPid' | 'uidOf'>;
/** Runs one line in a nested context (command substitution). */
export type LineRunner = (line: string, env: RunEnv, base: Base) => number;

function escGlob(s: string): string {
  return s.replace(/[*?[\]\\]/g, '\\$&');
}

function hasUnescapedGlob(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\') {
      i++;
      continue;
    }
    if (s[i] === '*' || s[i] === '?' || s[i] === '[') return true;
  }
  return false;
}

function unescapeGlob(s: string): string {
  return s.replace(/\\(.)/g, '$1');
}

/** Word expansion (variables, command substitution, tilde, globbing). */
export class Expander {
  constructor(
    private readonly sh: ExpandHost,
    private readonly runLine: LineRunner,
  ) {}

  private getVar(name: string, env: RunEnv): string {
    if (name === '?') return String(this.sh.lastCode);
    if (name === '#') return String(Math.max(0, env.params.length - 1));
    if (name === '@' || name === '*') return env.params.slice(1).join(' ');
    if (name === '$') return String(this.sh.shellPid);
    if (name === '!') return '';
    if (name === '-') return 'himBH';
    if (/^\d+$/.test(name)) return env.params[parseInt(name, 10)] ?? '';
    if (name === 'PWD') return this.sh.cwdPath;
    if (name === 'RANDOM') return String(Math.floor(Math.random() * 32768));
    if (name === 'UID') return String(this.sh.uidOf(env.root ? 'root' : this.sh.user));
    return this.sh.env[name] ?? '';
  }

  private cmdSubst(src: string, env: RunEnv, base: Base): string {
    if (env.depth >= MAX_DEPTH) return '';
    let buf = '';
    const saved = this.sh.lastCode;
    this.runLine(src, { ...env, depth: env.depth + 1, piped: false }, { out: (s) => (buf += s), err: base.err, stdoutTerm: false });
    void saved;
    return buf.replace(/\n+$/, '');
  }

  expandWord(w: Word, env: RunEnv, base: Base, splitGlob = true): string[] {
    interface F {
      v: string;
      pat: string;
      glob: boolean;
    }
    const fields: F[] = [];
    let cur: F | null = null;
    const ensure = (): F => (cur ??= { v: '', pat: '', glob: false });
    let quotedAny = false;
    for (const part of w.parts) {
      if (part.k === 'lit') {
        const f = ensure();
        f.v += part.v;
        if (part.q) {
          f.pat += escGlob(part.v);
          quotedAny = true;
        } else {
          f.pat += part.v;
          if (/[*?[]/.test(part.v)) f.glob = true;
        }
        continue;
      }
      if (part.k === 'tilde') {
        const h = this.sh.env.HOME ?? this.sh.home;
        const f = ensure();
        f.v += h;
        f.pat += escGlob(h);
        continue;
      }
      let val: string;
      if (part.k === 'var') {
        val = this.getVar(part.name, env);
        if (part.len) val = String(val.length);
        else if (part.def !== undefined && val === '') val = part.def;
      } else val = this.cmdSubst(part.src, env, base);
      if (part.q || !splitGlob) {
        const f = ensure();
        f.v += val;
        f.pat += escGlob(val);
        quotedAny = true;
        continue;
      }
      const pieces = val.split(/[ \t\n]+/);
      pieces.forEach((pc, idx) => {
        if (idx > 0 && cur) {
          fields.push(cur);
          cur = null;
        }
        if (pc !== '') {
          const f = ensure();
          f.v += pc;
          f.pat += escGlob(pc);
        }
      });
    }
    if (cur) fields.push(cur);
    else if (quotedAny && fields.length === 0) fields.push({ v: '', pat: '', glob: false });
    const out: string[] = [];
    for (const f of fields) {
      if (splitGlob && f.glob && hasUnescapedGlob(f.pat)) {
        const m = this.glob(f.pat);
        if (m.length) {
          out.push(...m);
          continue;
        }
      }
      out.push(f.v);
    }
    return out;
  }

  /** Expand a glob pattern (backslash-escaped literals) against the VFS. */
  glob(pat: string): string[] {
    const vfs = this.sh.vfs;
    const absPat = pat.startsWith('/');
    const dirOnly = pat.endsWith('/');
    const comps = pat.split('/').filter((c) => c !== '');
    let cur: Array<[string, string]> = [[absPat ? '/' : '', absPat ? '/' : this.sh.cwdPath]];
    const join = (disp: string, name: string) => (disp === '' ? name : disp.endsWith('/') ? disp + name : disp + '/' + name);
    comps.forEach((comp, i) => {
      const last = i === comps.length - 1;
      const next: Array<[string, string]> = [];
      for (const [disp, path] of cur) {
        if (!hasUnescapedGlob(comp)) {
          const lit = unescapeGlob(comp);
          next.push([join(disp, lit), vfs.norm(lit, path)]);
          continue;
        }
        const node = vfs.tryGet(path, true);
        if (!node || node.kind !== 'dir' || !vfs.can(node, this.sh.user, 'r') || !vfs.can(node, this.sh.user, 'x')) continue;
        let re: RegExp;
        try {
          re = fnmatchRe(comp);
        } catch {
          continue;
        }
        const names = [...node.children.keys()].sort(nameCmp);
        for (const name of names) {
          if (name.startsWith('.') && !comp.startsWith('.') && !comp.startsWith('\\.')) continue;
          if (!re.test(name)) continue;
          const childPath = path === '/' ? '/' + name : path + '/' + name;
          if (!last || dirOnly) {
            const t = vfs.tryGet(childPath, true);
            if (!t || t.kind !== 'dir') continue;
          }
          next.push([join(disp, name), childPath]);
        }
      }
      cur = next;
    });
    return cur.filter(([, p]) => vfs.tryGet(p, false) !== null).map(([d]) => (dirOnly ? d + '/' : d));
  }
}
