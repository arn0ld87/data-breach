import type { CmdCtx, CmdDef } from '../ctx';
import { abs, getopt, isErr, lookupOr } from '../ctx';
import type { DirNode, VNode } from '../vfs';
import { UMASK } from '../vfs';
import {
  FsErr,
  basename,
  columnate,
  cq,
  dirname,
  errMsg,
  humanSize,
  isoDate,
  joinPath,
  hhmmss,
  lsDate,
  modeString,
  nameCmp,
  padL,
  padR,
  q,
} from '../util';

function kindOf(n: VNode): 'file' | 'dir' | 'link' | 'chr' {
  if (n.kind === 'file' && n.dev) return 'chr';
  return n.kind;
}

function isExec(n: VNode): boolean {
  return n.kind === 'file' && (n.mode & 0o111) !== 0;
}

function blocksK(c: CmdCtx, n: VNode): number {
  if (n.kind === 'dir') return 4;
  if (n.kind === 'link' || (n.kind === 'file' && n.dev)) return 0;
  const s = c.sh.vfs.nodeSize(n);
  return Math.ceil(s / 4096) * 4;
}

// ---------------------------------------------------------------- pwd / cd

const pwd: CmdDef = {
  builtin: true,
  fn: (c) => {
    const p = getopt(c, { flags: 'LP' });
    if (!p) return 2;
    c.out(c.cwd + '\n');
    return 0;
  },
};

const cd: CmdDef = {
  builtin: true,
  fn: (c) => {
    const sh = c.sh;
    const args = c.args.filter((a) => a !== '-L' && a !== '-P' && a !== '--');
    if (args.length > 1) {
      c.err('bash: cd: too many arguments\n');
      return 1;
    }
    let target = args[0];
    let print = false;
    if (target === undefined || target === '') {
      target = sh.env.HOME ?? sh.home;
    } else if (target === '-') {
      if (!sh.oldpwd) {
        c.err('bash: cd: OLDPWD not set\n');
        return 1;
      }
      target = sh.oldpwd;
      print = true;
    }
    const dest = sh.vfs.norm(target, c.cwd);
    let node: VNode;
    try {
      node = sh.vfs.lookup(dest, c.user, true);
      if (node.kind !== 'dir') throw new FsErr('ENOTDIR');
      if (!sh.vfs.can(node, c.user, 'x')) throw new FsErr('EACCES');
    } catch (e) {
      c.err(`bash: cd: ${args[0] ?? target}: ${errMsg(e)}\n`);
      return 1;
    }
    sh.setCwd(dest);
    if (print) c.out(dest + '\n');
    return 0;
  },
};

// ---------------------------------------------------------------- ls

interface Ent {
  name: string;
  node: VNode;
  path: string;
}

const ls: CmdDef = {
  fn: (c) => {
    const p = getopt(c, {
      flags: 'laAhR1trdFSiUg',
      long: {
        all: 'a',
        'almost-all': 'A',
        'human-readable': 'h',
        recursive: 'R',
        reverse: 'r',
        directory: 'd',
        classify: 'F',
        color: 'G',
        'color=': 'G',
      },
    });
    if (!p) return 2;
    const o = p.o;
    const long = !!o.l || !!o.g;
    const vfs = c.sh.vfs;
    const operands = p.rest.length ? p.rest : ['.'];
    let code = 0;
    const files: Ent[] = [];
    const dirs: Ent[] = [];
    for (const op of operands) {
      let node: VNode;
      try {
        node = vfs.lookup(abs(c, op), c.user, !long || !!op.endsWith('/'));
        if (node.kind === 'link' && !long) node = vfs.lookup(abs(c, op), c.user, true);
      } catch (e) {
        c.err(`ls: cannot access ${q(op)}: ${errMsg(e)}\n`);
        code = 2;
        continue;
      }
      let target = node;
      if (node.kind === 'link') {
        try {
          target = vfs.lookup(abs(c, op), c.user, true);
        } catch {
          /* dangling */
        }
      }
      if (target.kind === 'dir' && !o.d && !(long && node.kind === 'link')) dirs.push({ name: op, node: target, path: abs(c, op) });
      else files.push({ name: op, node, path: abs(c, op) });
    }

    const sortEnts = (ents: Ent[]): Ent[] => {
      const arr = ents.slice();
      if (o.U) return arr;
      if (o.t) arr.sort((a, b) => b.node.mtime - a.node.mtime || nameCmp(a.name, b.name));
      else if (o.S) arr.sort((a, b) => vfs.nodeSize(b.node) - vfs.nodeSize(a.node) || nameCmp(a.name, b.name));
      else arr.sort((a, b) => nameCmp(a.name, b.name));
      if (o.r) arr.reverse();
      return arr;
    };

    const suffix = (n: VNode): string => {
      if (!o.F) return '';
      if (n.kind === 'dir') return '/';
      if (n.kind === 'link') return '@';
      if (isExec(n)) return '*';
      return '';
    };

    const sizeStr = (n: VNode): string => {
      if (n.kind === 'file' && n.dev) return '1, 3';
      const s = vfs.nodeSize(n);
      return o.h ? humanSize(s) : String(s);
    };

    const now = c.sh.now();
    const render = (ents: Ent[], withTotal: boolean): string[] => {
      const lines: string[] = [];
      if (long) {
        if (withTotal) {
          const tot = ents.reduce((a, e) => a + blocksK(c, e.node), 0);
          lines.push(`total ${o.h ? (tot === 0 ? '0' : humanSize(tot * 1024)) : tot}`);
        }
        const rows = ents.map((e) => {
          const n = e.node;
          let nlink = 1;
          if (n.kind === 'dir') {
            nlink = 2;
            for (const ch of n.children.values()) if (ch.kind === 'dir') nlink++;
          }
          let name = e.name + suffix(n);
          if (n.kind === 'link') name = `${e.name} -> ${n.target}`;
          return [modeString(kindOf(n), n.mode), String(nlink), n.owner, n.group, sizeStr(n), lsDate(n.mtime, now), name];
        });
        const w = [0, 0, 0, 0, 0];
        for (const r of rows) for (let i = 1; i < 5; i++) w[i] = Math.max(w[i], r[i].length);
        for (const r of rows) {
          const parts = [r[0], padL(r[1], w[1]), padR(r[2], w[2])];
          if (!o.g) parts.push(padR(r[3], w[3]));
          parts.push(padL(r[4], w[4]), r[5], r[6]);
          lines.push(parts.join(' '));
        }
        return lines;
      }
      const names = ents.map((e) => e.name + suffix(e.node));
      if (o['1'] || !c.stdoutTerm) return names;
      return columnate(names, 80);
    };

    const out: string[] = [];
    const sortedFiles = sortEnts(files);
    if (sortedFiles.length) out.push(...render(sortedFiles, false));
    const showHeaders = operands.length > 1 || !!o.R;
    let first = sortedFiles.length === 0;

    const listDir = (e: Ent) => {
      const d = e.node as DirNode;
      if (!vfs.can(d, c.user, 'r')) {
        c.err(`ls: cannot open directory ${q(e.name)}: Permission denied\n`);
        code = 2;
        return;
      }
      if (!first) out.push('');
      first = false;
      if (showHeaders) out.push(`${e.name}:`);
      const ents: Ent[] = [];
      if (o.a) {
        ents.push({ name: '.', node: d, path: e.path });
        ents.push({ name: '..', node: d.parent ?? d, path: dirname(e.path) });
      }
      for (const [name, child] of d.children) {
        if (name.startsWith('.') && !o.a && !o.A) continue;
        ents.push({ name, node: child, path: joinPath(e.path, name) });
      }
      const sorted = sortEnts(ents);
      out.push(...render(sorted, true));
      if (o.R) {
        for (const s of sorted) {
          if (s.node.kind !== 'dir' || s.name === '.' || s.name === '..') continue;
          const disp = e.name === '/' ? '/' + s.name : e.name.replace(/\/+$/, '') + '/' + s.name;
          listDir({ name: disp, node: s.node, path: s.path });
        }
      }
    };
    for (const d of sortEnts(dirs)) listDir(d);
    if (out.length) c.out(out.join('\n') + '\n');
    return code;
  },
};

