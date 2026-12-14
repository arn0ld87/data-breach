import type { CmdCtx, CmdDef } from '../ctx';
import { abs, getopt } from '../ctx';
import type { DirSpec, FsSpec } from '../types';
import type { DirNode, FileNode, VNode } from '../vfs';
import { archiveEntries, specSize } from '../vfs';
import { FsErr, basename, errMsg, isoDate, hhmm, joinPath, modeString, padL, q } from '../util';

type Arch = Record<string, FsSpec | string>;

/** Load an archive file node. Returns null after printing tar-style errors. */
function openArchive(c: CmdCtx, file: string, prog: string): { node: FileNode; arch: Arch } | 'notarchive' | null {
  let n: VNode;
  try {
    n = c.sh.vfs.lookup(abs(c, file), c.user, true);
    if (n.kind === 'dir') throw new FsErr('EISDIR');
    if (n.kind !== 'file') throw new FsErr('ENOENT');
    if (!c.sh.vfs.can(n, c.user, 'r')) throw new FsErr('EACCES');
  } catch (e) {
    if (prog === 'tar') c.err(`tar: ${file}: Cannot open: ${errMsg(e)}\ntar: Error is not recoverable: exiting now\n`);
    return null;
  }
  if (!n.archive) return 'notarchive';
  return { node: n, arch: n.archive };
}

function specMode(spec: FsSpec | string): number {
  if (typeof spec === 'string') return 0o644;
  return spec.mode ?? (spec.type === 'dir' ? 0o755 : 0o644);
}

function specOwner(spec: FsSpec | string): string {
  if (typeof spec === 'string') return 'root';
  return spec.owner ?? 'root';
}

function matchesMember(rel: string, members: string[]): boolean {
  if (!members.length) return true;
  const r = rel.replace(/\/$/, '');
  return members.some((m) => {
    const mm = m.replace(/\/$/, '');
    return r === mm || r.startsWith(mm + '/') || mm.startsWith(r + '/');
  });
}

interface ExtractOpts {
  verbose: boolean;
  members: string[];
  toStdout: boolean;
  keep: boolean;
  /** Message style. */
  style: 'tar' | 'unzip';
}

