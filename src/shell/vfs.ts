import type { FsSpec } from './types';
import { FsErr, byteLen, hash, joinPath } from './util';

interface NodeBase {
  name: string;
  mode: number;
  owner: string;
  group: string;
  mtime: number;
  parent: DirNode | null;
}

export interface FileNode extends NodeBase {
  kind: 'file';
  content: string;
  program?: string;
  archive?: Record<string, FsSpec | string>;
  follow?: string[];
  size?: number;
  /** Character device (only /dev/null style sinks). */
  dev?: 'null';
}

export interface DirNode extends NodeBase {
  kind: 'dir';
  children: Map<string, VNode>;
}

export interface LinkNode extends NodeBase {
  kind: 'link';
  target: string;
}

export type VNode = FileNode | DirNode | LinkNode;
export type Perm = 'r' | 'w' | 'x';

export const UMASK = 0o022;

/** JSON form of a node (used by serialize/restore). */
export type NodeJson = Record<string, unknown>;

export class Vfs {
  root: DirNode;

  constructor(
    public readonly defaultUser: string,
    public readonly clock: () => number,
    public onChange: (path: string) => void = () => {},
  ) {
    this.root = this.newDir('', 'root', 0o755);
  }

  newDir(name: string, owner: string, mode = 0o755, parent: DirNode | null = null): DirNode {
    return { kind: 'dir', name, mode, owner, group: owner, mtime: this.clock(), parent, children: new Map() };
  }

  newFile(name: string, owner: string, content = '', mode = 0o644, parent: DirNode | null = null): FileNode {
    return { kind: 'file', name, mode, owner, group: owner, mtime: this.clock(), parent, content };
  }

  // ---------- spec loading ----------

  /** Build nodes from a spec into dir. Defaults: owner = defOwner. */
  loadSpec(dir: DirNode, children: Record<string, FsSpec | string>, defOwner: string, aged = true): void {
    for (const [name, spec] of Object.entries(children)) {
      if (!name || name === '.' || name === '..') continue;
      // allow nested "a/b" keys
      if (name.includes('/')) {
        const parts = name.split('/').filter(Boolean);
        let d = dir;
        for (const p of parts.slice(0, -1)) {
          let c = d.children.get(p);
          if (!c || c.kind !== 'dir') {
            c = this.newDir(p, defOwner, 0o755, d);
            d.children.set(p, c);
          }
          d = c;
        }
        this.loadSpec(d, { [parts[parts.length - 1]]: spec }, defOwner, aged);
        continue;
      }
      const node = this.specToNode(name, spec, dir, defOwner, aged);
      const existing = dir.children.get(name);
      if (existing && existing.kind === 'dir' && node.kind === 'dir') {
        // merge
        for (const [k, v] of node.children) {
          v.parent = existing;
          existing.children.set(k, v);
        }
        existing.mode = node.mode;
        existing.owner = node.owner;
        existing.group = node.group;
      } else dir.children.set(name, node);
    }
  }

  specToNode(name: string, spec: FsSpec | string, parent: DirNode, defOwner: string, aged = true): VNode {
    const path = joinPath(this.pathOf(parent), name);
    const mtime = aged ? this.clock() - 3600_000 - (hash(path) % (9 * 24 * 3600)) * 1000 : this.clock();
    if (typeof spec === 'string') {
      const f = this.newFile(name, defOwner, spec, 0o644, parent);
      f.mtime = mtime;
      return f;
    }
    if (spec.type === 'dir') {
      const owner = spec.owner ?? defOwner;
      const d = this.newDir(name, owner, spec.mode ?? 0o755, parent);
      d.group = spec.group ?? owner;
      d.mtime = mtime;
      if (spec.children) this.loadSpec(d, spec.children, defOwner, aged);
      return d;
    }
    const owner = spec.owner ?? defOwner;
    const f = this.newFile(name, owner, spec.content ?? '', spec.mode ?? 0o644, parent);
    f.group = spec.group ?? owner;
    f.mtime = mtime;
    if (spec.program !== undefined) f.program = spec.program;
    if (spec.archive !== undefined) f.archive = clone(spec.archive);
    if (spec.follow !== undefined) f.follow = spec.follow.slice();
    if (spec.size !== undefined) f.size = spec.size;
    return f;
  }