// ---------------------------------------------------------------- tree

const tree: CmdDef = {
  fn: (c) => {
    const p = getopt(c, { flags: 'adfF', args: 'L' });
    if (!p) return 2;
    const max = p.o.L !== undefined ? parseInt(String(p.o.L), 10) : Infinity;
    if (p.o.L !== undefined && (!(max > 0) || isNaN(max))) {
      c.err('tree: Invalid level, must be greater than 0.\n');
      return 1;
    }
    const roots = p.rest.length ? p.rest : ['.'];
    let nd = 0;
    let nf = 0;
    const lines: string[] = [];
    const vfs = c.sh.vfs;
    const walk = (d: DirNode, prefix: string, depth: number, path: string) => {
      if (depth > max) return;
      let kids = [...d.children.entries()].filter(([n]) => p.o.a || !n.startsWith('.'));
      if (p.o.d) kids = kids.filter(([, n]) => n.kind === 'dir');
      kids.sort((a, b) => nameCmp(a[0], b[0]));
      kids.forEach(([name, node], i) => {
        const last = i === kids.length - 1;
        let label = p.o.f ? joinPath(path, name) : name;
        if (node.kind === 'link') label += ` -> ${node.target}`;
        if (p.o.F) label += node.kind === 'dir' ? '/' : isExec(node) ? '*' : '';
        let target: VNode = node;
        if (node.kind === 'link') {
          const t = vfs.tryGet(vfs.pathOf(node), true);
          if (t) target = t;
        }
        if (target.kind === 'dir' && node.kind !== 'link') {
          nd++;
          const readable = vfs.can(target, c.user, 'r') && vfs.can(target, c.user, 'x');
          lines.push(`${prefix}${last ? '└── ' : '├── '}${label}${readable ? '' : '  [error opening dir]'}`);
          if (readable) walk(target, prefix + (last ? '    ' : '│   '), depth + 1, joinPath(path, name));
        } else {
          if (node.kind === 'link' && target.kind === 'dir') nd++;
          else nf++;
          lines.push(`${prefix}${last ? '└── ' : '├── '}${label}`);
        }
      });
    };
    for (const r of roots) {
      let node: VNode;
      try {
        node = vfs.lookup(abs(c, r), c.user, true);
      } catch {
        lines.push(`${r}  [error opening dir]`);
        continue;
      }
      if (node.kind !== 'dir') {
        lines.push(`${r}  [error opening dir]`);
        continue;
      }
      if (!vfs.can(node, c.user, 'r')) {
        lines.push(`${r}  [error opening dir]`);
        continue;
      }
      lines.push(r);
      walk(node, '', 1, r);
    }
    lines.push('');
    const dword = nd === 1 ? 'directory' : 'directories';
    lines.push(p.o.d ? `${nd} ${dword}` : `${nd} ${dword}, ${nf} ${nf === 1 ? 'file' : 'files'}`);
    c.out(lines.join('\n') + '\n');
    return 0;
  },
};

// ---------------------------------------------------------------- cat