/** Extract spec entries into dir. Returns false if any error happened. */
function extractInto(c: CmdCtx, dir: DirNode | null, arch: Arch, prefix: string, o: ExtractOpts): boolean {
  const vfs = c.sh.vfs;
  let ok = true;
  for (const [rawName, spec] of Object.entries(arch)) {
    const name = rawName.replace(/^\/+/, '').replace(/\/+$/, '');
    if (!name) continue;
    const isDir = typeof spec !== 'string' && spec.type === 'dir';
    const rel = prefix + name;
    if (!matchesMember(rel, o.members)) continue;
    if (name.includes('/')) {
      // nested path key: expand into dir specs
      const parts = name.split('/');
      let nested: FsSpec | string = spec;
      for (let i = parts.length - 1; i > 0; i--) nested = { type: 'dir', children: { [parts[i]]: nested } } as DirSpec;
      if (!extractInto(c, dir, { [parts[0]]: nested }, prefix, o)) ok = false;
      continue;
    }
    if (o.toStdout) {
      if (isDir) {
        if (!extractInto(c, null, (spec as DirSpec).children ?? {}, rel + '/', o)) ok = false;
      } else c.out(typeof spec === 'string' ? spec : (spec as { content?: string }).content ?? '');
      continue;
    }
    if (o.verbose) {
      if (o.style === 'tar') c.out(rel + (isDir ? '/' : '') + '\n');
      else c.out(isDir ? `   creating: ${rel}/\n` : `  inflating: ${rel}\n`);
    }
    const fail = (msg: string) => {
      ok = false;
      if (o.style === 'tar') c.err(`tar: ${rel}${isDir ? '' : ''}: ${msg}\n`);
      else c.err(`checkdir error:  cannot create ${rel}\n                 ${msg.replace(/^Cannot (mkdir|open): /, '')}\n                 unable to process ${rel}${isDir ? '/' : ''}.\n`);
    };
    if (!dir) {
      fail(isDir ? 'Cannot mkdir: No such file or directory' : 'Cannot open: No such file or directory');
      if (isDir) extractInto(c, null, (spec as DirSpec).children ?? {}, rel + '/', { ...o, verbose: false });
      continue;
    }
    const existing = dir.children.get(name);
    const writable = vfs.can(dir, c.user, 'w') && vfs.can(dir, c.user, 'x');
    if (isDir) {
      let target: DirNode | null = null;
      if (existing && existing.kind === 'dir') target = existing;
      else if (existing && !o.keep) {
        if (!vfs.canRemoveFrom(dir, existing, c.user)) fail('Cannot mkdir: Permission denied');
        else {
          vfs.detach(existing);
        }
      }
      if (!target && (!existing || existing.parent === null)) {
        if (!writable) fail('Cannot mkdir: Permission denied');
        else {
          const nd = vfs.newDir(name, c.user, specMode(spec), dir);
          if (c.root) {
            nd.owner = specOwner(spec);
            nd.group = (spec as DirSpec).group ?? nd.owner;
          }
          vfs.attach(dir, name, nd);
          target = nd;
        }
      }
      if (!extractInto(c, target, (spec as DirSpec).children ?? {}, rel + '/', { ...o, verbose: o.verbose && !!target })) ok = false;
      continue;
    }
    if (existing) {
      if (o.keep) {
        if (o.style === 'tar') {
          c.err(`tar: ${rel}: Cannot open: File exists\n`);
          ok = false;
        }
        continue;
      }
      if (existing.kind === 'dir') {
        fail('Cannot open: Is a directory');
        continue;
      }
      if (!vfs.canRemoveFrom(dir, existing, c.user) && !(existing.kind === 'file' && vfs.can(existing, c.user, 'w'))) {
        fail('Cannot open: Permission denied');
        continue;
      }
      vfs.detach(existing);
    } else if (!writable) {
      fail('Cannot open: Permission denied');
      continue;
    }
    const node = vfs.specToNode(name, spec, dir, c.user, false);
    if (!c.root) {
      node.owner = c.user;
      node.group = c.user;
    }
    vfs.attach(dir, name, node);
  }
  return ok;
}

/** Build archive spec from filesystem operands. */
function buildArchive(c: CmdCtx, base: string, ops: string[], verbose: boolean, prog: 'tar' | 'zip'): { arch: Arch; ok: boolean; total: number } {
  const vfs = c.sh.vfs;
  const arch: Arch = {};
  let ok = true;
  let warnedSlash = false;
  let total = 0;
  const addVerbose = (node: VNode, name: string) => {
    if (!verbose) return;
    if (prog === 'tar') c.out(name + (node.kind === 'dir' ? '/' : '') + '\n');
    else c.out(`  adding: ${name}${node.kind === 'dir' ? '/' : ''} (${node.kind === 'dir' ? 'stored 0%' : 'deflated 58%'})\n`);
    if (node.kind === 'dir') for (const [k, v] of node.children) addVerbose(v, name + '/' + k);
  };
  const sumSize = (n: VNode): number => (n.kind === 'dir' ? [...n.children.values()].reduce((a, ch) => a + sumSize(ch), 0) : vfs.nodeSize(n));
  for (const op of ops) {
    const p = vfs.norm(op, base);
    let node: VNode;
    try {
      node = vfs.lookup(p, c.user, true);
      if (!vfs.can(node, c.user, 'r') || (node.kind === 'dir' && !vfs.can(node, c.user, 'x'))) {
        c.err(prog === 'tar' ? `tar: ${op}: Cannot open: Permission denied\n` : `zip warning: could not open for reading: ${op}\n`);
        ok = false;
        continue;
      }
    } catch (e) {
      c.err(prog === 'tar' ? `tar: ${op}: Cannot stat: ${errMsg(e)}\n` : `zip warning: name not matched: ${op}\n`);
      ok = false;
      continue;
    }
    let member = op.replace(/^(\.\/)+/, '').replace(/\/+$/, '');
    if (member.startsWith('/')) {
      if (!warnedSlash && prog === 'tar') c.err("tar: Removing leading `/' from member names\n");
      warnedSlash = true;
      member = member.replace(/^\/+/, '');
    }
    if (member === '' || member === '.') {
      // archive directory contents
      if (node.kind === 'dir') {
        for (const [k, v] of node.children) {
          arch[k] = vfs.nodeToSpec(v);
          addVerbose(v, k);
        }
        total += sumSize(node);
      }
      continue;
    }
    const parts = member.split('/').filter((x) => x && x !== '.');
    let cur: Arch = arch;
    for (const part of parts.slice(0, -1)) {
      let d = cur[part];
      if (!d || typeof d === 'string' || d.type !== 'dir') {
        d = { type: 'dir', children: {} };
        cur[part] = d;
      }
      cur = (d as DirSpec).children ??= {};
    }
    cur[parts[parts.length - 1]] = vfs.nodeToSpec(node);
    addVerbose(node, parts.join('/'));
    total += sumSize(node);
  }
  return { arch, ok, total };
}

