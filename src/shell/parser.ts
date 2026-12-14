/** Tokenizer + parser for a practical subset of bash syntax. */

export type Part =
  | { k: 'lit'; v: string; q: boolean }
  | { k: 'var'; name: string; q: boolean; def?: string; len?: boolean }
  | { k: 'tilde' }
  | { k: 'cmd'; src: string; q: boolean };

export interface Word {
  parts: Part[];
  raw: string;
}

export type RedirOp = '>' | '>>' | '<' | '&>' | '&>>' | 'dup';

export interface Redirect {
  fd: number;
  op: RedirOp;
  target?: Word;
  /** For op 'dup' (N>&M): the fd to duplicate. */
  dupFd?: number;
}

export interface Assign {
  name: string;
  value: Word;
}

export interface SimpleCmd {
  assigns: Assign[];
  words: Word[];
  redirects: Redirect[];
}

export interface Pipeline {
  cmds: SimpleCmd[];
}

export type ListOp = ';' | '&&' | '||' | '&';

export interface ListItem {
  pipeline: Pipeline;
  /** Connector after this pipeline. */
  op: ListOp;
}

export class ParseError extends Error {}

type Tok =
  | { t: 'word'; w: Word }
  | { t: 'op'; v: string }
  | { t: 'redir'; fd: number; op: RedirOp; dupFd?: number };

const META = new Set([' ', '\t', '\n', '|', '&', ';', '<', '>', '(', ')']);

function tokenize(src: string): Tok[] {
  const toks: Tok[] = [];
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    if (c === ' ' || c === '\t') {
      i++;
      continue;
    }
    if (c === '\n') {
      toks.push({ t: 'op', v: ';' });
      i++;
      continue;
    }
    if (c === '#') break;
    const two = src.slice(i, i + 2);
    const three = src.slice(i, i + 3);
    // fd-prefixed redirect: 2> 2>> 2>&1 1> 0<
    const fdm = /^(\d+)(>>|>&|>|<)/.exec(src.slice(i));
    if (fdm) {
      const fd = parseInt(fdm[1], 10);
      i += fdm[0].length;
      i = pushRedir(toks, src, i, fd, fdm[2]);
      continue;
    }
    if (three === '&>>') {
      toks.push({ t: 'redir', fd: 1, op: '&>>' });
      i += 3;
      continue;
    }
    if (two === '&>') {
      toks.push({ t: 'redir', fd: 1, op: '&>' });
      i += 2;
      continue;
    }
    if (two === '||' || two === '&&' || two === ';;' || two === '|&') {
      toks.push({ t: 'op', v: two });
      i += 2;
      continue;
    }
    if (two === '<<') throw new ParseError('bash: here-documents are not supported on this console');
    if (c === '>' || c === '<') {
      const op = two === '>>' ? '>>' : two === '>&' ? '>&' : c;
      i += op.length;
      i = pushRedir(toks, src, i, c === '<' ? 0 : 1, op);
      continue;
    }
    if (c === '|' || c === '&' || c === ';' || c === '(' || c === ')') {
      toks.push({ t: 'op', v: c });
      i++;
      continue;
    }
    const r = readWord(src, i);
    toks.push({ t: 'word', w: r.word });
    i = r.end;
  }
  return toks;
}

function pushRedir(toks: Tok[], src: string, i: number, fd: number, op: string): number {
  if (op === '>&') {
    const m = /^(\d+|-)/.exec(src.slice(i));
    if (m) {
      toks.push({ t: 'redir', fd, op: 'dup', dupFd: m[1] === '-' ? -1 : parseInt(m[1], 10) });
      return i + m[0].length;
    }
    toks.push({ t: 'redir', fd: 1, op: '&>' });
    return i;
  }
  toks.push({ t: 'redir', fd, op: op as RedirOp });
  return i;
}

function findClose(src: string, i: number, open: string, close: string): number {
  let depth = 1;
  let quote: string | null = null;
  for (let j = i; j < src.length; j++) {
    const c = src[j];
    if (quote) {
      if (c === quote) quote = null;
      else if (c === '\\' && quote === '"') j++;
      continue;
    }
    if (c === '\\') {
      j++;
      continue;
    }
    if (c === "'" || c === '"') quote = c;
    else if (c === open) depth++;
    else if (c === close) {
      depth--;
      if (depth === 0) return j;
    }
  }
  return -1;
}

