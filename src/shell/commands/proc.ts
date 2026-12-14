import type { CmdCtx, CmdDef } from '../ctx';
import { getopt } from '../ctx';
import type { Proc } from '../types';
import { hash, hhmm, hhmmss, padL, padR } from '../util';

export const SIGNALS: Record<string, number> = {
  HUP: 1, INT: 2, QUIT: 3, ILL: 4, TRAP: 5, ABRT: 6, BUS: 7, FPE: 8, KILL: 9, USR1: 10, SEGV: 11, USR2: 12,
  PIPE: 13, ALRM: 14, TERM: 15, STKFLT: 16, CHLD: 17, CONT: 18, STOP: 19, TSTP: 20, TTIN: 21, TTOU: 22,
};

const SIGNAME: Record<number, string> = Object.fromEntries(Object.entries(SIGNALS).map(([k, v]) => [v, k]));

export function parseSignal(s: string): number | null {
  if (/^\d+$/.test(s)) {
    const n = parseInt(s, 10);
    return n >= 0 && n <= 64 ? n : null;
  }
  const up = s.toUpperCase().replace(/^SIG/, '');
  return SIGNALS[up] ?? null;
}

export const MEM_TOTAL_KB = 16_303_104;

/** Display row for ps/top: real processes plus the session's own bash. */
interface Row extends Proc {
  vsz: number;
  rss: number;
  start: string;
  timeSec: number;
  ppid: number;
}

function rowOf(c: CmdCtx, p: Proc): Row {
  const h = hash(String(p.pid) + p.command);
  const rss = p.mem > 0 ? Math.round((p.mem / 100) * MEM_TOTAL_KB) : 900 + (h % 9000);
  const vsz = rss * 2 + 8000 + (h % 150000);
  const timeSec = Math.round(p.cpu * 47) + (h % 5);
  const ppid = p.pid === 1 || p.pid === 2 ? 0 : p.command.startsWith('[') ? 2 : p.tty !== '?' ? c.sh.shellPid : 1;
  return { ...p, vsz, rss, start: p.tty === '?' ? '03:12' : hhmm(c.sh.startTime), timeSec, ppid };
}

function rows(c: CmdCtx, includePs: string | null): Row[] {
  const list: Row[] = c.sh.procs.map((p) => rowOf(c, p));
  list.push(rowOf(c, c.sh.bashProc()));
  if (includePs !== null) {
    const pid = c.sh.nextTransientPid();
    list.push({ ...rowOf(c, { pid, user: c.user, command: includePs, name: includePs.split(' ')[0], cpu: 0, mem: 0.1, tty: 'pts/0', stat: 'R+', ignoresTerm: false, protected: false }), timeSec: 0 });
  }
  return list.sort((a, b) => a.pid - b.pid);
}