const tar: CmdDef = {
  fn: (c) => {
    const args = c.args.slice();
    const flags = new Set<string>();
    let file: string | undefined;
    let dirOpt: string | undefined;
    const files: string[] = [];
    const needArg: string[] = [];
    const bad = (msg: string) => {
      c.err(`tar: ${msg}\nTry 'tar --help' or 'tar --usage' for more information.\n`);
      return 2;
    };
    const LETTERS = 'cxtzjJvfCOkpa';
    let i = 0;
    if (args[0] && !args[0].startsWith('-') && /^[cxtzjJvfCOkpa]+$/.test(args[0])) {
      for (const ch of args[0]) {
        if (ch === 'f' || ch === 'C') needArg.push(ch);
        else flags.add(ch);
      }
      i = 1;
      for (const ch of needArg) {
        const v = args[i++];
        if (v === undefined) return bad(`option requires an argument -- '${ch}'`);
        if (ch === 'f') file = v;
        else dirOpt = v;
      }
    }
    const longMap: Record<string, string> = {
      extract: 'x', get: 'x', create: 'c', list: 't', gzip: 'z', gunzip: 'z', bzip2: 'j', xz: 'J', verbose: 'v',
      'to-stdout': 'O', 'keep-old-files': 'k', 'preserve-permissions': 'p', 'auto-compress': 'a', overwrite: '',
    };
    for (; i < args.length; i++) {
      const a = args[i];
      if (a === '--') {
        files.push(...args.slice(i + 1));
        break;
      }
      if (a.startsWith('--')) {
        const eq = a.indexOf('=');
        const name = eq >= 0 ? a.slice(2, eq) : a.slice(2);
        if (name === 'file' || name === 'directory') {
          const v = eq >= 0 ? a.slice(eq + 1) : args[++i];
          if (v === undefined) return bad(`option '--${name}' requires an argument`);
          if (name === 'file') file = v;
          else dirOpt = v;
          continue;
        }
        if (longMap[name] === undefined) return bad(`unrecognized option '${a}'`);
        if (longMap[name]) flags.add(longMap[name]);
        continue;
      }
      if (a.startsWith('-') && a.length > 1) {
        for (let j = 1; j < a.length; j++) {
          const ch = a[j];
          if (!LETTERS.includes(ch)) return bad(`invalid option -- '${ch}'`);
          if (ch === 'f' || ch === 'C') {
            let v: string | undefined = a.slice(j + 1);
            if (v === '') v = args[++i];
            if (v === undefined) return bad(`option requires an argument -- '${ch}'`);
            if (ch === 'f') file = v;
            else dirOpt = v;
            break;
          }
          flags.add(ch);
        }
        continue;
      }
      files.push(a);
    }
    const modes = ['c', 'x', 't'].filter((m) => flags.has(m));
    if (modes.length === 0) return bad("You must specify one of the '-Acdtrux', '--delete' or '--test-label' options");
    if (modes.length > 1) return bad("You may not specify more than one '-Acdtrux', '--delete' or  '--test-label' option");
    const mode = modes[0];
    const verbose = flags.has('v');
    const vfs = c.sh.vfs;
    if (!file) {
      if (mode === 'c') {
        c.err('tar: Refusing to write archive contents to terminal (missing -f option?)\ntar: Error is not recoverable: exiting now\n');
        return 2;
      }
      if (c.stdinTerm || !c.stdin) {
        c.err('tar: Refusing to read archive contents from terminal (missing -f option?)\ntar: Error is not recoverable: exiting now\n');
        return 2;
      }
      c.err('tar: This does not look like a tar archive\ntar: Exiting with failure status due to previous errors\n');
      return 2;
    }
    let baseDir = c.cwd;
    let baseNode: DirNode | null = null;
    if (dirOpt !== undefined) {
      baseDir = abs(c, dirOpt);
      try {
        const n = vfs.lookup(baseDir, c.user, true);
        if (n.kind !== 'dir') throw new FsErr('ENOTDIR');
        if (!vfs.can(n, c.user, 'x')) throw new FsErr('EACCES');
        baseNode = n;
      } catch (e) {
        c.err(`tar: ${dirOpt}: Cannot open: ${errMsg(e)}\ntar: Error is not recoverable: exiting now\n`);
        return 2;
      }
    } else {
      const n = vfs.tryGet(baseDir, true);
      baseNode = n && n.kind === 'dir' ? n : null;
    }

    if (mode === 'c') {
      if (!files.length) {
        c.err("tar: Cowardly refusing to create an empty archive\nTry 'tar --help' or 'tar --usage' for more information.\n");
        return 2;
      }
      const { arch, ok, total } = buildArchive(c, baseDir, files, verbose, 'tar');
      const gz = flags.has('z') || (flags.has('a') && /\.(tgz|gz)$/.test(file));
      const bz = flags.has('j') || (flags.has('a') && /\.(tbz2?|bz2)$/.test(file));
      const rawSize = Math.ceil((total + 512 * (1 + archiveEntries(arch).length)) / 10240) * 10240;
      try {
        const node = vfs.writeFile(abs(c, file), c.user, gz ? 'gzip compressed data\n' : bz ? 'bzip2 compressed data\n' : 'POSIX tar archive\n');
        node.archive = arch;
        node.size = gz || bz ? Math.max(45, Math.round(rawSize * 0.31)) : rawSize;
      } catch (e) {
        c.err(`tar: ${file}: Cannot open: ${errMsg(e)}\ntar: Error is not recoverable: exiting now\n`);
        return 2;
      }
      if (!ok) {
        c.err('tar: Exiting with failure status due to previous errors\n');
        return 2;
      }
      return 0;
    }

    const opened = openArchive(c, file, 'tar');
    if (opened === null) return 2;
    if (opened === 'notarchive') {
      c.err('tar: This does not look like a tar archive\ntar: Exiting with failure status due to previous errors\n');
      return 2;
    }
    const { arch } = opened;
    if (mode === 't') {
      const out: string[] = [];
      for (const [rel, spec] of archiveEntries(arch)) {
        if (!matchesMember(rel, files)) continue;
        if (verbose) {
          const isDir = rel.endsWith('/');
          const owner = specOwner(spec);
          const grp = typeof spec === 'string' ? owner : spec.group ?? owner;
          out.push(
            `${modeString(isDir ? 'dir' : 'file', specMode(spec))} ${owner}/${grp} ${padL(specSize(spec), 9)} ${isoDate(opened.node.mtime)} ${hhmm(opened.node.mtime)} ${rel}`,
          );
        } else out.push(rel);
      }
      if (out.length) c.out(out.join('\n') + '\n');
      return 0;
    }
    // extract
    if (baseNode && !vfs.can(baseNode, c.user, 'x')) baseNode = null;
    const ok = extractInto(c, baseNode, arch, '', { verbose, members: files, toStdout: flags.has('O'), keep: flags.has('k'), style: 'tar' });
    if (!ok) {
      c.err('tar: Exiting with failure status due to previous errors\n');
      return 2;
    }
    return 0;
  },
};

