import type { CmdCtx, CmdDef } from '../ctx';
import { abs, getopt } from '../ctx';
import type { DiskSpec } from '../types';
import type { VNode } from '../vfs';
import { DAYS, MONTHS, cq, errMsg, hhmm, hhmmss, humanSize, isoDate, p2, padL, padR, q } from '../util';
import { MEM_TOTAL_KB } from './proc';

// ---------------------------------------------------------------- df / du / free / uptime

function diskFor(disks: DiskSpec[], path: string): DiskSpec | undefined {
  let best: DiskSpec | undefined;
  for (const d of disks) {
    const m = d.mount.replace(/\/+$/, '') || '/';
    if (path === m || path.startsWith(m === '/' ? '/' : m + '/')) {
      if (!best || m.length > best.mount.length) best = d;
    }
  }
  return best;
}

const df: CmdDef = {
  fn: (c) => {
    const p = getopt(c, { flags: 'hHkaTlP', long: { 'human-readable': 'h', si: 'H', all: 'a', 'print-type': 'T', local: 'l', portability: 'P' } });
    if (!p) return 1;
    const disks = c.sh.disks;
    let list: DiskSpec[] = disks;
    let code = 0;
    if (p.rest.length) {
      list = [];
      for (const f of p.rest) {
        try {
          c.sh.vfs.lookup(abs(c, f), c.user, true);
        } catch (e) {
          c.err(`df: ${f}: ${errMsg(e)}\n`);
          code = 1;
          continue;
        }
        const d = diskFor(disks, abs(c, f));
        if (d && !list.includes(d)) list.push(d);
      }
    }
    const human = !!(p.o.h || p.o.H);
    const rows = list.map((d) => {
      const used = Math.min(d.usedKb, d.sizeKb);
      const avail = Math.max(0, d.sizeKb - used);
      const pct = d.sizeKb === 0 ? '-' : `${Math.ceil((used / (used + avail || 1)) * 100)}%`;
      const f = (kb: number) => (human ? (kb === 0 ? '0' : humanSize(kb * 1024)) : String(kb));
      const r = [d.filesystem, f(d.sizeKb), f(used), f(avail), pct, d.mount];
      if (p.o.T) r.splice(1, 0, d.filesystem === 'tmpfs' ? 'tmpfs' : 'ext4');
      return r;
    });
    const header = human ? ['Filesystem', 'Size', 'Used', 'Avail', 'Use%', 'Mounted on'] : ['Filesystem', '1K-blocks', 'Used', 'Available', 'Use%', 'Mounted on'];
    if (p.o.T) header.splice(1, 0, 'Type');
    if (!rows.length && code) return code;
    const all = [header, ...rows];
    const n = header.length;
    const mins = human ? [14, 5, 5, 5, 4, 0] : [14, 9, 8, 9, 4, 0];
    if (p.o.T) mins.splice(1, 0, 5);
    const w = header.map((_, i) => Math.max(mins[i] ?? 0, ...all.map((r) => r[i].length)));
    const lines = all.map((r) =>
      r
        .map((cell, i) => {
          if (i === n - 1) return cell;
          if (i === 0 || (p.o.T && i === 1)) return padR(cell, w[i]);
          return padL(cell, w[i]);
        })
        .join(' '),
    );
    c.out(lines.join('\n') + '\n');
    return code;
  },
};

function duSizeK(c: CmdCtx, n: VNode): number {
  if (n.kind === 'dir') return 4;
  if (n.kind === 'link') return 0;
  if (n.dev) return 0;
  return Math.ceil(c.sh.vfs.nodeSize(n) / 4096) * 4;
}

