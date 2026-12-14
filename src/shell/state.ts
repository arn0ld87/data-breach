import type { DiskSpec, Proc, ProcSpec, ShellOptions, ShellSnapshot } from './types';
import type { ShellHost } from './host';
import type { DirNode } from './vfs';
import { Vfs } from './vfs';
import { basename } from './util';

/** Game clock start: Mar 14 2088, 04:41:00 UTC. */
export const BASE_TIME = Date.UTC(2088, 2, 14, 4, 41, 0);
export const HIST_CAP = 200;

/** The state fields set up, restored and serialized here. */
export type StateHost = Pick<ShellHost, 'vfs' | 'user' | 'home' | 'hostname' | 'env' | 'procs' | 'disks' | 'cwdPath' | 'oldpwd' | 'hist' | 'lastCode'>;

/** Normalize a user-supplied home path to an absolute one. */
export function normAbs(p: string): string {
  const parts = p.split('/').filter((x) => x && x !== '.');
  return '/' + parts.join('/');
}

export function toProc(p: ProcSpec): Proc {
  const first = p.command.trim().split(/\s+/)[0] ?? '';
  const name = basename(first.replace(/^\[(.*)\]$/, '$1')) || first;
  const cpu = p.cpu ?? 0;
  return {
    pid: p.pid,
    user: p.user,
    command: p.command,
    name,
    cpu,
    mem: p.mem ?? 0,
    tty: p.tty ?? '?',
    stat: p.stat ?? (cpu > 50 ? 'R' : 'S'),
    ignoresTerm: !!p.ignoresTerm,
    protected: !!p.protected,
  };
}

const DEFAULT_DISKS: DiskSpec[] = [
  { filesystem: '/dev/sda1', sizeKb: 41_943_040, usedKb: 15_728_640, mount: '/' },
  { filesystem: 'tmpfs', sizeKb: 2_097_152, usedKb: 1_024, mount: '/tmp' },
];

// ------------------------------------------------------------ setup

export function initState(st: StateHost, o: ShellOptions): void {
  const vfs = st.vfs;
  const silent = vfs.onChange;
  vfs.onChange = () => {};
  vfs.loadSpec(vfs.root, o.fs ?? {}, st.user);
  ensureDir(vfs, '/dev', 'root', 0o755);
  const dev = vfs.tryGet('/dev') as DirNode;
  if (!dev.children.has('null')) {
    const n = vfs.newFile('null', 'root', '', 0o666, dev);
    n.dev = 'null';
    dev.children.set('null', n);
  }
  if (!vfs.tryGet('/tmp')) ensureDir(vfs, '/tmp', 'root', 0o1777);
  if (!vfs.tryGet('/root')) ensureDir(vfs, '/root', 'root', 0o700);
  // home: parents root-owned, home owned by user
  const parts = st.home.split('/').filter(Boolean);
  let cur = '';
  parts.forEach((part, i) => {
    cur += '/' + part;
    if (!vfs.tryGet(cur)) ensureDir(vfs, cur, i === parts.length - 1 ? st.user : 'root', 0o755);
  });
  vfs.onChange = silent;
  st.env = {
    HOME: st.home,
    USER: st.user,
    LOGNAME: st.user,
    SHELL: '/bin/bash',
    PATH: '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin',
    PWD: st.home,
    HOSTNAME: st.hostname,
    TERM: 'xterm-256color',
    LANG: 'C.UTF-8',
    ...(o.env ?? {}),
  };
  st.procs = (o.processes ?? []).map(toProc);
  st.disks = (o.disks ?? DEFAULT_DISKS).map((d) => ({ ...d }));
  st.cwdPath = st.home;
}

function ensureDir(vfs: Vfs, path: string, owner: string, mode: number): void {
  const idx = path.lastIndexOf('/');
  const parent = vfs.tryGet(idx <= 0 ? '/' : path.slice(0, idx)) as DirNode;
  const name = path.slice(idx + 1);
  const d = vfs.newDir(name, owner, mode, parent);
  parent.children.set(name, d);
}

export function loadSnapshot(st: StateHost, s: ShellSnapshot, o: ShellOptions): void {
  if (!s || typeof s !== 'object') throw new Error('bad snapshot');
  const fsj = s.fs as Record<string, unknown> | undefined;
  if (!fsj || typeof fsj !== 'object' || fsj.type !== 'dir') throw new Error('bad snapshot fs');
  const root = st.vfs.fromJson(fsj, '', null);
  if (root.kind !== 'dir') throw new Error('bad root');
  st.vfs.root = root;
  const str = (v: unknown, d: string) => (typeof v === 'string' ? v : d);
  const env = s.env && typeof s.env === 'object' ? (s.env as Record<string, unknown>) : {};
  st.env = {};
  for (const [k, v] of Object.entries(env)) if (typeof v === 'string') st.env[k] = v;
  st.hist = Array.isArray(s.history) ? (s.history as unknown[]).filter((x): x is string => typeof x === 'string').slice(-HIST_CAP) : [];
  const procs = Array.isArray(s.processes) ? (s.processes as unknown[]) : [];
  st.procs = procs
    .filter((p): p is Record<string, unknown> => !!p && typeof p === 'object' && typeof (p as Proc).pid === 'number' && typeof (p as Proc).command === 'string')
    .map((p) => {
      const base = toProc({ pid: p.pid as number, user: str(p.user, 'root'), command: p.command as string });
      return {
        ...base,
        name: str(p.name, base.name),
        cpu: typeof p.cpu === 'number' ? p.cpu : 0,
        mem: typeof p.mem === 'number' ? p.mem : 0,
        tty: str(p.tty, '?'),
        stat: str(p.stat, 'S'),
        ignoresTerm: !!p.ignoresTerm,
        protected: !!p.protected,
      };
    });
  const disks = Array.isArray(s.disks) ? (s.disks as DiskSpec[]) : o.disks ?? DEFAULT_DISKS;
  st.disks = disks.filter((d) => d && typeof d.mount === 'string').map((d) => ({ ...d }));
  const cwd = str(s.cwd, st.home);
  const cn = st.vfs.tryGet(cwd);
  st.cwdPath = cn && cn.kind === 'dir' ? cwd : st.vfs.tryGet(st.home) ? st.home : '/';
  st.oldpwd = typeof s.oldpwd === 'string' ? s.oldpwd : null;
  st.lastCode = typeof s.lastCode === 'number' ? s.lastCode : 0;
}

export function serializeState(st: StateHost): ShellSnapshot {
  return JSON.parse(
    JSON.stringify({
      version: 1,
      fs: st.vfs.toJson(),
      cwd: st.cwdPath,
      oldpwd: st.oldpwd,
      history: st.hist.slice(-HIST_CAP),
      env: st.env,
      processes: st.procs,
      disks: st.disks,
      lastCode: st.lastCode,
    }),
  ) as ShellSnapshot;
}