const unzip: CmdDef = {
  fn: (c) => {
    const p = getopt(c, { flags: 'lqonvt', args: 'd' });
    if (!p) return 10;
    if (!p.rest.length) {
      c.out('UnZip 6.00 of 20 April 2009, by Debian. Original by Info-ZIP.\n\nUsage: unzip [-Z] [-opts[modifiers]] file[.zip] [list] [-x xlist] [-d exdir]\n');
      return 0;
    }
    const vfs = c.sh.vfs;
    let file = p.rest[0];
    const members = p.rest.slice(1);
    if (!vfs.tryGet(abs(c, file), true) && vfs.tryGet(abs(c, file + '.zip'), true)) file = file + '.zip';
    let node: VNode;
    try {
      node = vfs.lookup(abs(c, file), c.user, true);
      if (node.kind !== 'file') throw new FsErr('ENOENT');
      if (!vfs.can(node, c.user, 'r')) throw new FsErr('EACCES');
    } catch (e) {
      if (e instanceof FsErr && e.errno === 'EACCES') c.err(`unzip:  cannot find or open ${file}, ${file}.zip or ${file}.ZIP.\n`);
      else c.err(`unzip:  cannot find or open ${p.rest[0]}, ${p.rest[0]}.zip or ${p.rest[0]}.ZIP.\n`);
      return 9;
    }
    c.out(`Archive:  ${file}\n`);
    if (!node.archive) {
      c.err(
        '  End-of-central-directory signature not found.  Either this file is not\n  a zipfile, or it constitutes one disk of a multi-part archive.  In the\n  latter case the central directory and zipfile comment will be found on\n  the last disk(s) of this archive.\n',
      );
      return 9;
    }
    const arch = node.archive;
    if (p.o.l || p.o.v || p.o.t) {
      const ents = archiveEntries(arch).filter(([rel]) => matchesMember(rel, members));
      const lines = ['  Length      Date    Time    Name', '---------  ---------- -----   ----'];
      let total = 0;
      for (const [rel, spec] of ents) {
        const sz = rel.endsWith('/') ? 0 : specSize(spec);
        total += sz;
        lines.push(`${padL(sz, 9)}  ${isoDate(node.mtime)} ${hhmm(node.mtime)}   ${rel}`);
      }
      lines.push('---------                     -------');
      lines.push(`${padL(total, 9)}                     ${ents.length} file${ents.length === 1 ? '' : 's'}`);
      c.out(lines.join('\n') + '\n');
      return 0;
    }
    let dir: DirNode | null = null;
    const dest = typeof p.o.d === 'string' ? abs(c, p.o.d) : c.cwd;
    try {
      let n = vfs.tryGet(dest, true);
      if (!n && typeof p.o.d === 'string') {
        // unzip creates the extraction directory
        const parts = dest.split('/').filter(Boolean);
        let cur = '';
        for (const part of parts) {
          cur = joinPath(cur || '/', part);
          if (!vfs.tryGet(cur, true)) vfs.mkdir(cur, c.user);
        }
        if (!p.o.q) c.out(`   creating: ${p.o.d.replace(/\/?$/, '/')}\n`);
        n = vfs.tryGet(dest, true);
      }
      if (!n || n.kind !== 'dir') throw new FsErr('ENOTDIR');
      dir = n;
    } catch (e) {
      c.err(`checkdir:  cannot create extraction directory: ${p.o.d}\n           ${errMsg(e)}\n`);
      return 3;
    }
    const ok = extractInto(c, dir, arch, '', { verbose: !p.o.q, members, toStdout: false, keep: !!p.o.n, style: 'unzip' });
    return ok ? 0 : 50;
  },
};