function t8(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function tShort(sec: number): string {
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}

const PS_USAGE =
  "error: unsupported option (BSD syntax)\n\nUsage:\n ps [options]\n\n Try 'ps --help <simple|list|output|threads|misc|all>'\n  or 'ps --help <s|l|o|t|m|a>'\n for additional help text.\n\nFor more details see ps(1).\n";

const ps: CmdDef = {
  fn: (c) => {
    let all = false;
    let withTty = false;
    let ownAll = false;
    let fmt: 'short' | 'user' | 'full' = 'short';
    let users: string[] | null = null;
    let pids: number[] | null = null;
    let names: string[] | null = null;
    const args = c.args;
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (/^-?[auxwe]+$/.test(a) && !a.startsWith('-') || a === '-aux' || a === '-axu') {
        const s = a.replace(/^-/, '');
        if (s.includes('a') && s.includes('x')) all = true;
        else if (s.includes('a')) withTty = true;
        else if (s.includes('x')) ownAll = true;
        if (s.includes('u')) fmt = 'user';
        continue;
      }
      if (/^-[eAfFlj]+$/.test(a)) {
        if (/[eA]/.test(a)) all = true;
        if (/[fF]/.test(a)) fmt = 'full';
        continue;
      }
      if (a === '-u' || a === '-U' || a === 'U' || a === '--user') {
        const v = args[++i];
        if (v === undefined) {
          c.err('error: list of users must follow -u\n');
          return 1;
        }
        users = v.split(',');
        continue;
      }
      if (a === '-p' || a === 'p' || a === '--pid') {
        const v = args[++i];
        if (v === undefined) {
          c.err('error: list of process IDs must follow -p\n');
          return 1;
        }
        pids = v.split(',').map((x) => parseInt(x, 10));
        continue;
      }
      if (a === '-C') {
        const v = args[++i];
        if (v === undefined) {
          c.err('error: list of command names must follow -C\n');
          return 1;
        }
        names = v.split(',');
        continue;
      }
      c.err(PS_USAGE);
      return 1;
    }
    const psCmd = ['ps', ...args].join(' ');
    let list = rows(c, fmt === 'short' ? 'ps' : psCmd);
    if (users) list = list.filter((r) => users!.includes(r.user));
    else if (pids) list = list.filter((r) => pids!.includes(r.pid));
    else if (names) list = list.filter((r) => names!.includes(r.name));
    else if (all) {
      /* everything */
    } else if (withTty) list = list.filter((r) => r.tty !== '?');
    else if (ownAll) list = list.filter((r) => r.user === c.sh.user);
    else list = list.filter((r) => r.tty === 'pts/0' && r.user === c.sh.user);
    const out: string[] = [];
    if (fmt === 'user') {
      out.push('USER         PID %CPU %MEM    VSZ   RSS TTY      STAT START   TIME COMMAND');
      for (const r of list) {
        out.push(
          `${padR(r.user.length > 8 ? r.user.slice(0, 7) + '+' : r.user, 8)} ${padL(r.pid, 7)} ${padL(r.cpu.toFixed(1), 4)} ${padL(r.mem.toFixed(1), 4)} ${padL(r.vsz, 6)} ${padL(r.rss, 5)} ${padR(r.tty, 8)} ${padR(r.stat, 4)} ${padR(r.start, 5)} ${padL(tShort(r.timeSec), 6)} ${r.command}`,
        );
      }
    } else if (fmt === 'full') {
      out.push('UID          PID    PPID  C STIME TTY          TIME CMD');
      for (const r of list) {
        out.push(
          `${padR(r.user.length > 8 ? r.user.slice(0, 7) + '+' : r.user, 8)} ${padL(r.pid, 7)} ${padL(r.ppid, 7)} ${padL(Math.min(99, Math.round(r.cpu)), 2)} ${padR(r.start, 5)} ${padR(r.tty, 8)} ${t8(r.timeSec)} ${r.command}`,
        );
      }
    } else {
      out.push('    PID TTY          TIME CMD');
      for (const r of list) out.push(`${padL(r.pid, 7)} ${padR(r.tty, 8)} ${t8(r.timeSec)} ${r.name}`);
    }
    c.out(out.join('\n') + '\n');
    return 0;
  },
};