  /** Convert a node back into an FsSpec (used by tar -c). */
  nodeToSpec(node: VNode): FsSpec | string {
    if (node.kind === 'dir') {
      const children: Record<string, FsSpec | string> = {};
      for (const [k, v] of node.children) children[k] = this.nodeToSpec(v);
      return { type: 'dir', mode: node.mode, children };
    }
    if (node.kind === 'link') return { content: '', mode: 0o777 };
    const s: Record<string, unknown> = { content: node.content, mode: node.mode };
    if (node.program !== undefined) s.program = node.program;
    if (node.archive !== undefined) s.archive = clone(node.archive);
    if (node.follow !== undefined) s.follow = node.follow.slice();
    if (node.size !== undefined) s.size = node.size;
    return s as FsSpec;
  }

  // ---------- paths ----------

  /** Lexically normalize to an absolute path. */
  norm(path: string, cwd: string, home?: string): string {
    let p = path;
    if (home !== undefined && (p === '~' || p.startsWith('~/'))) p = home + p.slice(1);
    if (!p.startsWith('/')) p = (cwd === '/' ? '' : cwd) + '/' + p;
    const out: string[] = [];
    for (const part of p.split('/')) {
      if (part === '' || part === '.') continue;
      if (part === '..') out.pop();
      else out.push(part);
    }
    return '/' + out.join('/');
  }

  pathOf(node: VNode): string {
    const parts: string[] = [];
    let n: VNode | null = node;
    while (n && n.parent) {
      parts.unshift(n.name);
      n = n.parent;
    }
    return '/' + parts.join('/');
  }

  // ---------- permissions ----------

  can(node: VNode, user: string | null, perm: Perm): boolean {
    if (user === null) return true;
    if (user === 'root') {
      if (perm === 'x' && node.kind === 'file') return (node.mode & 0o111) !== 0;
      return true;
    }
    const bit = perm === 'r' ? 4 : perm === 'w' ? 2 : 1;
    const shift = node.owner === user ? 6 : node.group === user ? 3 : 0;
    return ((node.mode >> shift) & bit) !== 0;
  }

  /** May user delete/rename child inside parent? */
  canRemoveFrom(parent: DirNode, child: VNode, user: string | null): boolean {
    if (user === null || user === 'root') return true;
    if (!this.can(parent, user, 'w') || !this.can(parent, user, 'x')) return false;
    if (parent.mode & 0o1000 && child.owner !== user && parent.owner !== user) return false;
    return true;
  }

  // ---------- lookup ----------

  /**
   * Resolve an absolute normalized path. user = null skips permission checks.
   * follow: whether to follow a symlink in the last component.
   */
  lookup(abs: string, user: string | null, follow = true, depth = 0): VNode {
    if (depth > 8) throw new FsErr('ELOOP');
    const parts = abs.split('/').filter(Boolean);
    let node: VNode = this.root;
    let curPath = '/';
    for (let i = 0; i < parts.length; i++) {
      if (node.kind !== 'dir') throw new FsErr('ENOTDIR');
      if (!this.can(node, user, 'x')) throw new FsErr('EACCES');
      const child: VNode | undefined = node.children.get(parts[i]);
      if (!child) throw new FsErr('ENOENT');
      const isLast = i === parts.length - 1;
      if (child.kind === 'link' && (!isLast || follow)) {
        node = this.lookup(this.norm(child.target, curPath), user, true, depth + 1);
      } else node = child;
      curPath = joinPath(curPath, parts[i]);
    }
    return node;
  }