const zip: CmdDef = {
  fn: (c) => {
    const p = getopt(c, { flags: 'rqv9' });
    if (!p) return 16;
    if (p.rest.length < 2) {
      c.err('zip error: Nothing to do! (' + (p.rest[0] ?? 'zip') + ')\n');
      return 12;
    }
    let file = p.rest[0];
    if (!/\.zip$/i.test(basename(file))) file += '.zip';
    const ops = p.rest.slice(1);
    const vfs = c.sh.vfs;
    if (!p.o.r) {
      for (const op of ops) {
        const n = vfs.tryGet(abs(c, op), true);
        if (n && n.kind === 'dir' && n.children.size) {
          // without -r only the directory entry itself is stored
        }
      }
    }
    const { arch, total } = buildArchive(c, c.cwd, ops, !p.o.q, 'zip');
    if (!Object.keys(arch).length) {
      c.err('zip error: Nothing to do! (' + file + ')\n');
      return 12;
    }
    try {
      const node = vfs.writeFile(abs(c, file), c.user, 'Zip archive data\n');
      node.archive = arch;
      node.size = Math.max(22, Math.round(total * 0.42) + 120);
    } catch (e) {
      c.err(`zip I/O error: ${errMsg(e)}\nzip error: Could not create output file (${file})\n`);
      return 15;
    }
    return 0;
  },
};