function catLike(prog: string): CmdDef {
  return {
    fn: (c) => {
      const p = getopt(c, { flags: 'nbEsAv', long: { number: 'n', 'number-nonblank': 'b', 'show-ends': 'E', 'squeeze-blank': 's' } });
      if (!p) return 1;
      const files = p.rest.length ? p.rest : ['-'];
      let code = 0;
      let lineNo = 0;
      let buf = '';
      for (const f of files) {
        let text: string;
        if (f === '-') text = c.stdin;
        else {
          try {
            text = c.sh.vfs.readFile(abs(c, f), c.user);
          } catch (e) {
            c.err(`${prog}: ${f}: ${errMsg(e)}\n`);
            code = 1;
            continue;
          }
        }
        if (p.o.n || p.o.b || p.o.E || p.o.s) {
          const parts = text.split('\n');
          const endsNl = text.endsWith('\n');
          if (endsNl) parts.pop();
          let prevBlank = false;
          const outLines: string[] = [];
          for (const l of parts) {
            if (p.o.s && l === '' && prevBlank) continue;
            prevBlank = l === '';
            let s = l;
            if (p.o.E) s += '$';
            if (p.o.b ? l !== '' : p.o.n) s = `${padL(++lineNo, 6)}\t${s}`;
            outLines.push(s);
          }
          text = outLines.join('\n') + (endsNl ? '\n' : '');
        }
        buf += text;
      }
      if (buf) c.out(buf);
      return code;
    },
  };
}

// ---------------------------------------------------------------- touch / mkdir / rmdir

const touch: CmdDef = {
  fn: (c) => {
    const p = getopt(c, { flags: 'acm' });
    if (!p) return 1;
    if (!p.rest.length) {
      c.err("touch: missing file operand\nTry 'touch --help' for more information.\n");
      return 1;
    }
    let code = 0;
    for (const f of p.rest) {
      const path = abs(c, f);
      try {
        const n = c.sh.vfs.lookup(path, c.user, true);
        if (n.owner !== c.user && c.user !== 'root' && !c.sh.vfs.can(n, c.user, 'w')) throw new FsErr('EACCES');
        c.sh.vfs.touchChanged(n);
      } catch (e) {
        if (isErr(e, 'ENOENT')) {
          if (p.o.c) continue;
          try {
            c.sh.vfs.writeFile(path, c.user, '');
            continue;
          } catch (e2) {
            c.err(`touch: cannot touch ${q(f)}: ${errMsg(e2)}\n`);
            code = 1;
            continue;
          }
        }
        c.err(`touch: cannot touch ${q(f)}: ${errMsg(e)}\n`);
        code = 1;
      }
    }
    return code;
  },
};

const mkdir: CmdDef = {
  fn: (c) => {
    const p = getopt(c, { flags: 'pv', args: 'm', long: { parents: 'p', verbose: 'v', 'mode=': 'm' } });
    if (!p) return 1;
    if (!p.rest.length) {
      c.err("mkdir: missing operand\nTry 'mkdir --help' for more information.\n");
      return 1;
    }
    let mode: number | undefined;
    if (p.o.m !== undefined) {
      if (!/^[0-7]{1,4}$/.test(String(p.o.m))) {
        c.err(`mkdir: invalid mode ${cq(String(p.o.m))}\n`);
        return 1;
      }
      mode = parseInt(String(p.o.m), 8);
    }
    const vfs = c.sh.vfs;
    let code = 0;
    for (const d of p.rest) {
      const path = abs(c, d);
      try {
        if (p.o.p) {
          const parts = path.split('/').filter(Boolean);
          const shown = d.split('/').filter(Boolean);
          const skip = parts.length - shown.length;
          let cur = '';
          for (const [idx, part] of parts.entries()) {
            cur += '/' + part;
            const disp = idx >= skip ? (d.startsWith('/') ? '/' : '') + shown.slice(0, idx - skip + 1).join('/') : cur;
            const ex = vfs.tryGet(cur, true);
            if (ex) {
              if (ex.kind !== 'dir') throw new FsErr('ENOTDIR');
              continue;
            }
            const nd = vfs.mkdir(cur, c.user);
            if (mode !== undefined && cur === path) nd.mode = mode;
            if (p.o.v) c.out(`mkdir: created directory ${q(cur === path ? d : disp)}\n`);
          }
        } else {
          const nd = vfs.mkdir(path, c.user);
          if (mode !== undefined) nd.mode = mode;
          if (p.o.v) c.out(`mkdir: created directory ${q(d)}\n`);
        }
      } catch (e) {
        c.err(`mkdir: cannot create directory ${cq(d)}: ${errMsg(e)}\n`);
        code = 1;
      }
    }
    return code;
  },
};

const rmdir: CmdDef = {
  fn: (c) => {
    const p = getopt(c, { flags: 'pv', long: { parents: 'p', verbose: 'v', 'ignore-fail-on-non-empty': 'i' } });
    if (!p) return 1;
    if (!p.rest.length) {
      c.err("rmdir: missing operand\nTry 'rmdir --help' for more information.\n");
      return 1;
    }
    const vfs = c.sh.vfs;
    let code = 0;
    for (const d of p.rest) {
      try {
        const n = vfs.lookup(abs(c, d), c.user, false);
        if (n.kind !== 'dir') throw new FsErr('ENOTDIR');
        if (n.children.size) throw new FsErr('ENOTEMPTY');
        if (!n.parent) throw new FsErr('EBUSY');
        if (!vfs.canRemoveFrom(n.parent, n, c.user)) throw new FsErr('EACCES');
        vfs.detach(n);
        if (p.o.v) c.out(`rmdir: removing directory, ${q(d)}\n`);
      } catch (e) {
        if (isErr(e, 'ENOTEMPTY') && p.o.i) continue;
        c.err(`rmdir: failed to remove ${q(d)}: ${errMsg(e)}\n`);
        code = 1;
      }
    }
    return code;
  },
};

// ---------------------------------------------------------------- rm