const du: CmdDef = {
  fn: (c) => {
    const p = getopt(c, {
      flags: 'shakcmbx',
      args: 'd',
      long: { summarize: 's', 'human-readable': 'h', all: 'a', total: 'c', 'max-depth=': 'd', 'apparent-size': 'A' },
    });
    if (!p) return 1;
    const maxDepth = p.o.s ? 0 : p.o.d !== undefined ? parseInt(String(p.o.d), 10) : Infinity;
    if (isNaN(maxDepth)) {
      c.err(`du: invalid maximum depth ${q(String(p.o.d))}\n`);
      return 1;
    }
    const fmt = (k: number) => (p.o.h ? (k === 0 ? '0' : humanSize(k * 1024)) : p.o.m ? String(Math.ceil(k / 1024)) : String(k));
    const ops = p.rest.length ? p.rest : ['.'];
    const out: string[] = [];
    let code = 0;
    let grand = 0;
    const vfs = c.sh.vfs;
    const walk = (n: VNode, disp: string, depth: number): number => {
      if (n.kind !== 'dir') {
        const k = duSizeK(c, n);
        if ((p.o.a && depth <= maxDepth) || depth === 0) out.push(`${fmt(k)}\t${disp}`);
        return k;
      }
      let total = 4;
      if (!vfs.can(n, c.user, 'r') || !vfs.can(n, c.user, 'x')) {
        c.err(`du: cannot read directory ${q(disp)}: Permission denied\n`);
        code = 1;
      } else {
        const kids = [...n.children.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1));
        for (const [name, ch] of kids) total += walk(ch, disp === '/' ? '/' + name : disp.replace(/\/+$/, '') + '/' + name, depth + 1);
      }
      if (depth <= maxDepth) out.push(`${fmt(total)}\t${disp}`);
      return total;
    };
    for (const op of ops) {
      let n: VNode;
      try {
        n = vfs.lookup(abs(c, op), c.user, true);
      } catch (e) {
        c.err(`du: cannot access ${q(op)}: ${errMsg(e)}\n`);
        code = 1;
        continue;
      }
      grand += walk(n, op, 0);
    }
    if (p.o.c) out.push(`${fmt(grand)}\ttotal`);
    if (out.length) c.out(out.join('\n') + '\n');
    return code;
  },
};

const free: CmdDef = {
  fn: (c) => {
    const p = getopt(c, { flags: 'hmgkbtw', long: { human: 'h', mega: 'm', giga: 'g', kilo: 'k', total: 't' } });
    if (!p) return 1;
    const total = MEM_TOTAL_KB;
    const used = Math.round(c.sh.procs.reduce((a, pr) => a + (pr.mem / 100) * total, 0)) + 1_212_416;
    const buff = 3_174_400;
    const shared = 125_440;
    const freeKb = Math.max(0, total - used - buff);
    const avail = Math.max(0, total - used);
    const swap = 2_097_148;
    const f = (k: number) => {
      if (p.o.h) {
        if (k === 0) return '0B';
        const units = ['Ki', 'Mi', 'Gi', 'Ti'];
        let v = k;
        let i = 0;
        while (v >= 1024 && i < units.length - 1) {
          v /= 1024;
          i++;
        }
        return (v < 10 ? v.toFixed(1) : String(Math.round(v))) + units[i];
      }
      if (p.o.m) return String(Math.floor(k / 1024));
      if (p.o.g) return String(Math.floor(k / 1048576));
      return String(k);
    };
    const row = (label: string, vals: number[]) => padR(label, 7) + vals.map((v) => padL(f(v), 12)).join('');
    const lines = [
      '               total        used        free      shared  buff/cache   available',
      row('Mem:', [total, used, freeKb, shared, buff, avail]),
      row('Swap:', [swap, 0, swap]),
    ];
    if (p.o.t) lines.push(row('Total:', [total + swap, used, freeKb + swap]));
    c.out(lines.join('\n') + '\n');
    return 0;
  },
};

function loadAvg(c: CmdCtx): string {
  const cpu = c.sh.procs.reduce((a, p) => a + p.cpu, 0) / 100;
  const l1 = Math.max(0.05, cpu);
  return `${l1.toFixed(2)}, ${(l1 * 0.84).toFixed(2)}, ${(l1 * 0.69).toFixed(2)}`;
}

const uptime: CmdDef = {
  fn: (c) => {
    const p = getopt(c, { flags: 'ps', long: { pretty: 'p', since: 's' } });
    if (!p) return 1;
    if (p.o.p) {
      c.out('up 3 days, 1 hour, 29 minutes\n');
      return 0;
    }
    if (p.o.s) {
      c.out('2088-03-11 03:12:00\n');
      return 0;
    }
    c.out(` ${hhmmss(c.sh.now())} up 3 days,  1:29,  1 user,  load average: ${loadAvg(c)}\n`);
    return 0;
  },
};