  tryGet(abs: string, follow = true): VNode | null {
    try {
      return this.lookup(abs, null, follow);
    } catch {
      return null;
    }
  }

  /** Look up the parent directory of abs (with search permission checks). */
  parentDir(abs: string, user: string | null): { dir: DirNode; name: string } {
    const idx = abs.lastIndexOf('/');
    const parentPath = idx <= 0 ? '/' : abs.slice(0, idx);
    const name = abs.slice(idx + 1);
    const p = this.lookup(parentPath, user, true);
    if (p.kind !== 'dir') throw new FsErr('ENOTDIR');
    if (!this.can(p, user, 'x')) throw new FsErr('EACCES');
    return { dir: p, name };
  }

  nodeSize(n: VNode): number {
    if (n.kind === 'dir') return 4096;
    if (n.kind === 'link') return n.target.length;
    if (n.dev) return 0;
    return n.size ?? byteLen(n.content);
  }

  // ---------- mutation helpers (permission checked) ----------

  touchChanged(node: VNode): void {
    node.mtime = this.clock();
    this.onChange(this.pathOf(node));
  }

  /** Create or overwrite a regular file. */
  writeFile(abs: string, user: string | null, content: string, append = false, owner?: string): FileNode {
    let existing: VNode | null = null;
    try {
      existing = this.lookup(abs, user, true);
    } catch (e) {
      if (!(e instanceof FsErr) || e.errno !== 'ENOENT') throw e;
    }
    if (existing) {
      if (existing.kind === 'dir') throw new FsErr('EISDIR');
      if (existing.kind === 'link') throw new FsErr('ENOENT');
      if (!this.can(existing, user, 'w')) throw new FsErr('EACCES');
      if (existing.dev) return existing;
      existing.content = append ? existing.content + content : content;
      delete existing.size;
      delete existing.archive;
      this.touchChanged(existing);
      return existing;
    }
    const { dir, name } = this.parentDir(abs, user);
    if (!this.can(dir, user, 'w')) throw new FsErr('EACCES');
    const own = owner ?? (user ?? this.defaultUser);
    const f = this.newFile(name, own, content, 0o666 & ~UMASK, dir);
    dir.children.set(name, f);
    this.touchChanged(f);
    dir.mtime = this.clock();
    return f;
  }

  readFile(abs: string, user: string | null): string {
    const n = this.lookup(abs, user, true);
    if (n.kind === 'dir') throw new FsErr('EISDIR');
    if (n.kind === 'link') throw new FsErr('ENOENT');
    if (!this.can(n, user, 'r')) throw new FsErr('EACCES');
    if (n.dev) return '';
    return n.content;
  }

  mkdir(abs: string, user: string | null, owner?: string): DirNode {
    const { dir, name } = this.parentDir(abs, user);
    if (dir.children.has(name)) throw new FsErr('EEXIST');
    if (!this.can(dir, user, 'w')) throw new FsErr('EACCES');
    const d = this.newDir(name, owner ?? user ?? this.defaultUser, 0o777 & ~UMASK, dir);
    dir.children.set(name, d);
    dir.mtime = this.clock();
    this.onChange(abs);
    return d;
  }

  /** Remove a node from its parent (no permission check). */
  detach(node: VNode): void {
    const p = node.parent;
    if (!p) return;
    const path = this.pathOf(node);
    p.children.delete(node.name);
    p.mtime = this.clock();
    node.parent = null;
    this.onChange(path);
  }

  attach(dir: DirNode, name: string, node: VNode): void {
    node.name = name;
    node.parent = dir;
    dir.children.set(name, node);
    dir.mtime = this.clock();
    this.onChange(this.pathOf(node));
  }