const rm: CmdDef = {
  fn: (c) => {
    const p = getopt(c, {
      flags: 'rRfvid',
      long: { recursive: 'r', force: 'f', verbose: 'v', interactive: 'i', dir: 'd', 'no-preserve-root': 'N', 'preserve-root': 'P' },
    });
    if (!p) return 1;
    const rec = !!(p.o.r || p.o.R);
    const force = !!p.o.f;
    if (!p.rest.length) {
      if (force) return 0;
      c.err("rm: missing operand\nTry 'rm --help' for more information.\n");
      return 1;
    }
    const vfs = c.sh.vfs;
    let code = 0;
    const removeNode = (n: VNode, disp: string): boolean => {
      const parent = n.parent;
      if (!parent) {
        c.err(`rm: cannot remove ${q(disp)}: Device or resource busy\n`);
        return false;
      }
      if (n.kind === 'dir') {
        let ok = true;
        if (n.children.size) {
          if (!vfs.can(n, c.user, 'r') || !vfs.can(n, c.user, 'x') || !vfs.can(n, c.user, 'w')) {
            c.err(`rm: cannot remove ${q(disp)}: Permission denied\n`);
            return false;
          }
          for (const [name, ch] of [...n.children.entries()]) {
            if (!removeNode(ch, disp.replace(/\/+$/, '') + '/' + name)) ok = false;
          }
        }
        if (!ok) return false;
      }
      if (!vfs.canRemoveFrom(parent, n, c.user)) {
        const sticky = vfs.can(parent, c.user, 'w') && vfs.can(parent, c.user, 'x');
        c.err(`rm: cannot remove ${q(disp)}: ${sticky ? 'Operation not permitted' : 'Permission denied'}\n`);
        return false;
      }
      vfs.detach(n);
      if (p.o.v) c.out(n.kind === 'dir' ? `removed directory ${q(disp)}\n` : `removed ${q(disp)}\n`);
      return true;
    };
    for (const f of p.rest) {
      const path = abs(c, f);
      if (path === '/' && rec && !p.o.N) {
        c.err("rm: it is dangerous to operate recursively on '/'\nrm: use --no-preserve-root to override this failsafe\n");
        code = 1;
        continue;
      }
      const b = basename(f);
      if (b === '.' || b === '..') {
        c.err(`rm: refusing to remove '.' or '..' directory: skipping ${q(f)}\n`);
        code = 1;
        continue;
      }
      let n: VNode;
      try {
        n = vfs.lookup(path, c.user, false);
      } catch (e) {
        if (force && isErr(e, 'ENOENT')) continue;
        c.err(`rm: cannot remove ${q(f)}: ${errMsg(e)}\n`);
        code = 1;
        continue;
      }
      if (n.kind === 'dir' && !rec) {
        if (p.o.d && n.children.size === 0) {
          if (!removeNode(n, f)) code = 1;
          continue;
        }
        c.err(`rm: cannot remove ${q(f)}: Is a directory\n`);
        code = 1;
        continue;
      }
      if (path === '/') {
        c.err(`rm: cannot remove ${q(f)}: Device or resource busy\n`);
        code = 1;
        continue;
      }
      if (!removeNode(n, f)) code = 1;
    }
    return code;
  },
};

// ---------------------------------------------------------------- cp / mv

function destFor(c: CmdCtx, src: string, dest: string, destIsDir: boolean): { path: string; disp: string } {
  if (destIsDir) {
    const b = basename(src);
    return { path: joinPath(abs(c, dest), b), disp: dest.replace(/\/+$/, '') + '/' + b };
  }
  return { path: abs(c, dest), disp: dest };
}