// ---------------------------------------------------------------- identity / system info

const whoami: CmdDef = {
  fn: (c) => {
    if (c.args.length) {
      c.err(`whoami: extra operand ${q(c.args[0])}\nTry 'whoami --help' for more information.\n`);
      return 1;
    }
    c.out(c.user + '\n');
    return 0;
  },
};

const id: CmdDef = {
  fn: (c) => {
    const p = getopt(c, { flags: 'ugnG', long: { user: 'u', group: 'g', name: 'n', groups: 'G' } });
    if (!p) return 1;
    const who = p.rest[0] ?? c.user;
    if (p.rest[0] && !c.sh.knownUsers().has(who)) {
      c.err(`id: ${q(who)}: no such user\n`);
      return 1;
    }
    const uid = c.sh.uidOf(who);
    const groups = who === 'root' ? [[0, 'root']] : who === c.sh.user ? [[uid, who], [27, 'sudo'], [4, 'adm']] : [[uid, who]];
    if (p.o.u) c.out((p.o.n ? who : String(uid)) + '\n');
    else if (p.o.g) c.out((p.o.n ? who : String(uid)) + '\n');
    else if (p.o.G) c.out(groups.map((g) => (p.o.n ? g[1] : g[0])).join(' ') + '\n');
    else c.out(`uid=${uid}(${who}) gid=${uid}(${who}) groups=${groups.map((g) => `${g[0]}(${g[1]})`).join(',')}\n`);
    return 0;
  },
};

const hostname: CmdDef = {
  fn: (c) => {
    const p = getopt(c, { flags: 'fsiIA', long: { fqdn: 'f', short: 's', 'ip-address': 'i', 'all-ip-addresses': 'I' } });
    if (!p) return 1;
    if (p.rest.length) {
      c.err('hostname: you must be root to change the host name\n');
      return 1;
    }
    if (p.o.i || p.o.I) c.out(`10.9.0.${(c.sh.hashPath(c.sh.hostname) % 200) + 10}\n`);
    else if (p.o.f || p.o.A) c.out(`${c.sh.hostname}.facility09.local\n`);
    else c.out(c.sh.hostname + '\n');
    return 0;
  },
};

const KERNEL = '6.8.0-facility09';

const uname: CmdDef = {
  fn: (c) => {
    const p = getopt(c, {
      flags: 'asnrvmpio',
      long: { all: 'a', 'kernel-name': 's', nodename: 'n', 'kernel-release': 'r', 'kernel-version': 'v', machine: 'm', processor: 'p', 'hardware-platform': 'i', 'operating-system': 'o' },
    });
    if (!p) return 1;
    const vals: Record<string, string> = {
      s: 'Linux',
      n: c.sh.hostname,
      r: KERNEL,
      v: '#1 SMP PREEMPT_DYNAMIC Fri Mar 14 03:12:00 UTC 2088',
      m: 'x86_64',
      p: 'x86_64',
      i: 'x86_64',
      o: 'GNU/Linux',
    };
    const order = ['s', 'n', 'r', 'v', 'm', 'p', 'i', 'o'];
    let keys = order.filter((k) => p.o[k] || p.o.a);
    if (!keys.length) keys = ['s'];
    c.out(keys.map((k) => vals[k]).join(' ') + '\n');
    return 0;
  },
};

