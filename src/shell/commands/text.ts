import type { CmdCtx, CmdDef } from '../ctx';
import { abs, getopt, readText } from '../ctx';
import type { VNode } from '../vfs';
import { basename, byteLen, cq, dirname, errMsg, fnmatchRe, padL, q, splitLines, unescapeC, nameCmp } from '../util';

// ---------------------------------------------------------------- echo / printf

const echo: CmdDef = {
  builtin: true,
  noHelp: true,
  fn: (c) => {
    let i = 0;
    let nl = true;
    let esc = false;
    while (i < c.args.length && /^-[neE]+$/.test(c.args[i])) {
      for (const ch of c.args[i].slice(1)) {
        if (ch === 'n') nl = false;
        else if (ch === 'e') esc = true;
        else esc = false;
      }
      i++;
    }
    let text = c.args.slice(i).join(' ');
    if (esc) {
      const [t, stop] = unescapeC(text);
      text = t;
      if (stop) nl = false;
    }
    c.out(text + (nl ? '\n' : ''));
    return 0;
  },
};

function printfFormat(c: CmdCtx, fmt: string, args: string[]): { text: string; used: number; ok: boolean } {
  let out = '';
  let ai = 0;
  let ok = true;
  const next = () => (ai < args.length ? args[ai++] : undefined);
  const num = (s: string | undefined): number => {
    if (s === undefined || s === '') return 0;
    if (/^'./.test(s) || /^"./.test(s)) return s.charCodeAt(1);
    const v = Number(s);
    if (isNaN(v)) {
      c.err(`bash: printf: ${s}: invalid number\n`);
      ok = false;
      return parseFloat(s) || 0;
    }
    return v;
  };
  for (let i = 0; i < fmt.length; i++) {
    const ch = fmt[i];
    if (ch === '\\') {
      const [t] = unescapeC(fmt.slice(i, i + 2 + (fmt[i + 1] === '0' || fmt[i + 1] === 'x' ? 3 : 0)));
      const m = /^\\(0[0-7]{0,3}|x[0-9a-fA-F]{1,2}|.)/.exec(fmt.slice(i));
      if (m) {
        out += unescapeC(m[0])[0];
        i += m[0].length - 1;
      } else out += t;
      continue;
    }
    if (ch !== '%') {
      out += ch;
      continue;
    }
    const m = /^%([-+ 0#]*)(\d+|\*)?(?:\.(\d+|\*))?([sdifxXocbeEgG%])/.exec(fmt.slice(i));
    if (!m) {
      out += ch;
      continue;
    }
    i += m[0].length - 1;
    const flags = m[1];
    let width = m[2] === '*' ? num(next()) : m[2] ? parseInt(m[2], 10) : 0;
    const prec = m[3] === '*' ? num(next()) : m[3] !== undefined ? parseInt(m[3], 10) : undefined;
    const conv = m[4];
    let s: string;
    switch (conv) {
      case '%':
        out += '%';
        continue;
      case 's':
        s = next() ?? '';
        if (prec !== undefined) s = s.slice(0, prec);
        break;
      case 'b':
        s = unescapeC(next() ?? '')[0];
        break;
      case 'c':
        s = (next() ?? '').charAt(0);
        break;
      case 'd':
      case 'i': {
        const v = Math.trunc(num(next()));
        s = String(Math.abs(v));
        if (prec !== undefined) s = s.padStart(prec, '0');
        s = (v < 0 ? '-' : flags.includes('+') ? '+' : flags.includes(' ') ? ' ' : '') + s;
        break;
      }
      case 'x':
      case 'X':
      case 'o': {
        const v = Math.trunc(num(next()));
        s = (v >>> 0).toString(conv === 'o' ? 8 : 16);
        if (conv === 'X') s = s.toUpperCase();
        break;
      }
      default: {
        const v = num(next());
        if (conv === 'e' || conv === 'E') s = v.toExponential(prec ?? 6);
        else if (conv === 'g' || conv === 'G') s = String(Number(v.toPrecision(prec || 6)));
        else s = v.toFixed(prec ?? 6);
        if (conv === 'E' || conv === 'G') s = s.toUpperCase();
        if (v >= 0 && flags.includes('+')) s = '+' + s;
      }
    }
    if (width < 0) {
      width = -width;
      s = s.padEnd(width);
    } else if (flags.includes('-')) s = s.padEnd(width);
    else if (flags.includes('0') && /[dioxXfeEgG]/.test(conv)) {
      const neg = s.startsWith('-') || s.startsWith('+');
      s = neg ? s[0] + s.slice(1).padStart(width - 1, '0') : s.padStart(width, '0');
    } else s = s.padStart(width);
    out += s;
  }
  return { text: out, used: ai, ok };
}

const printf: CmdDef = {
  builtin: true,
  fn: (c) => {
    let args = c.args;
    if (args[0] === '--') args = args.slice(1);
    if (!args.length) {
      c.err('printf: usage: printf [-v var] format [arguments]\n');
      return 2;
    }
    const fmt = args[0];
    let rest = args.slice(1);
    let out = '';
    let ok = true;
    for (let guard = 0; guard < 10000; guard++) {
      const r = printfFormat(c, fmt, rest);
      out += r.text;
      if (!r.ok) ok = false;
      if (r.used === 0 || r.used >= rest.length) break;
      rest = rest.slice(r.used);
    }
    if (out) c.out(out);
    return ok ? 0 : 1;
  },
};

// ---------------------------------------------------------------- grep

const CLASSES: Record<string, string> = {
  alpha: 'a-zA-Z',
  digit: '0-9',
  alnum: 'a-zA-Z0-9',
  upper: 'A-Z',
  lower: 'a-z',
  space: '\\s',
  blank: ' \\t',
  punct: '!-\\/:-@\\[-`{-~',
  xdigit: '0-9A-Fa-f',
  word: '\\w',
};

/** Translate a POSIX BRE/ERE into a JS RegExp source. */
export function translateRegex(p: string, ere: boolean): string {
  let out = '';
  let prev = '';
  for (let i = 0; i < p.length; i++) {
    const c = p[i];
    if (c === '\\' && i + 1 < p.length) {
      const n = p[++i];
      if (!ere && '(){}|+?'.includes(n)) out += n;
      else if (n === '<' || n === '>') out += '\\b';
      else if ('wWsSbB'.includes(n)) out += '\\' + n;
      else if (/[A-Za-z0-9]/.test(n)) out += n;
      else out += '\\' + n;
      prev = 'x';
      continue;
    }
    if (c === '[') {
      let j = i + 1;
      let body = '';
      if (p[j] === '^') {
        body += '^';
        j++;
      }
      if (p[j] === ']') {
        body += '\\]';
        j++;
      }
      let closed = false;
      while (j < p.length) {
        if (p[j] === ']') {
          closed = true;
          break;
        }
        if (p[j] === '[' && p[j + 1] === ':') {
          const end = p.indexOf(':]', j + 2);
          if (end > 0) {
            body += CLASSES[p.slice(j + 2, end)] ?? '';
            j = end + 2;
            continue;
          }
        }
        if (p[j] === '\\') body += '\\\\';
        else if (p[j] === '[') body += '\\[';
        else body += p[j];
        j++;
      }
      if (!closed) throw new Error('Unmatched [, [^, [:, [., or [=');
      out += `[${body}]`;
      i = j;
      prev = 'x';
      continue;
    }
    if (!ere && '(){}|+?'.includes(c)) {
      out += '\\' + c;
      prev = 'x';
      continue;
    }
    if (c === '*' && (prev === '' || prev === '(' || prev === '|' || (prev === '^' && out.endsWith('^')))) {
      out += '\\*';
      prev = 'x';
      continue;
    }
    if (ere && (c === '{') && !/^\{\d*(,\d*)?\}/.test(p.slice(i))) {
      out += '\\{';
      continue;
    }
    if (c === '/') out += '\\/';
    else out += c;
    prev = c;
  }
  return out;
}

interface GrepOpts {
  re: RegExp;
  invert: boolean;
  count: boolean;
  list: boolean;
  listNot: boolean;
  lineNum: boolean;
  only: boolean;
  quiet: boolean;
  after: number;
  before: number;
  max: number;
}

function grepText(text: string, name: string | null, g: GrepOpts, out: string[]): number {
  const lines = splitLines(text);
  let matches = 0;
  const pre = (n: number, sep: string) => (name !== null ? name + sep : '') + (g.lineNum ? n + sep : '');
  let lastPrinted = -1;
  let afterLeft = 0;
  let anyPrinted = false;
  for (let i = 0; i < lines.length; i++) {
    if (matches >= g.max) break;
    const line = lines[i];
    g.re.lastIndex = 0;
    const hit = g.re.test(line) !== g.invert;
    if (hit) {
      matches++;
      if (g.count || g.list || g.listNot || g.quiet) continue;
      if (g.before || g.after) {
        const from = Math.max(lastPrinted + 1, i - g.before);
        if (anyPrinted && from > lastPrinted + 1) out.push('--');
        for (let k = from; k < i; k++) out.push(pre(k + 1, '-') + lines[k]);
      }
      if (g.only && !g.invert) {
        const re = new RegExp(g.re.source, g.re.flags.includes('g') ? g.re.flags : g.re.flags + 'g');
        let m: RegExpExecArray | null;
        while ((m = re.exec(line))) {
          if (m[0] === '') {
            re.lastIndex++;
            continue;
          }
          out.push(pre(i + 1, ':') + m[0]);
        }
      } else out.push(pre(i + 1, ':') + line);
      lastPrinted = i;
      anyPrinted = true;
      afterLeft = g.after;
    } else if (afterLeft > 0 && !(g.count || g.list || g.listNot || g.quiet)) {
      out.push(pre(i + 1, '-') + line);
      lastPrinted = i;
      afterLeft--;
    }
  }
  if (g.count) out.push((name !== null ? name + ':' : '') + matches);
  if (g.list && matches) out.push(name ?? '(standard input)');
  if (g.listNot && !matches) out.push(name ?? '(standard input)');
  return matches;
}

const grep: CmdDef = {
  fn: (c) => {
    const p = getopt(c, {
      flags: 'invclLrREFGwxoHhqsPa',
      args: 'eABCm',
      long: {
        'ignore-case': 'i',
        'line-number': 'n',
        'invert-match': 'v',
        count: 'c',
        'files-with-matches': 'l',
        'files-without-match': 'L',
        recursive: 'r',
        'dereference-recursive': 'R',
        'extended-regexp': 'E',
        'fixed-strings': 'F',
        'basic-regexp': 'G',
        'word-regexp': 'w',
        'line-regexp': 'x',
        'only-matching': 'o',
        'with-filename': 'H',
        'no-filename': 'h',
        quiet: 'q',
        silent: 'q',
        'no-messages': 's',
        'perl-regexp': 'P',
        text: 'a',
        'regexp=': 'e',
        'after-context=': 'A',
        'before-context=': 'B',
        'context=': 'C',
        'max-count=': 'm',
        'color=': 'K',
        'colour=': 'K',
        color: 'K',
      },
    });
    if (!p) return 2;
    const o = p.o;
    let patterns = p.multi.e ?? [];
    let rest = p.rest;
    if (!patterns.length) {
      if (!rest.length) {
        c.err("Usage: grep [OPTION]... PATTERNS [FILE]...\nTry 'grep --help' for more information.\n");
        return 2;
      }
      patterns = [rest[0]];
      rest = rest.slice(1);
    }
    const ere = !!(o.E || o.P);
    let src: string;
    try {
      const parts = patterns
        .flatMap((pt) => pt.split('\n'))
        .map((pt) => (o.F ? pt.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&') : translateRegex(pt, ere)));
      src = parts.length === 1 ? parts[0] : parts.map((x) => `(?:${x})`).join('|');
      if (o.w) src = `(?<![\\w])(?:${src})(?![\\w])`;
      if (o.x) src = `^(?:${src})$`;
      new RegExp(src);
    } catch (e) {
      c.err(`grep: ${e instanceof Error && e.message.startsWith('Unmatched') ? e.message : 'Invalid regular expression'}\n`);
      return 2;
    }
    const ctxN = o.C !== undefined ? parseInt(String(o.C), 10) || 0 : 0;
    const g: GrepOpts = {
      re: new RegExp(src, o.i ? 'i' : ''),
      invert: !!o.v,
      count: !!o.c,
      list: !!o.l,
      listNot: !!o.L,
      lineNum: !!o.n,
      only: !!o.o,
      quiet: !!o.q,
      after: o.A !== undefined ? parseInt(String(o.A), 10) || 0 : ctxN,
      before: o.B !== undefined ? parseInt(String(o.B), 10) || 0 : ctxN,
      max: o.m !== undefined ? parseInt(String(o.m), 10) : Infinity,
    };
    const recursive = !!(o.r || o.R);
    let files = rest;
    let implicitDot = false;
    if (!files.length) {
      if (recursive) {
        files = ['.'];
        implicitDot = true;
      } else files = ['-'];
    }
    const showName = o.H ? true : o.h ? false : files.length > 1 || recursive;
    const out: string[] = [];
    let matched = false;
    let error = false;
    const vfs = c.sh.vfs;
    const doFile = (name: string, text: string) => {
      const n = grepText(text, showName ? name : null, g, out);
      if (n > 0) matched = true;
    };
    const walk = (node: VNode, disp: string) => {
      if (g.quiet && matched) return;
      if (node.kind === 'dir') {
        if (!vfs.can(node, c.user, 'r') || !vfs.can(node, c.user, 'x')) {
          if (!o.s) c.err(`grep: ${disp}: Permission denied\n`);
          error = true;
          return;
        }
        const kids = [...node.children.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
        for (const [name, ch] of kids) {
          const childDisp = implicitDot && disp === '.' ? name : disp === '/' ? '/' + name : disp.replace(/\/+$/, '') + '/' + name;
          if (ch.kind === 'link' && !o.R) continue;
          let target: VNode = ch;
          if (ch.kind === 'link') {
            const t = vfs.tryGet(vfs.pathOf(ch), true);
            if (!t) continue;
            target = t;
          }
          walk(target, childDisp);
        }
        return;
      }
      if (node.kind !== 'file' || node.dev) return;
      if (!vfs.can(node, c.user, 'r')) {
        if (!o.s) c.err(`grep: ${disp}: Permission denied\n`);
        error = true;
        return;
      }
      doFile(disp, node.content);
    };
    for (const f of files) {
      if (g.quiet && matched) break;
      if (f === '-') {
        doFile('(standard input)', c.stdin);
        continue;
      }
      let node: VNode;
      try {
        node = vfs.lookup(abs(c, f), c.user, true);
      } catch (e) {
        if (!o.s) c.err(`grep: ${f}: ${errMsg(e)}\n`);
        error = true;
        continue;
      }
      if (node.kind === 'dir' && !recursive) {
        if (!o.s) c.err(`grep: ${f}: Is a directory\n`);
        error = true;
        continue;
      }
      walk(node, f);
    }
    if (!g.quiet && out.length) c.out(out.join('\n') + '\n');
    if (error && !(g.quiet && matched)) return 2;
    return matched ? 0 : 1;
  },
};

// ---------------------------------------------------------------- head / tail

function parseCount(c: CmdCtx, v: string, what: string): number | null {
  const n = Number(v.replace(/^[+-]/, ''));
  if (!/^[+-]?\d+$/.test(v) || isNaN(n)) {
    c.err(`${c.name}: invalid number of ${what}: ${cq(v)}\n`);
    return null;
  }
  return n;
}

const head: CmdDef = {
  fn: (c) => {
    const p = getopt(c, { flags: 'qv', args: 'nc', numeric: true, long: { 'lines=': 'n', 'bytes=': 'c', quiet: 'q', silent: 'q', verbose: 'v' } });
    if (!p) return 1;
    let n = 10;
    let allBut = false;
    let bytes: number | null = null;
    if (p.o['#'] !== undefined) n = parseInt(String(p.o['#']), 10);
    if (p.o.n !== undefined) {
      const v = String(p.o.n);
      const r = parseCount(c, v, 'lines');
      if (r === null) return 1;
      n = r;
      allBut = v.startsWith('-');
    }
    if (p.o.c !== undefined) {
      const r = parseCount(c, String(p.o.c), 'bytes');
      if (r === null) return 1;
      bytes = r;
    }
    const files = p.rest.length ? p.rest : ['-'];
    let code = 0;
    const chunks: string[] = [];
    const headers = p.o.v || (files.length > 1 && !p.o.q);
    files.forEach((f) => {
      const text = readText(c, f, 'head');
      if (text === null) {
        if (f !== '-') {
          code = 1;
        }
        return;
      }
      let res: string;
      if (bytes !== null) res = text.slice(0, bytes);
      else {
        const lines = text.split('\n');
        const endsNl = text.endsWith('\n');
        if (endsNl) lines.pop();
        const sel = allBut ? lines.slice(0, Math.max(0, lines.length - n)) : lines.slice(0, n);
        res = sel.join('\n') + (sel.length && (endsNl || sel.length < lines.length) ? '\n' : '');
      }
      const hdr = headers ? `${chunks.length ? '\n' : ''}==> ${f === '-' ? 'standard input' : f} <==\n` : '';
      chunks.push(hdr + res);
    });
    if (chunks.join('')) c.out(chunks.join(''));
    return code;
  },
};

const tail: CmdDef = {
  fn: (c) => {
    const args = c.args.slice();
    // obsolete `tail +N file`
    if (args[0] && /^\+\d+$/.test(args[0])) args.splice(0, 1, '-n', args[0]);
    const p = getopt(
      c,
      { flags: 'fFqvr', args: 'ncs', numeric: true, long: { 'lines=': 'n', 'bytes=': 'c', follow: 'f', quiet: 'q', silent: 'q', verbose: 'v', retry: 'R', 'sleep-interval=': 's' } },
      args,
    );
    if (!p) return 1;
    let n = 10;
    let fromStart = false;
    let bytes: number | null = null;
    if (p.o['#'] !== undefined) n = parseInt(String(p.o['#']), 10);
    if (p.o.n !== undefined) {
      const v = String(p.o.n);
      const r = parseCount(c, v, 'lines');
      if (r === null) return 1;
      n = r;
      fromStart = v.startsWith('+');
    }
    if (p.o.c !== undefined) {
      const r = parseCount(c, String(p.o.c), 'bytes');
      if (r === null) return 1;
      bytes = r;
    }
    const follow = !!(p.o.f || p.o.F);
    const files = p.rest.length ? p.rest : ['-'];
    let code = 0;
    const chunks: string[] = [];
    const headers = p.o.v || (files.length > 1 && !p.o.q);
    let followLines: string[] | null = null;
    for (const f of files) {
      const text = readText(c, f, 'tail');
      if (text === null) {
        code = 1;
        continue;
      }
      let res: string;
      if (bytes !== null) res = bytes === 0 ? '' : text.slice(-bytes);
      else {
        const lines = text.split('\n');
        const endsNl = text.endsWith('\n');
        if (endsNl) lines.pop();
        const sel = fromStart ? lines.slice(Math.max(0, n - 1)) : n === 0 ? [] : lines.slice(-n);
        res = sel.join('\n') + (sel.length && endsNl ? '\n' : '');
      }
      const hdr = headers ? `${chunks.length ? '\n' : ''}==> ${f === '-' ? 'standard input' : f} <==\n` : '';
      chunks.push(hdr + res);
      if (follow && f !== '-' && followLines === null) {
        const node = c.sh.vfs.tryGet(abs(c, f), true);
        followLines = node && node.kind === 'file' ? (node.follow ?? []).slice() : [];
      }
    }
    if (chunks.join('')) c.out(chunks.join(''));
    if (follow && followLines !== null && code === 0) c.sh.setFollow(followLines);
    return code;
  },
};

// ---------------------------------------------------------------- wc

const wc: CmdDef = {
  fn: (c) => {
    const p = getopt(c, { flags: 'lwcmL', long: { lines: 'l', words: 'w', bytes: 'c', chars: 'm', 'max-line-length': 'L' } });
    if (!p) return 1;
    let cols = (['l', 'w', 'm', 'c', 'L'] as const).filter((k) => p.o[k]);
    if (!cols.length) cols = ['l', 'w', 'c'];
    const files = p.rest.length ? p.rest : ['-'];
    const rows: Array<{ v: number[]; name: string }> = [];
    const total = cols.map(() => 0);
    let code = 0;
    const vfs = c.sh.vfs;
    for (const f of files) {
      let text: string;
      if (f === '-') text = c.stdin;
      else {
        try {
          const node = vfs.lookup(abs(c, f), c.user, true);
          if (node.kind === 'dir') {
            c.err(`wc: ${f}: Is a directory\n`);
            rows.push({ v: cols.map(() => 0), name: f });
            code = 1;
            continue;
          }
          text = vfs.readFile(abs(c, f), c.user);
        } catch (e) {
          c.err(`wc: ${f}: ${errMsg(e)}\n`);
          code = 1;
          continue;
        }
      }
      const v = cols.map((k) => {
        switch (k) {
          case 'l': return (text.match(/\n/g) ?? []).length;
          case 'w': return text.split(/\s+/).filter(Boolean).length;
          case 'c': return byteLen(text);
          case 'm': return [...text].length;
          default: return Math.max(0, ...text.split('\n').map((l) => l.length));
        }
      });
      v.forEach((x, i) => (total[i] = cols[i] === 'L' ? Math.max(total[i], x) : total[i] + x));
      rows.push({ v, name: f === '-' ? '' : f });
    }
    if (files.length > 1) rows.push({ v: total, name: 'total' });
    const onlyStdin = files.length === 1 && files[0] === '-';
    let width = Math.max(1, ...rows.flatMap((r) => r.v.map((x) => String(x).length)));
    if (onlyStdin && cols.length > 1) width = 7;
    if (rows.length === 1 && cols.length === 1) width = 1;
    const lines = rows.map((r) => {
      const nums = r.v.map((x) => padL(x, width)).join(' ');
      return r.name ? `${nums} ${r.name}` : nums;
    });
    if (lines.length) c.out(lines.join('\n') + '\n');
    return code;
  },
};

// ---------------------------------------------------------------- sort / uniq / cut / tr

function gatherInput(c: CmdCtx, files: string[]): { text: string; ok: boolean } {
  if (!files.length) return { text: c.stdin, ok: true };
  let text = '';
  let ok = true;
  for (const f of files) {
    const t = readText(c, f);
    if (t === null) {
      ok = false;
      continue;
    }
    text += t.endsWith('\n') || t === '' ? t : t + '\n';
  }
  return { text, ok };
}

function humanNum(s: string): number {
  const m = /^\s*([-+]?\d*\.?\d+)([KMGTPE]?)/i.exec(s);
  if (!m) return 0;
  const idx = 'KMGTPE'.indexOf(m[2].toUpperCase());
  return parseFloat(m[1]) * Math.pow(1024, idx + 1);
}

const sort: CmdDef = {
  fn: (c) => {
    const p = getopt(c, {
      flags: 'rnufbhVsMc',
      args: 'ktTo',
      long: {
        reverse: 'r',
        'numeric-sort': 'n',
        unique: 'u',
        'ignore-case': 'f',
        'human-numeric-sort': 'h',
        'version-sort': 'V',
        'key=': 'k',
        'field-separator=': 't',
        'output=': 'o',
        stable: 's',
      },
    });
    if (!p) return 2;
    const o = p.o;
    const { text, ok } = gatherInput(c, p.rest);
    const lines = splitLines(text);
    const sep = typeof o.t === 'string' ? o.t : null;
    let keyFrom = 0;
    let keyTo = 0;
    if (typeof o.k === 'string') {
      const m = /^(\d+)(?:\.\d+)?[a-zA-Z]*(?:,(\d+)(?:\.\d+)?[a-zA-Z]*)?$/.exec(o.k);
      if (!m) {
        c.err(`sort: invalid field specification ${cq(o.k)}\n`);
        return 2;
      }
      keyFrom = parseInt(m[1], 10);
      keyTo = m[2] ? parseInt(m[2], 10) : 0;
      if (/n/.test(o.k)) o.n = true;
      if (/r/.test(o.k)) o.r = true;
    }
    const key = (l: string): string => {
      if (!keyFrom) return l;
      const fields = sep !== null ? l.split(sep) : l.trim().split(/\s+/);
      const sl = fields.slice(keyFrom - 1, keyTo ? keyTo : undefined);
      return sl.join(sep ?? ' ');
    };
    const cmpStr = (a: string, b: string): number => {
      let x = a;
      let y = b;
      if (o.f) {
        x = x.toUpperCase();
        y = y.toUpperCase();
      }
      const r = x.localeCompare(y, 'en');
      return r !== 0 ? r : x < y ? -1 : x > y ? 1 : 0;
    };
    const cmpKey = (a: string, b: string): number => {
      const ka = key(a);
      const kb = key(b);
      if (o.n) {
        const na = parseFloat(ka) || 0;
        const nb = parseFloat(kb) || 0;
        if (na !== nb) return na - nb;
        return 0;
      }
      if (o.h) {
        const d = humanNum(ka) - humanNum(kb);
        if (d !== 0) return d;
        return 0;
      }
      if (o.V) return ka.localeCompare(kb, 'en', { numeric: true });
      return cmpStr(ka, kb);
    };
    const sorted = lines.slice().sort((a, b) => {
      let r = cmpKey(a, b);
      if (r === 0 && !o.u && !o.s) r = cmpStr(a, b);
      return o.r ? -r : r;
    });
    let res = sorted;
    if (o.u) res = sorted.filter((l, i) => i === 0 || cmpKey(sorted[i - 1], l) !== 0);
    const outText = res.length ? res.join('\n') + '\n' : '';
    if (typeof o.o === 'string') {
      try {
        c.sh.vfs.writeFile(abs(c, o.o), c.user, outText);
      } catch (e) {
        c.err(`sort: open failed: ${o.o}: ${errMsg(e)}\n`);
        return 2;
      }
    } else if (outText) c.out(outText);
    return ok ? 0 : 2;
  },
};

const uniq: CmdDef = {
  fn: (c) => {
    const p = getopt(c, { flags: 'cdui', long: { count: 'c', repeated: 'd', unique: 'u', 'ignore-case': 'i' } });
    if (!p) return 1;
    const { text, ok } = gatherInput(c, p.rest.slice(0, 1));
    if (!ok) return 1;
    const lines = splitLines(text);
    const groups: Array<{ l: string; n: number }> = [];
    for (const l of lines) {
      const last = groups[groups.length - 1];
      if (last && (p.o.i ? last.l.toLowerCase() === l.toLowerCase() : last.l === l)) last.n++;
      else groups.push({ l, n: 1 });
    }
    const out = groups
      .filter((g) => (p.o.d ? g.n > 1 : p.o.u ? g.n === 1 : true))
      .map((g) => (p.o.c ? `${padL(g.n, 7)} ${g.l}` : g.l));
    if (out.length) c.out(out.join('\n') + '\n');
    return 0;
  },
};

function parseList(s: string): Array<[number, number]> | null {
  const out: Array<[number, number]> = [];
  for (const part of s.split(',')) {
    const m = /^(\d*)(-?)(\d*)$/.exec(part);
    if (!m || (m[1] === '' && m[3] === '')) return null;
    const a = m[1] ? parseInt(m[1], 10) : 1;
    const b = m[2] ? (m[3] ? parseInt(m[3], 10) : Infinity) : a;
    if (a < 1) return null;
    out.push([a, b]);
  }
  return out;
}

const cut: CmdDef = {
  fn: (c) => {
    const p = getopt(c, {
      flags: 's',
      args: 'dfcb',
      long: { 'delimiter=': 'd', 'fields=': 'f', 'characters=': 'c', 'bytes=': 'b', 'only-delimited': 's', 'output-delimiter=': 'O' },
    });
    if (!p) return 1;
    const listStr = (p.o.f ?? p.o.c ?? p.o.b) as string | undefined;
    if (listStr === undefined) {
      c.err("cut: you must specify a list of bytes, characters, or fields\nTry 'cut --help' for more information.\n");
      return 1;
    }
    const list = parseList(listStr);
    if (!list) {
      c.err(`cut: invalid field value ${cq(listStr)}\nTry 'cut --help' for more information.\n`);
      return 1;
    }
    const delim = typeof p.o.d === 'string' ? p.o.d : '\t';
    if (delim.length !== 1) {
      c.err("cut: the delimiter must be a single character\nTry 'cut --help' for more information.\n");
      return 1;
    }
    const outDelim = typeof p.o.O === 'string' ? p.o.O : delim;
    const inList = (i: number) => list.some(([a, b]) => i >= a && i <= b);
    const { text, ok } = gatherInput(c, p.rest);
    const out: string[] = [];
    for (const l of splitLines(text)) {
      if (p.o.f !== undefined) {
        if (!l.includes(delim)) {
          if (!p.o.s) out.push(l);
          continue;
        }
        out.push(l.split(delim).filter((_, i) => inList(i + 1)).join(outDelim));
      } else out.push([...l].filter((_, i) => inList(i + 1)).join(''));
    }
    if (out.length) c.out(out.join('\n') + '\n');
    return ok ? 0 : 1;
  },
};

function expandSet(s: string): string[] {
  const chars: string[] = [];
  const unesc = (str: string) => unescapeC(str)[0];
  let i = 0;
  const cls: Record<string, string> = {
    upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
    lower: 'abcdefghijklmnopqrstuvwxyz',
    digit: '0123456789',
    space: ' \t\n\r\v\f',
    blank: ' \t',
    punct: '!"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~',
  };
  cls.alpha = cls.upper + cls.lower;
  cls.alnum = cls.alpha + cls.digit;
  while (i < s.length) {
    const m = /^\[:(\w+):\]/.exec(s.slice(i));
    if (m && cls[m[1]]) {
      chars.push(...cls[m[1]]);
      i += m[0].length;
      continue;
    }
    let ch = s[i];
    if (ch === '\\' && i + 1 < s.length) {
      ch = unesc(s.slice(i, i + 2));
      i += 2;
    } else i++;
    if (s[i] === '-' && i + 1 < s.length) {
      let end = s[i + 1];
      let adv = 2;
      if (end === '\\' && i + 2 < s.length) {
        end = unesc(s.slice(i + 1, i + 3));
        adv = 3;
      }
      for (let k = ch.charCodeAt(0); k <= end.charCodeAt(0); k++) chars.push(String.fromCharCode(k));
      i += adv;
      continue;
    }
    chars.push(ch);
  }
  return chars;
}

const tr: CmdDef = {
  fn: (c) => {
    const p = getopt(c, { flags: 'dscC', long: { delete: 'd', 'squeeze-repeats': 's', complement: 'c' } });
    if (!p) return 1;
    const sets = p.rest;
    if (!sets.length) {
      c.err("tr: missing operand\nTry 'tr --help' for more information.\n");
      return 1;
    }
    if (!p.o.d && !p.o.s && sets.length < 2) {
      c.err(`tr: missing operand after ${q(sets[0])}\nTry 'tr --help' for more information.\n`);
      return 1;
    }
    const s1 = new Set(expandSet(sets[0]));
    const s1arr = expandSet(sets[0]);
    const s2arr = sets[1] !== undefined ? expandSet(sets[1]) : [];
    const comp = !!(p.o.c || p.o.C);
    const inS1 = (ch: string) => (comp ? !s1.has(ch) : s1.has(ch));
    let out = '';
    const squeezeSet = new Set(p.o.d ? s2arr : sets.length > 1 ? s2arr : s1arr);
    let prev = '';
    for (const ch of c.stdin) {
      let r: string | null = ch;
      if (p.o.d) {
        if (inS1(ch)) r = null;
      } else if (sets.length > 1 && inS1(ch)) {
        if (comp) r = s2arr[s2arr.length - 1] ?? ch;
        else {
          const idx = s1arr.lastIndexOf(ch);
          r = s2arr[Math.min(idx, s2arr.length - 1)] ?? ch;
        }
      }
      if (r === null) continue;
      if (p.o.s && r === prev && squeezeSet.has(r)) continue;
      out += r;
      prev = r;
    }
    if (out) c.out(out);
    return 0;
  },
};

// ---------------------------------------------------------------- tee / xargs / seq / basename / dirname

const tee: CmdDef = {
  fn: (c) => {
    const p = getopt(c, { flags: 'ai', long: { append: 'a' } });
    if (!p) return 1;
    let code = 0;
    for (const f of p.rest) {
      try {
        c.sh.vfs.writeFile(abs(c, f), c.user, c.stdin, !!p.o.a);
      } catch (e) {
        c.err(`tee: ${f}: ${errMsg(e)}\n`);
        code = 1;
      }
    }
    if (c.stdin) c.out(c.stdin);
    return code;
  },
};

function splitXargs(s: string): string[] {
  const out: string[] = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) out.push(m[1] ?? m[2] ?? m[3]);
  return out;
}

const xargs: CmdDef = {
  fn: (c) => {
    const p = getopt(c, { flags: 'r0t', args: 'nIdL', long: { 'max-args=': 'n', 'no-run-if-empty': 'r', null: '0', verbose: 't' }, stopAtOperand: true });
    if (!p) return 1;
    const cmd = p.rest.length ? p.rest : ['echo'];
    let items: string[];
    if (p.o['0']) items = c.stdin.split('\0').filter((x) => x !== '');
    else if (typeof p.o.d === 'string') items = c.stdin.split(unescapeC(p.o.d)[0]).filter((x) => x !== '');
    else if (p.o.I !== undefined || p.o.L !== undefined) items = splitLines(c.stdin).filter((l) => l.trim() !== '');
    else items = splitXargs(c.stdin);
    if (!items.length && p.o.r) return 0;
    const runs: string[][] = [];
    if (typeof p.o.I === 'string') {
      const rep = p.o.I;
      for (const it of items) runs.push(cmd.map((a) => a.split(rep).join(it.trim())));
    } else {
      const n = typeof p.o.n === 'string' ? Math.max(1, parseInt(p.o.n, 10) || 1) : typeof p.o.L === 'string' ? Math.max(1, parseInt(p.o.L, 10) || 1) : Infinity;
      if (!items.length) runs.push(cmd.slice());
      for (let i = 0; i < items.length; i += n === Infinity ? items.length : n) runs.push([...cmd, ...items.slice(i, i + (n === Infinity ? items.length : n))]);
    }
    let code = 0;
    for (const argv of runs) {
      if (p.o.t) c.err(argv.join(' ') + '\n');
      const r = c.sh.runNested(argv, c);
      if (r === 127) return 127;
      if (r !== 0) code = 123;
    }
    return code;
  },
};

const seq: CmdDef = {
  fn: (c) => {
    const args: string[] = [];
    let sepStr = '\n';
    let equal = false;
    for (let i = 0; i < c.args.length; i++) {
      const a = c.args[i];
      if (a === '-s') sepStr = unescapeC(c.args[++i] ?? '')[0];
      else if (a.startsWith('-s') && a.length > 2) sepStr = unescapeC(a.slice(2))[0];
      else if (a === '-w' || a === '--equal-width') equal = true;
      else args.push(a);
    }
    if (!args.length || args.length > 3) {
      c.err(args.length ? `seq: extra operand ${q(args[3])}\nTry 'seq --help' for more information.\n` : "seq: missing operand\nTry 'seq --help' for more information.\n");
      return 1;
    }
    for (const a of args) {
      if (isNaN(Number(a)) || a.trim() === '') {
        c.err(`seq: invalid floating point argument: ${cq(a)}\nTry 'seq --help' for more information.\n`);
        return 1;
      }
    }
    const nums = args.map(Number);
    const [first, inc, last] = nums.length === 1 ? [1, 1, nums[0]] : nums.length === 2 ? [nums[0], 1, nums[1]] : [nums[0], nums[1], nums[2]];
    if (inc === 0) {
      c.err(`seq: invalid Zero increment value: ${q(args[1])}\nTry 'seq --help' for more information.\n`);
      return 1;
    }
    const dec = Math.max(0, ...args.map((a) => (a.includes('.') ? a.split('.')[1].length : 0)));
    const vals: string[] = [];
    for (let v = first, k = 0; inc > 0 ? v <= last + 1e-9 : v >= last - 1e-9; k++, v = first + k * inc) {
      vals.push(v.toFixed(dec));
      if (vals.length > 100000) break;
    }
    const w = Math.max(0, ...vals.map((v) => v.length));
    const out = equal ? vals.map((v) => (v.startsWith('-') ? '-' + v.slice(1).padStart(w - 1, '0') : v.padStart(w, '0'))) : vals;
    if (out.length) c.out(out.join(sepStr) + '\n');
    return 0;
  },
};

const basenameCmd: CmdDef = {
  fn: (c) => {
    const p = getopt(c, { flags: 'az', args: 's', long: { multiple: 'a', 'suffix=': 's' } });
    if (!p) return 1;
    if (!p.rest.length) {
      c.err("basename: missing operand\nTry 'basename --help' for more information.\n");
      return 1;
    }
    let names = p.rest;
    let suffix = typeof p.o.s === 'string' ? p.o.s : '';
    if (!p.o.a && !p.o.s) {
      if (names.length > 2) {
        c.err(`basename: extra operand ${q(names[2])}\nTry 'basename --help' for more information.\n`);
        return 1;
      }
      suffix = names[1] ?? '';
      names = [names[0]];
    }
    const out = names.map((n) => {
      let b = basename(n);
      if (suffix && b.endsWith(suffix) && b !== suffix) b = b.slice(0, -suffix.length);
      return b;
    });
    c.out(out.join('\n') + '\n');
    return 0;
  },
};

const dirnameCmd: CmdDef = {
  fn: (c) => {
    if (!c.args.length) {
      c.err("dirname: missing operand\nTry 'dirname --help' for more information.\n");
      return 1;
    }
    c.out(c.args.map((a) => dirname(a)).join('\n') + '\n');
    return 0;
  },
};

// ---------------------------------------------------------------- find

type Pred = (n: VNode, path: string, depth: number) => boolean;

const find: CmdDef = {
  fn: (c) => {
    const args = c.args;
    let i = 0;
    const paths: string[] = [];
    while (i < args.length && !args[i].startsWith('-') && args[i] !== '!' && args[i] !== '(') paths.push(args[i++]);
    if (!paths.length) paths.push('.');
    let maxdepth = Infinity;
    let mindepth = 0;
    let hasAction = false;
    const vfs = c.sh.vfs;
    const orGroups: Pred[][] = [[]];
    let negate = false;
    const add = (pr: Pred) => {
      const neg = negate;
      negate = false;
      orGroups[orGroups.length - 1].push(neg ? (n, p, d) => !pr(n, p, d) : pr);
    };
    const need = (opt: string): string | null => {
      const v = args[i + 1];
      if (v === undefined) {
        c.err(`find: missing argument to \`${opt}'\n`);
        return null;
      }
      i++;
      return v;
    };
    const nameOf = (p: string) => (p === '/' ? '/' : basename(p));
    for (; i < args.length; i++) {
      const a = args[i];
      switch (a) {
        case '!':
        case '-not':
          negate = !negate;
          break;
        case '-a':
        case '-and':
        case '(':
        case ')':
          break;
        case '-o':
        case '-or':
          orGroups.push([]);
          break;
        case '-name':
        case '-iname': {
          const v = need(a);
          if (v === null) return 1;
          const re = fnmatchRe(v, a === '-iname' ? 'i' : '');
          add((_n, p) => re.test(nameOf(p)));
          break;
        }
        case '-path':
        case '-wholename':
        case '-ipath': {
          const v = need(a);
          if (v === null) return 1;
          const re = fnmatchRe(v, a === '-ipath' ? 'i' : '');
          add((_n, p) => re.test(p));
          break;
        }
        case '-type': {
          const v = need(a);
          if (v === null) return 1;
          if (!/^[fdlc]$/.test(v)) {
            c.err(`find: Unknown argument to -type: ${v}\n`);
            return 1;
          }
          add((n) => (v === 'f' ? n.kind === 'file' && !n.dev : v === 'd' ? n.kind === 'dir' : v === 'l' ? n.kind === 'link' : n.kind === 'file' && !!n.dev));
          break;
        }
        case '-maxdepth':
        case '-mindepth': {
          const v = need(a);
          if (v === null) return 1;
          const nval = parseInt(v, 10);
          if (!/^\d+$/.test(v)) {
            c.err(`find: Expected a positive decimal integer argument to ${a}, but got ${cq(v)}\n`);
            return 1;
          }
          if (a === '-maxdepth') maxdepth = nval;
          else mindepth = nval;
          break;
        }
        case '-size': {
          const v = need(a);
          if (v === null) return 1;
          const m = /^([+-]?)(\d+)([ckMGb]?)$/.exec(v);
          if (!m) {
            c.err(`find: invalid -size type in ${cq(v)}\n`);
            return 1;
          }
          const unit = m[3] === 'c' ? 1 : m[3] === 'k' ? 1024 : m[3] === 'M' ? 1048576 : m[3] === 'G' ? 1073741824 : 512;
          const want = parseInt(m[2], 10);
          add((n) => {
            const sz = Math.ceil(vfs.nodeSize(n) / unit);
            return m[1] === '+' ? sz > want : m[1] === '-' ? sz < want : sz === want;
          });
          break;
        }
        case '-empty':
          add((n) => (n.kind === 'dir' ? n.children.size === 0 : n.kind === 'file' && vfs.nodeSize(n) === 0));
          break;
        case '-user':
        case '-group': {
          const v = need(a);
          if (v === null) return 1;
          add((n) => (a === '-user' ? n.owner === v : n.group === v));
          break;
        }
        case '-perm': {
          const v = need(a);
          if (v === null) return 1;
          const m = /^([-/]?)([0-7]{1,4})$/.exec(v);
          if (!m) {
            c.err(`find: invalid mode ${cq(v)}\n`);
            return 1;
          }
          const want = parseInt(m[2], 8);
          add((n) => (m[1] === '-' ? (n.mode & want) === want : m[1] === '/' ? (n.mode & want) !== 0 : (n.mode & 0o7777) === want));
          break;
        }
        case '-mtime':
        case '-mmin':
        case '-newer': {
          const v = need(a);
          if (v === null) return 1;
          add(() => true);
          break;
        }
        case '-print':
          hasAction = true;
          add((_n, p) => {
            c.out(p + '\n');
            return true;
          });
          break;
        case '-ls':
          hasAction = true;
          add((n, p) => {
            c.out(`${p}\n`);
            return !!n;
          });
          break;
        case '-delete':
          hasAction = true;
          add((n, p) => {
            if (!n.parent) return false;
            if ((n.kind === 'dir' && n.children.size) || !vfs.canRemoveFrom(n.parent, n, c.user)) {
              c.err(`find: cannot delete ${cq(p)}: ${n.kind === 'dir' && n.children.size ? 'Directory not empty' : 'Permission denied'}\n`);
              return false;
            }
            vfs.detach(n);
            return true;
          });
          break;
        case '-exec':
        case '-ok': {
          const cmd: string[] = [];
          i++;
          while (i < args.length && args[i] !== ';' && args[i] !== '+') cmd.push(args[i++]);
          if (i >= args.length || !cmd.length) {
            c.err(`find: missing argument to \`${a}'\n`);
            return 1;
          }
          hasAction = true;
          add((_n, p) => c.sh.runNested(cmd.map((x) => x.split('{}').join(p)), c) === 0);
          break;
        }
        default:
          if (a.startsWith('-')) c.err(`find: unknown predicate \`${a}'\n`);
          else c.err(`find: paths must precede expression: \`${a}'\n`);
          return 1;
      }
    }
    const evalNode = (n: VNode, p: string, d: number): boolean => orGroups.some((g) => g.every((pr) => pr(n, p, d)));
    let code = 0;
    const visit = (n: VNode, p: string, depth: number) => {
      if (depth >= mindepth) {
        const ok = evalNode(n, p, depth);
        if (ok && !hasAction) c.out(p + '\n');
      }
      if (n.kind !== 'dir' || depth >= maxdepth || !n.parent && depth > 0) return;
      if (!vfs.can(n, c.user, 'r') || !vfs.can(n, c.user, 'x')) {
        c.err(`find: ${cq(p)}: Permission denied\n`);
        code = 1;
        return;
      }
      const kids = [...n.children.entries()].sort((a, b) => nameCmp(a[0], b[0]));
      for (const [name, ch] of kids) {
        if (!n.children.has(name)) continue;
        visit(ch, p === '/' ? '/' + name : p.replace(/\/+$/, '') + '/' + name, depth + 1);
      }
    };
    for (const sp of paths) {
      let n: VNode;
      try {
        n = vfs.lookup(abs(c, sp), c.user, true);
      } catch (e) {
        c.err(`find: ${cq(sp)}: ${errMsg(e)}\n`);
        code = 1;
        continue;
      }
      visit(n, sp, 0);
    }
    return code;
  },
};

export const textCommands: Record<string, CmdDef> = {
  echo,
  printf,
  grep,
  egrep: { fn: (c) => grep.fn({ ...c, name: 'grep', args: ['-E', ...c.args] }) },
  fgrep: { fn: (c) => grep.fn({ ...c, name: 'grep', args: ['-F', ...c.args] }) },
  head,
  tail,
  wc,
  sort,
  uniq,
  cut,
  tr,
  tee,
  xargs,
  seq,
  basename: basenameCmd,
  dirname: dirnameCmd,
  find,
};