const top: CmdDef = {
  fn: (c) => {
    const p = getopt(c, { flags: 'bc', args: 'nduop' });
    if (!p) return 1;
    const list = rows(c, null).sort((a, b) => b.cpu - a.cpu || a.pid - b.pid);
    const now = c.sh.now();
    const running = list.filter((r) => r.stat.startsWith('R')).length;
    const cpuSum = Math.min(100, list.reduce((a, r) => a + r.cpu, 0) / 4);
    const memUsed = list.reduce((a, r) => a + r.rss, 0) / 1024 + 1800;
    const total = MEM_TOTAL_KB / 1024;
    const load = (cpuSum / 25).toFixed(2);
    const out = [
      `top - ${hhmmss(now)} up 3 days,  1:29,  1 user,  load average: ${load}, ${(Number(load) * 0.84).toFixed(2)}, ${(Number(load) * 0.69).toFixed(2)}`,
      `Tasks: ${padL(list.length, 3)} total, ${padL(running, 3)} running, ${padL(list.length - running, 3)} sleeping,   0 stopped,   0 zombie`,
      `%Cpu(s): ${padL(cpuSum.toFixed(1), 4)} us,  2.1 sy,  0.0 ni, ${padL(Math.max(0, 100 - cpuSum - 2.4).toFixed(1), 4)} id,  0.2 wa,  0.0 hi,  0.1 si,  0.0 st`,
      `MiB Mem : ${padL(total.toFixed(1), 8)} total, ${padL((total - memUsed - 3100).toFixed(1), 8)} free, ${padL(memUsed.toFixed(1), 8)} used, ${padL('3100.0', 8)} buff/cache`,
      `MiB Swap: ${padL('2048.0', 8)} total, ${padL('2048.0', 8)} free, ${padL('0.0', 8)} used. ${padL((total - memUsed).toFixed(1), 8)} avail Mem`,
      '',
      '    PID USER      PR  NI    VIRT    RES    SHR S  %CPU  %MEM     TIME+ COMMAND',
    ];
    for (const r of list) {
      const tplus = `${Math.floor(r.timeSec / 60)}:${String(r.timeSec % 60).padStart(2, '0')}.${String(r.pid % 100).padStart(2, '0')}`;
      out.push(
        `${padL(r.pid, 7)} ${padR(r.user.length > 8 ? r.user.slice(0, 7) + '+' : r.user, 8)}  20   0 ${padL(r.vsz, 7)} ${padL(r.rss, 6)} ${padL(Math.round(r.rss / 3), 6)} ${r.stat[0]} ${padL(r.cpu.toFixed(1), 5)} ${padL(r.mem.toFixed(1), 5)} ${padL(tplus, 9)} ${p.o.c ? r.command : r.name}`,
      );
    }
    c.out(out.join('\n') + '\n');
    return 0;
  },
};

// ---------------------------------------------------------------- kill family

type KillResult = 'ok' | 'nosuch' | 'perm';

function deliver(c: CmdCtx, pid: number, sig: number): KillResult {
  const sh = c.sh;
  if (pid === sh.shellPid) return 'ok';
  const p = sh.procs.find((x) => x.pid === pid);
  if (!p) return 'nosuch';
  if (p.protected || (!c.root && p.user !== c.user)) return 'perm';
  if (sig === 0) return 'ok';
  if (sig === SIGNALS.STOP || sig === SIGNALS.TSTP) {
    p.stat = 'T';
    return 'ok';
  }
  if (sig === SIGNALS.CONT) {
    p.stat = p.cpu > 50 ? 'R' : 'S';
    return 'ok';
  }
  if (sig === SIGNALS.CHLD) return 'ok';
  if (p.ignoresTerm && sig !== SIGNALS.KILL) return 'ok';
  sh.terminate(p, sig);
  return 'ok';
}

function signalList(): string {
  const names = Object.entries(SIGNALS).sort((a, b) => a[1] - b[1]);
  const cells = names.map(([n, v]) => `${padL(v, 2)}) SIG${padR(n, 7)}`);
  const lines: string[] = [];
  for (let i = 0; i < cells.length; i += 5) lines.push(cells.slice(i, i + 5).join('\t').trimEnd());
  return lines.join('\n') + '\n';
}