const FULL_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const FULL_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function strftime(fmt: string, ms: number): string {
  const d = new Date(ms);
  return fmt.replace(/%([a-zA-Z%])/g, (_, ch: string) => {
    switch (ch) {
      case 'Y': return String(d.getUTCFullYear());
      case 'y': return p2(d.getUTCFullYear() % 100);
      case 'm': return p2(d.getUTCMonth() + 1);
      case 'd': return p2(d.getUTCDate());
      case 'e': return String(d.getUTCDate()).padStart(2, ' ');
      case 'H': return p2(d.getUTCHours());
      case 'M': return p2(d.getUTCMinutes());
      case 'S': return p2(d.getUTCSeconds());
      case 'a': return DAYS[d.getUTCDay()];
      case 'A': return FULL_DAYS[d.getUTCDay()];
      case 'b':
      case 'h': return MONTHS[d.getUTCMonth()];
      case 'B': return FULL_MONTHS[d.getUTCMonth()];
      case 'F': return isoDate(ms);
      case 'T': return hhmmss(ms);
      case 'R': return hhmm(ms);
      case 'D': return `${p2(d.getUTCMonth() + 1)}/${p2(d.getUTCDate())}/${p2(d.getUTCFullYear() % 100)}`;
      case 's': return String(Math.floor(ms / 1000));
      case 'Z': return 'UTC';
      case 'z': return '+0000';
      case 'j': return String(Math.floor((ms - Date.UTC(d.getUTCFullYear(), 0, 1)) / 86400000) + 1).padStart(3, '0');
      case 'u': return String(d.getUTCDay() || 7);
      case 'n': return '\n';
      case 't': return '\t';
      case '%': return '%';
      default: return '%' + ch;
    }
  });
}

const date: CmdDef = {
  fn: (c) => {
    const now = c.sh.now();
    let fmt = '%a %b %e %H:%M:%S %Z %Y';
    for (const a of c.args) {
      if (a.startsWith('+')) fmt = a.slice(1);
      else if (a === '-u' || a === '--utc') continue;
      else if (a === '-I' || a === '--iso-8601') fmt = '%F';
      else if (a === '-R' || a === '--rfc-email') fmt = '%a, %d %b %Y %H:%M:%S +0000';
      else if (a === '-s' || a.startsWith('--set')) {
        c.err('date: cannot set date: Operation not permitted\n');
        return 1;
      } else {
        c.err(`date: invalid date ${cq(a)}\n`);
        return 1;
      }
    }
    c.out(strftime(fmt, now) + '\n');
    return 0;
  },
};

// ---------------------------------------------------------------- env

const env: CmdDef = {
  fn: (c) => {
    if (c.args.length && !c.args[0].includes('=') && !c.args[0].startsWith('-')) {
      return c.sh.runNested(c.args, c);
    }
    const vars = c.sh.env;
    c.out(
      Object.keys(vars)
        .map((k) => `${k}=${vars[k]}`)
        .join('\n') + '\n',
    );
    return 0;
  },
};

const printenv: CmdDef = {
  fn: (c) => {
    const vars = c.sh.env;
    if (!c.args.length) {
      c.out(
        Object.keys(vars)
          .map((k) => `${k}=${vars[k]}`)
          .join('\n') + '\n',
      );
      return 0;
    }
    let code = 0;
    for (const a of c.args) {
      if (vars[a] !== undefined) c.out(vars[a] + '\n');
      else code = 1;
    }
    return code;
  },
};

const exportCmd: CmdDef = {
  builtin: true,
  fn: (c) => {
    const args = c.args.filter((a) => a !== '-p' && a !== '--');
    if (!args.length) {
      const vars = c.sh.env;
      c.out(
        Object.keys(vars)
          .sort()
          .map((k) => `declare -x ${k}="${vars[k].replace(/(["\\$`])/g, '\\$1')}"`)
          .join('\n') + '\n',
      );
      return 0;
    }
    let code = 0;
    for (const a of args) {
      if (a === '-n') continue;
      const m = /^([A-Za-z_][A-Za-z0-9_]*)(?:=(.*))?$/s.exec(a);
      if (!m) {
        c.err(`bash: export: \`${a}': not a valid identifier\n`);
        code = 1;
        continue;
      }
      if (m[2] !== undefined) c.sh.setVar(m[1], m[2]);
      else if (c.sh.env[m[1]] === undefined) c.sh.setVar(m[1], '');
    }
    return code;
  },
};

const unset: CmdDef = {
  builtin: true,
  fn: (c) => {
    for (const a of c.args) {
      if (a === '-v' || a === '-f') continue;
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(a)) {
        c.err(`bash: unset: \`${a}': not a valid identifier\n`);
        return 1;
      }
      c.sh.unsetVar(a);
    }
    return 0;
  },
};

