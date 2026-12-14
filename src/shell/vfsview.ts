import type { FileSpec, StatInfo, VfsView } from './types';
import type { ShellHost } from './host';

export type ViewHost = Pick<ShellHost, 'vfs' | 'cwdPath' | 'home' | 'user'>;

/** Game-facing filesystem helpers (root access, no permission checks). */
export function makeView(sh: ViewHost): VfsView {
  const vfs = sh.vfs;
  const resolve = (p: string, cwd?: string) => vfs.norm(p, cwd ?? sh.cwdPath, sh.home);
  return {
    resolve,
    exists: (p) => vfs.tryGet(resolve(p)) !== null,
    isDir: (p) => vfs.tryGet(resolve(p))?.kind === 'dir',
    isFile: (p) => vfs.tryGet(resolve(p))?.kind === 'file',
    readFile: (p) => {
      const n = vfs.tryGet(resolve(p));
      return n && n.kind === 'file' ? n.content : null;
    },
    stat: (p): StatInfo | null => {
      const n = vfs.tryGet(resolve(p));
      if (!n || n.kind === 'link') return null;
      return { type: n.kind, mode: n.mode, owner: n.owner, group: n.group, size: vfs.nodeSize(n) };
    },
    list: (p) => {
      const n = vfs.tryGet(resolve(p));
      return n && n.kind === 'dir' ? [...n.children.keys()].sort() : [];
    },
    writeFile: (p: string, content: string, spec?: Partial<FileSpec>) => {
      const path = resolve(p);
      const parts = path.split('/').filter(Boolean);
      let dir = vfs.root;
      for (const part of parts.slice(0, -1)) {
        let ch = dir.children.get(part);
        if (!ch || ch.kind !== 'dir') {
          if (ch) vfs.detach(ch);
          ch = vfs.newDir(part, spec?.owner ?? sh.user, 0o755, dir);
          vfs.attach(dir, part, ch);
        }
        dir = ch;
      }
      const name = parts[parts.length - 1];
      if (!name) return;
      let f = dir.children.get(name);
      if (!f || f.kind !== 'file') {
        if (f) vfs.detach(f);
        f = vfs.newFile(name, spec?.owner ?? sh.user, content, spec?.mode ?? 0o644, dir);
        dir.children.set(name, f);
      }
      f.content = content;
      delete f.size;
      if (spec?.mode !== undefined) f.mode = spec.mode;
      if (spec?.owner !== undefined) f.owner = spec.owner;
      f.group = spec?.group ?? (spec?.owner !== undefined ? spec.owner : f.group);
      if (spec?.program !== undefined) f.program = spec.program;
      if (spec?.archive !== undefined) f.archive = JSON.parse(JSON.stringify(spec.archive));
      if (spec?.follow !== undefined) f.follow = spec.follow.slice();
      if (spec?.size !== undefined) f.size = spec.size;
      vfs.touchChanged(f);
    },
    remove: (p) => {
      const n = vfs.tryGet(resolve(p), false);
      if (n && n.parent) vfs.detach(n);
    },
  };
}