const cp: CmdDef = {
  fn: (c) => {
    const p = getopt(c, {
      flags: 'rRavfinpuT',
      long: { recursive: 'r', archive: 'a', verbose: 'v', force: 'f', interactive: 'i', 'no-clobber': 'n', preserve: 'p' },
    });
    if (!p) return 1;
    const rec = !!(p.o.r || p.o.R || p.o.a);
    const ops = p.rest;
    if (ops.length === 0) {
      c.err("cp: missing file operand\nTry 'cp --help' for more information.\n");
      return 1;
    }
    if (ops.length === 1) {
      c.err(`cp: missing destination file operand after ${q(ops[0])}\nTry 'cp --help' for more information.\n`);
      return 1;
    }
    const vfs = c.sh.vfs;
    const dest = ops[ops.length - 1];
    const srcs = ops.slice(0, -1);
    const destNode = vfs.tryGet(abs(c, dest), true);
    const destIsDir = !!destNode && destNode.kind === 'dir';
    if (srcs.length > 1 && !destIsDir) {
      c.err(`cp: target ${q(dest)} is not a directory\n`);
      return 1;
    }
    let code = 0;
    const copy = (src: VNode, srcDisp: string, tPath: string, tDisp: string): boolean => {
      if (src.kind === 'dir') {
        if (!vfs.can(src, c.user, 'r') || !vfs.can(src, c.user, 'x')) {
          c.err(`cp: cannot access ${q(srcDisp)}: Permission denied\n`);
          return false;
        }
        let t = vfs.tryGet(tPath, true);
        if (t && t.kind !== 'dir') {
          c.err(`cp: cannot overwrite non-directory ${q(tDisp)} with directory ${q(srcDisp)}\n`);
          return false;
        }
        if (!t) {
          try {
            t = vfs.mkdir(tPath, c.user);
            t.mode = src.mode & ~UMASK & 0o7777;
          } catch (e) {
            c.err(`cp: cannot create directory ${q(tDisp)}: ${errMsg(e)}\n`);
            return false;
          }
        }
        if (p.o.v) c.out(`${q(srcDisp)} -> ${q(tDisp)}\n`);
        let ok = true;
        for (const [name, ch] of [...src.children.entries()]) {
          if (!copy(ch, srcDisp.replace(/\/+$/, '') + '/' + name, joinPath(tPath, name), tDisp.replace(/\/+$/, '') + '/' + name)) ok = false;
        }
        return ok;
      }
      if (src.kind === 'link') {
        return true;
      }
      if (!vfs.can(src, c.user, 'r')) {
        c.err(`cp: cannot open ${q(srcDisp)} for reading: Permission denied\n`);
        return false;
      }
      const t = vfs.tryGet(tPath, true);
      if (t && t === src) {
        c.err(`cp: ${q(srcDisp)} and ${q(tDisp)} are the same file\n`);
        return false;
      }
      if (t && t.kind === 'dir') {
        c.err(`cp: cannot overwrite directory ${q(tDisp)} with non-directory\n`);
        return false;
      }
      if (t && p.o.n) return true;
      try {
        if (t && t.kind === 'file') {
          if (!vfs.can(t, c.user, 'w')) throw new FsErr('EACCES');
          if (t.dev) return true;
          t.content = src.content;
          t.program = src.program;
          t.archive = src.archive ? JSON.parse(JSON.stringify(src.archive)) : undefined;
          t.follow = src.follow?.slice();
          t.size = src.size;
          for (const k of ['program', 'archive', 'follow', 'size'] as const) if (t[k] === undefined) delete t[k];
          vfs.touchChanged(t);
        } else {
          const { dir, name } = vfs.parentDir(tPath, c.user);
          if (!vfs.can(dir, c.user, 'w')) throw new FsErr('EACCES');
          const copyNode = vfs.cloneNode(src, c.user);
          if (!p.o.p && !p.o.a) copyNode.mode = src.mode & ~UMASK & 0o777;
          vfs.attach(dir, name, copyNode);
        }
      } catch (e) {
        c.err(`cp: cannot create regular file ${q(tDisp)}: ${errMsg(e)}\n`);
        return false;
      }
      if (p.o.v) c.out(`${q(srcDisp)} -> ${q(tDisp)}\n`);
      return true;
    };
    for (const s of srcs) {
      let node: VNode;
      try {
        node = vfs.lookup(abs(c, s), c.user, true);
      } catch (e) {
        c.err(`cp: cannot stat ${q(s)}: ${errMsg(e)}\n`);
        code = 1;
        continue;
      }
      if (node.kind === 'dir' && !rec) {
        c.err(`cp: -r not specified; omitting directory ${q(s)}\n`);
        code = 1;
        continue;
      }
      const t = destFor(c, s, dest, destIsDir);
      const sAbs = abs(c, s);
      if (node.kind === 'dir' && (t.path === sAbs || t.path.startsWith(sAbs + '/'))) {
        c.err(`cp: cannot copy a directory, ${q(s)}, into itself, ${q(t.disp)}\n`);
        code = 1;
        continue;
      }
      if (!copy(node, s, t.path, t.disp)) code = 1;
    }
    return code;
  },
};

const mv: CmdDef = {
  fn: (c) => {
    const p = getopt(c, { flags: 'vfinuT', long: { verbose: 'v', force: 'f', interactive: 'i', 'no-clobber': 'n' } });
    if (!p) return 1;
    const ops = p.rest;
    if (ops.length === 0) {
      c.err("mv: missing file operand\nTry 'mv --help' for more information.\n");
      return 1;
    }
    if (ops.length === 1) {
      c.err(`mv: missing destination file operand after ${q(ops[0])}\nTry 'mv --help' for more information.\n`);
      return 1;
    }
    const vfs = c.sh.vfs;
    const dest = ops[ops.length - 1];
    const srcs = ops.slice(0, -1);
    const destNode = vfs.tryGet(abs(c, dest), true);
    const destIsDir = !!destNode && destNode.kind === 'dir';
    if (srcs.length > 1 && !destIsDir) {
      c.err(`mv: target ${q(dest)} is not a directory\n`);
      return 1;
    }
    let code = 0;
    for (const s of srcs) {
      const sAbs = abs(c, s);
      let node: VNode;
      try {
        node = vfs.lookup(sAbs, c.user, false);
      } catch (e) {
        c.err(`mv: cannot stat ${q(s)}: ${errMsg(e)}\n`);
        code = 1;
        continue;
      }
      const t = destFor(c, s, dest, destIsDir);
      if (t.path === sAbs) {
        c.err(`mv: ${q(s)} and ${q(t.disp)} are the same file\n`);
        code = 1;
        continue;
      }
      if (node.kind === 'dir' && t.path.startsWith(sAbs + '/')) {
        c.err(`mv: cannot move ${q(s)} to a subdirectory of itself, ${q(t.disp)}\n`);
        code = 1;
        continue;
      }
      if (!node.parent) {
        c.err(`mv: cannot move ${q(s)} to ${q(t.disp)}: Device or resource busy\n`);
        code = 1;
        continue;
      }
      try {
        const { dir, name } = vfs.parentDir(t.path, c.user);
        if (!vfs.canRemoveFrom(node.parent, node, c.user)) throw new FsErr('EACCES');
        if (!vfs.can(dir, c.user, 'w')) throw new FsErr('EACCES');
        const existing = dir.children.get(name);
        if (existing) {
          if (existing === node) continue;
          if (existing.kind === 'dir' && node.kind !== 'dir') {
            c.err(`mv: cannot overwrite directory ${q(t.disp)} with non-directory\n`);
            code = 1;
            continue;
          }
          if (existing.kind !== 'dir' && node.kind === 'dir') {
            c.err(`mv: cannot overwrite non-directory ${q(t.disp)} with directory ${q(s)}\n`);
            code = 1;
            continue;
          }
          if (existing.kind === 'dir' && existing.children.size) throw new FsErr('ENOTEMPTY');
          if (p.o.n) continue;
          if (!vfs.canRemoveFrom(dir, existing, c.user)) throw new FsErr('EACCES');
          vfs.detach(existing);
        }
        vfs.detach(node);
        vfs.attach(dir, name, node);
        if (p.o.v) c.out(`renamed ${q(s)} -> ${q(t.disp)}\n`);
      } catch (e) {
        c.err(`mv: cannot move ${q(s)} to ${q(t.disp)}: ${errMsg(e)}\n`);
        code = 1;
      }
    }
    return code;
  },
};