// ---------------------------------------------------------------- which / type / history / misc

const which: CmdDef = {
  fn: (c) => {
    const all = c.args.includes('-a');
    const names = c.args.filter((a) => a !== '-a' && a !== '-s');
    if (!names.length) return 1;
    let code = 0;
    for (const n of names) {
      const loc = c.sh.locate(n);
      if (loc && loc.startsWith('/')) c.out(loc + '\n');
      else code = 1;
      void all;
    }
    return code;
  },
};

const type: CmdDef = {
  builtin: true,
  fn: (c) => {
    const names = c.args.filter((a) => !a.startsWith('-'));
    let code = 0;
    for (const n of names) {
      const loc = c.sh.locate(n, true);
      if (loc === null) {
        c.err(`bash: type: ${n}: not found\n`);
        code = 1;
      } else if (loc === 'builtin') c.out(`${n} is a shell builtin\n`);
      else if (loc === 'keyword') c.out(`${n} is a shell keyword\n`);
      else c.out(`${n} is ${loc}\n`);
    }
    return code;
  },
};

const history: CmdDef = {
  builtin: true,
  fn: (c) => {
    const h = c.sh.hist;
    if (c.args[0] === '-c') {
      h.length = 0;
      return 0;
    }
    let start = 0;
    if (c.args[0] !== undefined) {
      if (!/^\d+$/.test(c.args[0])) {
        c.err(`bash: history: ${c.args[0]}: numeric argument required\n`);
        return 1;
      }
      start = Math.max(0, h.length - parseInt(c.args[0], 10));
    }
    const off = c.sh.histOffset;
    const lines = h.slice(start).map((l, i) => `${padL(off + start + i + 1, 5)}  ${l}`);
    if (lines.length) c.out(lines.join('\n') + '\n');
    return 0;
  },
};

const clear: CmdDef = {
  fn: (c) => {
    c.sh.requestClear();
    return 0;
  },
};

const exit: CmdDef = {
  builtin: true,
  fn: (c) => {
    let code = 0;
    if (c.args[0] !== undefined) {
      if (!/^-?\d+$/.test(c.args[0])) {
        c.err(`bash: exit: ${c.args[0]}: numeric argument required\n`);
        code = 2;
      } else code = ((parseInt(c.args[0], 10) % 256) + 256) % 256;
    }
    if (c.env.depth > 0) {
      c.sh.requestScriptExit(code);
      return code;
    }
    c.out(c.name === 'logout' || c.name === 'exit' ? 'logout\n' : '');
    return code;
  },
};

const trueCmd: CmdDef = { builtin: true, noHelp: true, fn: () => 0 };
const falseCmd: CmdDef = { builtin: true, noHelp: true, fn: () => 1 };

const sleep: CmdDef = {
  fn: (c) => {
    if (!c.args.length) {
      c.err("sleep: missing operand\nTry 'sleep --help' for more information.\n");
      return 1;
    }
    for (const a of c.args) {
      if (!/^\d*\.?\d+[smhd]?$/.test(a)) {
        c.err(`sleep: invalid time interval ${cq(a)}\nTry 'sleep --help' for more information.\n`);
        return 1;
      }
    }
    return 0;
  },
};

const editor: CmdDef = {
  noHelp: true,
  fn: (c) => {
    c.err(
      `${c.name}: interactive editors are not available on this emergency console.\n` +
        `Write files with redirection instead, e.g.:  echo "text" > file   (append with >>)\n`,
    );
    return 1;
  },
};

const su: CmdDef = {
  fn: (c) => {
    c.err('su: interactive root shells are disabled on this emergency console.\nRun single commands as root with: sudo COMMAND\n');
    return 1;
  },
};

export const sysCommands: Record<string, CmdDef> = {
  df,
  du,
  free,
  uptime,
  whoami,
  id,
  hostname,
  uname,
  date,
  env,
  printenv,
  export: exportCmd,
  unset,
  which,
  type,
  history,
  clear,
  exit,
  logout: exit,
  true: trueCmd,
  false: falseCmd,
  sleep,
  nano: editor,
  vi: editor,
  vim: editor,
  emacs: editor,
  pico: editor,
  su,
};