  /** Deep copy of a node (new owner = owner param when given). */
  cloneNode(node: VNode, owner?: string): VNode {
    if (node.kind === 'dir') {
      const d: DirNode = { ...node, parent: null, children: new Map(), mtime: this.clock() };
      if (owner) {
        d.owner = owner;
        d.group = owner;
      }
      for (const [k, v] of node.children) {
        const c = this.cloneNode(v, owner);
        c.parent = d;
        d.children.set(k, c);
      }
      return d;
    }
    if (node.kind === 'link') return { ...node, parent: null };
    const f: FileNode = { ...node, parent: null, mtime: this.clock() };
    if (f.archive) f.archive = clone(f.archive);
    if (f.follow) f.follow = f.follow.slice();
    if (owner) {
      f.owner = owner;
      f.group = owner;
    }
    f.mode &= 0o777;
    return f;
  }

  // ---------- serialization ----------

  toJson(node: VNode = this.root): NodeJson {
    const base = { mode: node.mode, owner: node.owner, group: node.group, mtime: node.mtime };
    if (node.kind === 'dir') {
      const children: Record<string, NodeJson> = {};
      for (const [k, v] of node.children) children[k] = this.toJson(v);
      return { type: 'dir', ...base, children };
    }
    if (node.kind === 'link') return { type: 'link', ...base, target: node.target };
    const o: NodeJson = { type: 'file', ...base, content: node.content };
    if (node.program !== undefined) o.program = node.program;
    if (node.archive !== undefined) o.archive = clone(node.archive);
    if (node.follow !== undefined) o.follow = node.follow.slice();
    if (node.size !== undefined) o.size = node.size;
    if (node.dev !== undefined) o.dev = node.dev;
    return o;
  }

  fromJson(j: NodeJson, name: string, parent: DirNode | null): VNode {
    const str = (v: unknown, d: string) => (typeof v === 'string' ? v : d);
    const num = (v: unknown, d: number) => (typeof v === 'number' && isFinite(v) ? v : d);
    const owner = str(j.owner, 'root');
    const base = {
      name,
      mode: num(j.mode, 0o644),
      owner,
      group: str(j.group, owner),
      mtime: num(j.mtime, this.clock()),
      parent,
    };
    if (j.type === 'dir') {
      const d: DirNode = { kind: 'dir', ...base, children: new Map() };
      const ch = j.children;
      if (ch && typeof ch === 'object') {
        for (const [k, v] of Object.entries(ch as Record<string, NodeJson>)) {
          if (!v || typeof v !== 'object') throw new Error('bad node');
          d.children.set(k, this.fromJson(v, k, d));
        }
      }
      return d;
    }
    if (j.type === 'link') return { kind: 'link', ...base, target: str(j.target, '/') };
    if (j.type !== 'file') throw new Error('bad node type');
    const f: FileNode = { kind: 'file', ...base, content: str(j.content, '') };
    if (typeof j.program === 'string') f.program = j.program;
    if (j.archive && typeof j.archive === 'object') f.archive = clone(j.archive as Record<string, FsSpec | string>);
    if (Array.isArray(j.follow)) f.follow = (j.follow as unknown[]).map(String);
    if (typeof j.size === 'number') f.size = j.size;
    if (j.dev === 'null') f.dev = 'null';
    return f;
  }
}

export function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

/** Iterate archive spec entries as [relativePath, spec] pairs in order (dirs before contents). */
export function archiveEntries(arch: Record<string, FsSpec | string>, prefix = ''): Array<[string, FsSpec | string]> {
  const out: Array<[string, FsSpec | string]> = [];
  for (const [name, spec] of Object.entries(arch)) {
    const p = prefix + name.replace(/^\/+/, '');
    if (typeof spec !== 'string' && spec.type === 'dir') {
      out.push([p + '/', spec]);
      if (spec.children) out.push(...archiveEntries(spec.children, p + '/'));
    } else out.push([p, spec]);
  }
  return out;
}

export function specSize(spec: FsSpec | string): number {
  if (typeof spec === 'string') return byteLen(spec);
  if (spec.type === 'dir') return 0;
  return spec.size ?? byteLen(spec.content ?? '');
}