// ---------------------------------------------------------------- ln

const ln: CmdDef = {
  fn: (c) => {
    const p = getopt(c, { flags: 'sfvn', long: { symbolic: 's', force: 'f', verbose: 'v' } });
    if (!p) return 1;
    if (!p.rest.length) {
      c.err("ln: missing file operand\nTry 'ln --help' for more information.\n");
      return 1;
    }
    const vfs = c.sh.vfs;
    const target = p.rest[0];
    let linkArg = p.rest[1] ?? basename(target);
    const ln0 = vfs.tryGet(abs(c, linkArg), true);
    if (ln0 && ln0.kind === 'dir') linkArg = linkArg.replace(/\/+$/, '') + '/' + basename(target);
    const linkPath = abs(c, linkArg);
    const what = p.o.s ? 'symbolic link' : 'hard link';
    try {
      const { dir, name } = vfs.parentDir(linkPath, c.user);
      if (!vfs.can(dir, c.user, 'w')) throw new FsErr('EACCES');
      const ex = dir.children.get(name);
      if (ex) {
        if (!p.o.f) throw new FsErr('EEXIST');
        vfs.detach(ex);
      }
      if (p.o.s) {
        vfs.attach(dir, name, { kind: 'link', name, target, mode: 0o777, owner: c.user, group: c.user, mtime: c.sh.now(), parent: dir });
      } else {
        let src: VNode;
        try {
          src = vfs.lookup(abs(c, target), c.user, true);
        } catch (e) {
          c.err(`ln: failed to access ${q(target)}: ${errMsg(e)}\n`);
          return 1;
        }
        if (src.kind === 'dir') {
          c.err(`ln: ${q(target)}: hard link not allowed for directory\n`);
          return 1;
        }
        vfs.attach(dir, name, vfs.cloneNode(src));
      }
      if (p.o.v) c.out(`${q(linkArg)} -> ${q(target)}\n`);
      return 0;
    } catch (e) {
      c.err(`ln: failed to create ${what} ${q(linkArg)}: ${errMsg(e)}\n`);
      return 1;
    }
  },
};

// ---------------------------------------------------------------- chmod / chown

export function applyMode(spec: string, cur: number, isDir: boolean): number | null {
  if (/^[0-7]{1,4}$/.test(spec)) {
    const m = parseInt(spec, 8);
    if (isDir && spec.length <= 3) return m | (cur & 0o6000);
    return m;
  }
  let mode = cur;
  for (const clause of spec.split(',')) {
    const m = /^([ugoa]*)((?:[-+=][rwxXst]*|[-+=][ugo])+)$/.exec(clause);
    if (!m) return null;
    const who = m[1];
    let whoMask = 0;
    if (who === '' || who.includes('a')) whoMask = 0o7777;
    else {
      if (who.includes('u')) whoMask |= 0o4700;
      if (who.includes('g')) whoMask |= 0o2070;
      if (who.includes('o')) whoMask |= 0o1007;
    }
    const ops = m[2].match(/[-+=][rwxXstugo]*/g) ?? [];
    for (const op of ops) {
      const sign = op[0];
      const perms = op.slice(1);
      let bits = 0;
      for (const ch of perms) {
        if (ch === 'r') bits |= 0o444;
        else if (ch === 'w') bits |= 0o222;
        else if (ch === 'x') bits |= 0o111;
        else if (ch === 'X') {
          if (isDir || (mode & 0o111) !== 0) bits |= 0o111;
        } else if (ch === 's') bits |= 0o6000;
        else if (ch === 't') bits |= 0o1000;
        else if (ch === 'u') bits |= ((mode >> 6) & 7) * 0o111;
        else if (ch === 'g') bits |= ((mode >> 3) & 7) * 0o111;
        else if (ch === 'o') bits |= (mode & 7) * 0o111;
      }
      let eff = bits & whoMask;
      if (who === '') eff &= ~UMASK | 0o7000;
      if (sign === '+') mode |= eff;
      else if (sign === '-') mode &= ~eff;
      else {
        const clearMask = who === '' ? 0o777 : whoMask & 0o777;
        mode = (mode & ~clearMask) | eff;
      }
    }
  }
  return mode & 0o7777;
}

function fmtMode(m: number): string {
  return m.toString(8).padStart(4, '0');
}