function gzipLike(decompress: boolean): CmdDef {
  return {
    fn: (c) => {
      const p = getopt(c, { flags: 'dkvfcl9', long: { decompress: 'd', keep: 'k', verbose: 'v', force: 'f', stdout: 'c' } });
      if (!p) return 1;
      const prog = decompress ? 'gunzip' : 'gzip';
      const dec = decompress || !!p.o.d;
      if (!p.rest.length) {
        c.err(`${prog}: compressed data not written to a terminal. Use -f to force compression.\nFor help, type: ${prog} -h\n`);
        return 1;
      }
      const vfs = c.sh.vfs;
      let code = 0;
      for (const f of p.rest) {
        let n: VNode;
        try {
          n = vfs.lookup(abs(c, f), c.user, false);
        } catch (e) {
          c.err(`${prog}: ${f}: ${errMsg(e)}\n`);
          code = 1;
          continue;
        }
        if (n.kind === 'dir') {
          c.err(`${prog}: ${f} is a directory -- ignored\n`);
          code = 2;
          continue;
        }
        if (n.kind !== 'file') continue;
        let target: string;
        if (dec) {
          if (/\.tgz$/.test(f)) target = f.replace(/\.tgz$/, '.tar');
          else if (/\.gz$/.test(f)) target = f.slice(0, -3);
          else {
            c.err(`${prog}: ${f}: unknown suffix -- ignored\n`);
            code = 2;
            continue;
          }
        } else {
          if (/\.(gz|tgz)$/.test(f)) {
            c.err(`gzip: ${f} already has .gz suffix -- unchanged\n`);
            code = 2;
            continue;
          }
          target = f + '.gz';
        }
        if (vfs.tryGet(abs(c, target), false) && !p.o.f) {
          c.err(`${prog}: ${target} already exists;\tnot overwritten\n`);
          code = 2;
          continue;
        }
        if (!vfs.can(n, c.user, 'r')) {
          c.err(`${prog}: ${f}: Permission denied\n`);
          code = 1;
          continue;
        }
        try {
          const { dir, name } = vfs.parentDir(abs(c, target), c.user);
          if (!vfs.can(dir, c.user, 'w')) throw new FsErr('EACCES');
          if (!p.o.k && !vfs.canRemoveFrom(n.parent!, n, c.user)) throw new FsErr('EACCES');
          const before = vfs.nodeSize(n);
          const copy = vfs.cloneNode(n, c.user) as FileNode;
          copy.mode = n.mode;
          if (dec) {
            delete copy.size;
            if (n.archive && n.size !== undefined) copy.size = Math.round(n.size / 0.31);
          } else copy.size = Math.max(30, Math.round(before * 0.35));
          const old = dir.children.get(name);
          if (old) vfs.detach(old);
          vfs.attach(dir, name, copy);
          if (!p.o.k) vfs.detach(n);
          if (p.o.v) c.err(`${f}:\t ${dec ? '65.0' : '65.0'}% -- ${p.o.k ? 'created' : 'replaced with'} ${target}\n`);
        } catch (e) {
          c.err(`${prog}: ${target}: ${errMsg(e)}\n`);
          code = 1;
        }
      }
      return code;
    },
  };
}

export const archiveCommands: Record<string, CmdDef> = {
  tar,
  unzip,
  zip,
  gzip: gzipLike(false),
  gunzip: gzipLike(true),
};

export { q as quote };