const kill: CmdDef = {
  builtin: true,
  fn: (c) => {
    const pre = c.env.sudo ? 'kill: ' : 'bash: kill: ';
    const args = c.args;
    let sig = SIGNALS.TERM;
    let i = 0;
    const usage = () => {
      c.err(`${pre.startsWith('bash') ? 'kill: ' : ''}usage: kill [-s sigspec | -n signum | -sigspec] pid | jobspec ... or kill -l [sigspec]\n`);
      return 2;
    };
    if (!args.length) return usage();
    if (args[0] === '-l' || args[0] === '-L' || args[0] === '--list') {
      if (args[1] !== undefined) {
        const n = parseInt(args[1], 10);
        if (!isNaN(n)) {
          const name = SIGNAME[n > 128 ? n - 128 : n];
          if (!name) {
            c.err(`${pre}${args[1]}: invalid signal specification\n`);
            return 1;
          }
          c.out(name + '\n');
          return 0;
        }
        const v = parseSignal(args[1]);
        if (v === null) {
          c.err(`${pre}${args[1]}: invalid signal specification\n`);
          return 1;
        }
        c.out(v + '\n');
        return 0;
      }
      c.out(signalList());
      return 0;
    }
    if (args[0] === '-s' || args[0] === '-n') {
      if (args[1] === undefined) {
        c.err(`${pre}${args[0]}: option requires an argument\n`);
        return usage();
      }
      const v = parseSignal(args[1]);
      if (v === null) {
        c.err(`${pre}${args[1]}: invalid signal specification\n`);
        return 1;
      }
      sig = v;
      i = 2;
    } else if (args[0].startsWith('-') && args[0] !== '-' && !/^--$/.test(args[0])) {
      const v = parseSignal(args[0].slice(1));
      if (v === null) {
        c.err(`${pre}${args[0].slice(1)}: invalid signal specification\n`);
        return 1;
      }
      sig = v;
      i = 1;
    }
    if (args[i] === '--') i++;
    const targets = args.slice(i);
    if (!targets.length) return usage();
    let code = 0;
    for (const t of targets) {
      if (t.startsWith('%')) {
        c.err(`${pre}${t}: no such job\n`);
        code = 1;
        continue;
      }
      if (!/^-?\d+$/.test(t)) {
        c.err(`${pre}${t}: arguments must be process or job IDs\n`);
        code = 1;
        continue;
      }
      const pid = parseInt(t, 10);
      const r = deliver(c, pid, sig);
      if (r === 'nosuch') {
        c.err(`${pre}(${pid}) - No such process\n`);
        code = 1;
      } else if (r === 'perm') {
        c.err(`${pre}(${pid}) - Operation not permitted\n`);
        code = 1;
      }
    }
    return code;
  },
};

function parseSigArg(a: string): number | null | undefined {
  if (!a.startsWith('-') || a.length < 2) return undefined;
  const v = parseSignal(a.slice(1));
  return v;
}

const killall: CmdDef = {
  fn: (c) => {
    let sig = SIGNALS.TERM;
    let verbose = false;
    let quiet = false;
    let user: string | null = null;
    let exact = true;
    const names: string[] = [];
    for (let i = 0; i < c.args.length; i++) {
      const a = c.args[i];
      if (a === '-v' || a === '--verbose') verbose = true;
      else if (a === '-q' || a === '--quiet') quiet = true;
      else if (a === '-e' || a === '--exact') exact = true;
      else if (a === '-u' || a === '--user') user = c.args[++i] ?? null;
      else if (a === '-s' || a === '--signal') {
        const v = parseSignal(c.args[++i] ?? '');
        if (v === null) {
          c.err(`killall: ${c.args[i]}: unknown signal; killall -l lists signals.\n`);
          return 1;
        }
        sig = v;
      } else if (a === '-l') {
        c.out(Object.keys(SIGNALS).join(' ') + '\n');
        return 0;
      } else if (a.startsWith('-')) {
        const v = parseSigArg(a);
        if (v === null || v === undefined) {
          c.err(`killall: ${a.slice(1)}: unknown signal; killall -l lists signals.\n`);
          return 1;
        }
        sig = v;
      } else names.push(a);
    }
    void exact;
    if (!names.length && !user) {
      c.err('Usage: killall [OPTION]... [--] NAME...\n');
      return 1;
    }
    let code = 0;
    for (const n of names.length ? names : ['']) {
      const matches = c.sh.procs.filter((p) => (n === '' || p.name === n) && (!user || p.user === user));
      if (!matches.length) {
        if (!quiet) c.err(`${n || user}: no process found\n`);
        code = 1;
        continue;
      }
      for (const p of matches.slice()) {
        const r = deliver(c, p.pid, sig);
        if (r === 'perm') {
          if (!quiet) c.err(`${p.name}(${p.pid}): Operation not permitted\n`);
          code = 1;
        } else if (verbose) c.out(`Killed ${p.name}(${p.pid}) with signal ${sig}\n`);
      }
    }
    return code;
  },
};