/** Parse a $-expansion starting at src[i] === '$'. Returns part (or null for literal $) and new index. */
function readDollar(src: string, i: number, q: boolean): { part: Part | null; end: number } {
  const nx = src[i + 1];
  if (nx === '{') {
    const close = src.indexOf('}', i + 2);
    if (close < 0) throw new ParseError("bash: unexpected EOF while looking for matching `}'");
    const inner = src.slice(i + 2, close);
    let m = /^#([A-Za-z_]\w*)$/.exec(inner);
    if (m) return { part: { k: 'var', name: m[1], q, len: true }, end: close + 1 };
    m = /^([A-Za-z_]\w*|[0-9]+|[?#@*$!])(?::?-(.*))?$/.exec(inner);
    if (!m) throw new ParseError(`bash: \${${inner}}: bad substitution`);
    const part: Part = { k: 'var', name: m[1], q };
    if (m[2] !== undefined) part.def = m[2];
    return { part, end: close + 1 };
  }
  if (nx === '(') {
    if (src[i + 2] === '(') return { part: null, end: i + 1 };
    const close = findClose(src, i + 2, '(', ')');
    if (close < 0) throw new ParseError("bash: unexpected EOF while looking for matching `)'");
    return { part: { k: 'cmd', src: src.slice(i + 2, close), q }, end: close + 1 };
  }
  if (nx !== undefined && /[A-Za-z_]/.test(nx)) {
    const m = /^[A-Za-z_]\w*/.exec(src.slice(i + 1))!;
    return { part: { k: 'var', name: m[0], q }, end: i + 1 + m[0].length };
  }
  if (nx !== undefined && /[0-9?#@*$!-]/.test(nx)) {
    return { part: { k: 'var', name: nx, q }, end: i + 2 };
  }
  return { part: null, end: i + 1 };
}

function readWord(src: string, start: number): { word: Word; end: number } {
  const parts: Part[] = [];
  let lit = '';
  let litQ = false;
  const flush = () => {
    if (lit) parts.push({ k: 'lit', v: lit, q: litQ });
    lit = '';
  };
  const add = (s: string, quoted: boolean) => {
    if (lit && litQ !== quoted) flush();
    litQ = quoted;
    lit += s;
  };
  let i = start;
  // tilde at word start
  if (src[i] === '~' && (i + 1 >= src.length || src[i + 1] === '/' || META.has(src[i + 1]))) {
    parts.push({ k: 'tilde' });
    i++;
  }
  while (i < src.length) {
    const c = src[i];
    if (META.has(c)) break;
    if (c === '\\') {
      if (i + 1 < src.length) {
        if (src[i + 1] !== '\n') add(src[i + 1], true);
        i += 2;
      } else i++;
      continue;
    }
    if (c === "'") {
      const close = src.indexOf("'", i + 1);
      if (close < 0) throw new ParseError("bash: unexpected EOF while looking for matching `''");
      add(src.slice(i + 1, close), true);
      if (close === i + 1) {
        flush();
        parts.push({ k: 'lit', v: '', q: true });
      }
      i = close + 1;
      continue;
    }
    if (c === '"') {
      let j = i + 1;
      let any = false;
      for (;;) {
        if (j >= src.length) throw new ParseError('bash: unexpected EOF while looking for matching `"\'');
        const d = src[j];
        if (d === '"') break;
        if (d === '\\' && j + 1 < src.length && '$`"\\\n'.includes(src[j + 1])) {
          if (src[j + 1] !== '\n') add(src[j + 1], true);
          j += 2;
          any = true;
          continue;
        }
        if (d === '$') {
          const r = readDollar(src, j, true);
          if (r.part) {
            flush();
            parts.push(r.part);
          } else add('$', true);
          j = r.end;
          any = true;
          continue;
        }
        if (d === '`') {
          const close = src.indexOf('`', j + 1);
          if (close < 0) throw new ParseError("bash: unexpected EOF while looking for matching ``'");
          flush();
          parts.push({ k: 'cmd', src: src.slice(j + 1, close), q: true });
          j = close + 1;
          any = true;
          continue;
        }
        add(d, true);
        any = true;
        j++;
      }
      if (!any) {
        flush();
        parts.push({ k: 'lit', v: '', q: true });
      }
      i = j + 1;
      continue;
    }
    if (c === '$') {
      const r = readDollar(src, i, false);
      if (r.part) {
        flush();
        parts.push(r.part);
      } else add('$', false);
      i = r.end;
      continue;
    }
    if (c === '`') {
      const close = src.indexOf('`', i + 1);
      if (close < 0) throw new ParseError("bash: unexpected EOF while looking for matching ``'");
      flush();
      parts.push({ k: 'cmd', src: src.slice(i + 1, close), q: false });
      i = close + 1;
      continue;
    }
    add(c, false);
    i++;
  }
  flush();
  return { word: { parts, raw: src.slice(start, i) }, end: i };
}

function syntaxErr(tok: string): ParseError {
  return new ParseError(`bash: syntax error near unexpected token \`${tok}'`);
}

const ASSIGN_RE = /^([A-Za-z_][A-Za-z0-9_]*)=/;

export function parse(src: string): ListItem[] {
  const toks = tokenize(src);
  const items: ListItem[] = [];
  let i = 0;
  const peek = () => toks[i];

  const parseCmd = (): SimpleCmd => {
    const cmd: SimpleCmd = { assigns: [], words: [], redirects: [] };
    for (;;) {
      const t = peek();
      if (!t) break;
      if (t.t === 'word') {
        const first = t.w.parts[0];
        const m = first && first.k === 'lit' && !first.q ? ASSIGN_RE.exec(first.v) : null;
        if (cmd.words.length === 0 && m) {
          const rest: Part[] = [];
          const remainder = first.k === 'lit' ? first.v.slice(m[0].length) : '';
          if (remainder) rest.push({ k: 'lit', v: remainder, q: false });
          rest.push(...t.w.parts.slice(1));
          cmd.assigns.push({ name: m[1], value: { parts: rest, raw: t.w.raw.slice(m[0].length) } });
        } else cmd.words.push(t.w);
        i++;
        continue;
      }
      if (t.t === 'redir') {
        i++;
        if (t.op === 'dup') {
          cmd.redirects.push({ fd: t.fd, op: 'dup', dupFd: t.dupFd });
          continue;
        }
        const nt = peek();
        if (!nt) throw syntaxErr('newline');
        if (nt.t !== 'word') throw syntaxErr(nt.t === 'op' ? nt.v : nt.op);
        cmd.redirects.push({ fd: t.fd, op: t.op, target: nt.w });
        i++;
        continue;
      }
      break;
    }
    return cmd;
  };

  while (i < toks.length) {
    const t = peek();
    if (t.t === 'op') throw syntaxErr(t.v);
    const pipeline: Pipeline = { cmds: [] };
    for (;;) {
      const c = parseCmd();
      if (c.words.length === 0 && c.assigns.length === 0 && c.redirects.length === 0) {
        const nt = peek();
        if (!nt) throw new ParseError('bash: syntax error: unexpected end of file');
        throw syntaxErr(nt.t === 'op' ? nt.v : 'newline');
      }
      pipeline.cmds.push(c);
      const nt = peek();
      if (nt && nt.t === 'op' && (nt.v === '|' || nt.v === '|&')) {
        if (nt.v === '|&') c.redirects.push({ fd: 2, op: 'dup', dupFd: 1 });
        i++;
        if (!peek()) throw new ParseError('bash: syntax error: unexpected end of file');
        continue;
      }
      break;
    }
    const nt = peek();
    if (!nt) {
      items.push({ pipeline, op: ';' });
      break;
    }
    if (nt.t !== 'op') throw syntaxErr('newline');
    if (nt.v === ';' || nt.v === '&' || nt.v === '&&' || nt.v === '||') {
      i++;
      items.push({ pipeline, op: nt.v });
      if (!peek() && (nt.v === '&&' || nt.v === '||')) throw new ParseError('bash: syntax error: unexpected end of file');
      continue;
    }
    throw syntaxErr(nt.v);
  }
  return items;
}

/** True if the word is a plain unquoted literal equal to s. */
export function wordIs(w: Word, s: string): boolean {
  return w.parts.length === 1 && w.parts[0].k === 'lit' && w.parts[0].v === s;
}