const chmod: CmdDef = {
  fn: (c) => {
    let rec = false;
    let verbose = false;
    let changes = false;
    let quiet = false;
    let mode: string | undefined;
    const files: string[] = [];
    let endOpts = false;
    for (const a of c.args) {
      if (!endOpts && a === '--') {
        endOpts = true;
        continue;
      }
      if (!endOpts && (a === '-R' || a === '--recursive')) rec = true;
      else if (!endOpts && (a === '-v' || a === '--verbose')) verbose = true;
      else if (!endOpts && (a === '-c' || a === '--changes')) changes = true;
      else if (!endOpts && (a === '-f' || a === '--silent' || a === '--quiet')) quiet = true;
      else if (mode === undefined && (!a.startsWith('-') || /^-[rwxXst]+$/.test(a) || endOpts)) mode = a;
      else if (!endOpts && a.startsWith('-') && /^-[Rvcf]+$/.test(a)) {
        if (a.includes('R')) rec = true;
        if (a.includes('v')) verbose = true;
        if (a.includes('c')) changes = true;
        if (a.includes('f')) quiet = true;
      } else if (!endOpts && a.startsWith('--')) {
        c.err(`chmod: unrecognized option '${a}'\nTry 'chmod --help' for more information.\n`);
        return 1;
      } else if (!endOpts && a.startsWith('-') && mode !== undefined && a.length > 1) {
        c.err(`chmod: invalid option -- '${a[1]}'\nTry 'chmod --help' for more information.\n`);
        return 1;
      } else files.push(a);
    }
    if (mode === undefined) {
      c.err("chmod: missing operand\nTry 'chmod --help' for more information.\n");
      return 1;
    }
    if (!files.length) {
      c.err(`chmod: missing operand after ${cq(mode)}\nTry 'chmod --help' for more information.\n`);
      return 1;
    }
    if (applyMode(mode, 0o644, false) === null) {
      c.err(`chmod: invalid mode: ${cq(mode)}\nTry 'chmod --help' for more information.\n`);
      return 1;
    }
    const vfs = c.sh.vfs;
    let code = 0;
    const doOne = (n: VNode, disp: string) => {
      if (n.kind === 'link') return;
      if (c.user !== 'root' && n.owner !== c.user) {
        if (!quiet) c.err(`chmod: changing permissions of ${q(disp)}: Operation not permitted\n`);
        code = 1;
      } else {
        const before = n.mode;
        const after = applyMode(mode!, before, n.kind === 'dir')!;
        n.mode = after;
        vfs.touchChanged(n);
        const k = kindOf(n);
        if (verbose || (changes && before !== after)) {
          if (before === after) c.out(`mode of ${q(disp)} retained as ${fmtMode(after)} (${modeString(k, after).slice(1)})\n`);
          else
            c.out(
              `mode of ${q(disp)} changed from ${fmtMode(before)} (${modeString(k, before).slice(1)}) to ${fmtMode(after)} (${modeString(k, after).slice(1)})\n`,
            );
        }
      }
      if (rec && n.kind === 'dir') {
        if (!vfs.can(n, c.user, 'r') || !vfs.can(n, c.user, 'x')) {
          c.err(`chmod: cannot read directory ${q(disp)}: Permission denied\n`);
          code = 1;
          return;
        }
        for (const [name, ch] of n.children) doOne(ch, disp.replace(/\/+$/, '') + '/' + name);
      }
    };
    for (const f of files) {
      const n = lookupOr(c, f, (m) => `chmod: cannot access ${q(f)}: ${m}`);
      if (!n) {
        code = 1;
        continue;
      }
      doOne(n, f);
    }
    return code;
  },
};

function chownLike(prog: 'chown' | 'chgrp'): CmdDef {
  return {
    fn: (c) => {
      const p = getopt(c, { flags: 'Rvfch', long: { recursive: 'R', verbose: 'v' } });
      if (!p) return 1;
      if (p.rest.length < 1) {
        c.err(`${prog}: missing operand\nTry '${prog} --help' for more information.\n`);
        return 1;
      }
      const spec = p.rest[0];
      const files = p.rest.slice(1);
      if (!files.length) {
        c.err(`${prog}: missing operand after ${cq(spec)}\nTry '${prog} --help' for more information.\n`);
        return 1;
      }
      let user: string | undefined;
      let group: string | undefined;
      if (prog === 'chgrp') group = spec;
      else {
        const m = /^([^:.]*)(?:[:.](.*))?$/.exec(spec)!;
        user = m[1] || undefined;
        if (m[2] !== undefined) group = m[2] || user;
      }
      const known = c.sh.knownUsers();
      if (user && !known.has(user)) {
        c.err(`${prog}: invalid user: ${cq(spec)}\n`);
        return 1;
      }
      if (group && !known.has(group)) {
        c.err(`${prog}: invalid group: ${cq(spec)}\n`);
        return 1;
      }
      let code = 0;
      const vfs = c.sh.vfs;
      const doOne = (n: VNode, disp: string) => {
        if (c.user !== 'root') {
          c.err(`${prog}: changing ${prog === 'chown' && user ? 'ownership' : 'group'} of ${q(disp)}: Operation not permitted\n`);
          code = 1;
        } else {
          if (user) n.owner = user;
          if (group) n.group = group;
          vfs.touchChanged(n);
          if (p.o.v) c.out(`changed ownership of ${q(disp)} to ${user ?? n.owner}:${group ?? n.group}\n`);
        }
        if (p.o.R && n.kind === 'dir') for (const [name, ch] of n.children) doOne(ch, disp.replace(/\/+$/, '') + '/' + name);
      };
      for (const f of files) {
        const n = lookupOr(c, f, (m) => `${prog}: cannot access ${q(f)}: ${m}`);
        if (!n) {
          code = 1;
          continue;
        }
        doOne(n, f);
      }
      return code;
    },
  };
}

// ---------------------------------------------------------------- stat / file

function fullTime(ms: number): string {
  return `${isoDate(ms)} ${hhmmss(ms)}.000000000 +0000`;
}

function typeName(n: VNode, size: number): string {
  if (n.kind === 'dir') return 'directory';
  if (n.kind === 'link') return 'symbolic link';
  if (n.dev) return 'character special file';
  return size === 0 ? 'regular empty file' : 'regular file';
}