interface PMatch {
  pattern: RegExp | null;
  full: boolean;
  user: string | null;
  sig: number;
  list: boolean;
  listFull: boolean;
  count: boolean;
  newest: boolean;
  oldest: boolean;
}

function parsePgrep(c: CmdCtx, isKill: boolean): PMatch | null {
  const m: PMatch = { pattern: null, full: false, user: null, sig: SIGNALS.TERM, list: false, listFull: false, count: false, newest: false, oldest: false };
  let exact = false;
  let pat: string | null = null;
  for (let i = 0; i < c.args.length; i++) {
    const a = c.args[i];
    if (a === '-f' || a === '--full') m.full = true;
    else if (a === '-x' || a === '--exact') exact = true;
    else if (a === '-u' || a === '-U' || a === '--euid') m.user = c.args[++i] ?? null;
    else if (a === '-l' || a === '--list-name') m.list = true;
    else if (a === '-a' || a === '--list-full') m.listFull = true;
    else if (a === '-c' || a === '--count') m.count = true;
    else if (a === '-n' || a === '--newest') m.newest = true;
    else if (a === '-o' || a === '--oldest') m.oldest = true;
    else if (a === '-i') exact = exact;
    else if (isKill && (a === '-s' || a === '--signal')) {
      const v = parseSignal(c.args[++i] ?? '');
      if (v === null) {
        c.err(`${c.name}: Unknown signal "${c.args[i]}".\n`);
        return null;
      }
      m.sig = v;
    } else if (a.startsWith('-') && a.length > 1) {
      const v = isKill ? parseSigArg(a) : null;
      if (v === null || v === undefined) {
        c.err(`${c.name}: invalid option -- '${a.slice(1)}'\nUsage:\n ${c.name} [options] <pattern>\n`);
        return null;
      }
      m.sig = v;
    } else if (pat === null) pat = a;
    else {
      c.err(`${c.name}: only one pattern can be provided\nTry \`${c.name} --help' for more information.\n`);
      return null;
    }
  }
  if (pat === null && !m.user) {
    c.err(`${c.name}: no matching criteria specified\nTry \`${c.name} --help' for more information.\n`);
    return null;
  }
  if (pat !== null) {
    try {
      m.pattern = new RegExp(exact ? `^(?:${pat})$` : pat);
    } catch {
      c.err(`${c.name}: invalid regular expression\n`);
      return null;
    }
  }
  return m;
}

function pmatches(c: CmdCtx, m: PMatch, includeBash: boolean): Proc[] {
  const list = includeBash ? [...c.sh.procs, c.sh.bashProc()] : c.sh.procs.slice();
  let res = list.filter((p) => (!m.pattern || m.pattern.test(m.full ? p.command : p.name)) && (!m.user || p.user === m.user));
  res.sort((a, b) => a.pid - b.pid);
  if (m.newest) res = res.slice(-1);
  if (m.oldest) res = res.slice(0, 1);
  return res;
}

const pgrep: CmdDef = {
  fn: (c) => {
    const m = parsePgrep(c, false);
    if (!m) return 2;
    const res = pmatches(c, m, true);
    if (m.count) c.out(res.length + '\n');
    else if (res.length) c.out(res.map((p) => (m.listFull ? `${p.pid} ${p.command}` : m.list ? `${p.pid} ${p.name}` : String(p.pid))).join('\n') + '\n');
    return res.length ? 0 : 1;
  },
};

const pkill: CmdDef = {
  fn: (c) => {
    const m = parsePgrep(c, true);
    if (!m) return 2;
    const res = pmatches(c, m, false);
    let any = false;
    for (const p of res) {
      const r = deliver(c, p.pid, m.sig);
      if (r === 'perm') c.err(`pkill: killing pid ${p.pid} failed: Operation not permitted\n`);
      else any = true;
    }
    if (m.count) c.out(res.length + '\n');
    return any ? 0 : res.length ? 3 : 1;
  },
};

export const procCommands: Record<string, CmdDef> = { ps, top, kill, killall, pkill, pgrep };