const stat: CmdDef = {
  fn: (c) => {
    const p = getopt(c, { flags: 'Lt', args: 'c', long: { 'format=': 'c', dereference: 'L' } });
    if (!p) return 1;
    if (!p.rest.length) {
      c.err("stat: missing operand\nTry 'stat --help' for more information.\n");
      return 1;
    }
    let code = 0;
    const vfs = c.sh.vfs;
    for (const f of p.rest) {
      const n = lookupOr(c, f, (m) => `stat: cannot statx ${q(f)}: ${m}`, !!p.o.L);
      if (!n) {
        code = 1;
        continue;
      }
      const size = vfs.nodeSize(n);
      const k = kindOf(n);
      const uid = c.sh.uidOf(n.owner);
      const gid = c.sh.uidOf(n.group);
      if (typeof p.o.c === 'string') {
        const s = p.o.c.replace(/%([aAUGsnFuginx%])/g, (_, ch: string) => {
          switch (ch) {
            case 'a': return (n.mode & 0o7777).toString(8);
            case 'A': return modeString(k, n.mode);
            case 'U': return n.owner;
            case 'G': return n.group;
            case 'u': return String(uid);
            case 'g': return String(gid);
            case 's': return String(size);
            case 'n': return f;
            case 'F': return typeName(n, size);
            case 'i': return String(1000 + (c.sh.hashPath(vfs.pathOf(n)) % 900000));
            case 'x': return fullTime(n.mtime);
            default: return '%';
          }
        });
        c.out(s + '\n');
        continue;
      }
      const name = n.kind === 'link' ? `${f} -> ${n.target}` : f;
      const lines = [
        `  File: ${name}`,
        `  Size: ${padR(size, 15)}\tBlocks: ${padR(blocksK(c, n) * 2, 10)} IO Block: 4096   ${typeName(n, size)}`,
        `Device: 801h/2049d\tInode: ${padR(1000 + (c.sh.hashPath(vfs.pathOf(n)) % 900000), 11)} Links: ${n.kind === 'dir' ? 2 : 1}`,
        `Access: (${fmtMode(n.mode & 0o7777)}/${modeString(k, n.mode)})  Uid: (${padL(uid, 5)}/${padR(n.owner, 8)})   Gid: (${padL(gid, 5)}/${padR(n.group, 8)})`,
        `Access: ${fullTime(n.mtime)}`,
        `Modify: ${fullTime(n.mtime)}`,
        `Change: ${fullTime(n.mtime)}`,
        ` Birth: -`,
      ];
      c.out(lines.join('\n') + '\n');
    }
    return code;
  },
};

export function describeFile(path: string, n: VNode): string {
  if (n.kind === 'dir') return 'directory';
  if (n.kind === 'link') return `symbolic link to ${n.target}`;
  if (n.dev) return 'character special (1/3)';
  const ct = n.content;
  const lower = path.toLowerCase();
  if (n.archive) {
    if (lower.endsWith('.zip')) return 'Zip archive data, at least v2.0 to extract, compression method=deflate';
    if (lower.endsWith('.bz2') || lower.endsWith('.tbz')) return 'bzip2 compressed data, block size = 900k';
    if (lower.endsWith('.tar')) return 'POSIX tar archive (GNU)';
    return `gzip compressed data, was "${basename(path).replace(/\.(tgz|gz)$/, '.tar')}", last modified: Fri Mar 14 03:12:00 2088, from Unix`;
  }
  if (lower.endsWith('.gz')) return 'gzip compressed data, from Unix';
  if (ct.startsWith('ELF core')) return 'ELF 64-bit LSB core file, x86-64, version 1 (SYSV), SVR4-style';
  if (ct.startsWith('\x7fELF') || ct.startsWith('ELF')) return 'ELF 64-bit LSB pie executable, x86-64, version 1 (SYSV), dynamically linked, stripped';
  if (ct === '' && (n.size ?? 0) === 0) return 'empty';
  if (ct === '' && n.size) return 'data';
  const first = ct.split('\n')[0];
  // eslint-disable-next-line no-control-regex
  const ascii = /^[\x09\x0a\x0d\x20-\x7e]*$/.test(ct);
  const enc = ascii ? 'ASCII text' : 'Unicode text, UTF-8 text';
  if (first.startsWith('#!')) {
    const interp = basename(first.slice(2).trim().split(/\s+/).pop() ?? '');
    const what =
      interp === 'bash' ? 'Bourne-Again shell script' : interp === 'sh' ? 'POSIX shell script' : interp === 'python3' || interp === 'python' ? 'Python script' : `${interp} script`;
    return `${what}, ${enc} executable`;
  }
  if (lower.endsWith('.csv')) return `CSV ${enc}`;
  if (lower.endsWith('.json')) return 'JSON text data';
  return enc;
}

const file: CmdDef = {
  fn: (c) => {
    const p = getopt(c, { flags: 'bLh', long: { brief: 'b' } });
    if (!p) return 1;
    if (!p.rest.length) {
      c.err('Usage: file [-bchikLlNnprsSvzZ0] [--apple] [--extension] [--mime-encoding] [--mime-type] ... file ...\n');
      return 1;
    }
    for (const f of p.rest) {
      let desc: string;
      try {
        const n = c.sh.vfs.lookup(abs(c, f), c.user, !!p.o.L);
        if (n.kind === 'file' && !c.sh.vfs.can(n, c.user, 'r')) desc = `regular file, no read permission`;
        else desc = describeFile(f, n);
      } catch (e) {
        desc = `cannot open \`${f}' (${errMsg(e)})`;
      }
      c.out(p.o.b ? `${desc}\n` : `${f}: ${desc}\n`);
    }
    return 0;
  },
};

export const fsCommands: Record<string, CmdDef> = {
  pwd,
  cd,
  ls,
  dir: ls,
  tree,
  cat: catLike('cat'),
  less: catLike('less'),
  more: catLike('more'),
  touch,
  mkdir,
  rmdir,
  rm,
  cp,
  mv,
  ln,
  chmod,
  chown: chownLike('chown'),
  chgrp: chownLike('chgrp'),
  stat,
  file,
};
