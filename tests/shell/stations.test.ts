import { describe, expect, it } from 'vitest';
import { createShell } from '../../src/shell/index.ts';
import type { CommandRecord, ExecResult, KillRecord, ProgramRecord, Shell } from '../../src/shell/index.ts';
import type { ExecContext, Station } from '../../src/game/types.ts';
import { station1 } from '../../src/game/station1.ts';
import { station2 } from '../../src/game/station2.ts';
import { station3 } from '../../src/game/station3.ts';

function collect(shell: Shell, raw: string, run: () => ExecResult): ExecContext {
  const records: CommandRecord[] = [];
  const kills: KillRecord[] = [];
  const programs: ProgramRecord[] = [];
  const offs = [
    shell.on('command', (r) => records.push(r)),
    shell.on('kill', (k) => kills.push(k)),
    shell.on('program', (p) => programs.push(p)),
  ];
  const result = run();
  offs.forEach((o) => o());
  return { shell, raw, result, records, kills, programs };
}

function playStation(station: Station): void {
  const shell = createShell(station.shellOptions());
  const done = new Set<string>();
  station.setup(shell, { isStepDone: (id) => done.has(id), say: () => {} });
  for (const step of station.steps) {
    const hint = step.hints[2].replace(/^Tippe:\s*/, '');
    let ctx: ExecContext;
    if (step.id === 's3-sudo') {
      const cmd = 'sudo kill -9 7421';
      const first = collect(shell, cmd, () => shell.exec(cmd));
      expect(first.result.prompt?.kind, 'sudo must prompt').toBe('password');
      ctx = collect(shell, cmd, () => shell.answerPrompt('kernel09'));
    } else {
      ctx = collect(shell, hint, () => shell.exec(hint));
    }
    expect(step.check(ctx), `${step.id}: "${hint}" -> ${ctx.result.output}`).toBe(true);
    done.add(step.id);
    step.onDone?.(shell);
  }
}

describe('station walkthroughs (hints[2] solve every step)', () => {
  it('station 1', () => playStation(station1));
  it('station 2', () => playStation(station2));
  it('station 3', () => playStation(station3));
});

/** Runs one line; answers a sudo password prompt the way a player would. */
function runLine(shell: Shell, line: string): ExecContext {
  const first = collect(shell, line, () => shell.exec(line));
  if (first.result.prompt?.kind !== 'password') return first;
  const answered = collect(shell, line, () => shell.answerPrompt('kernel09'));
  return { ...answered, records: [...first.records, ...answered.records] };
}

/** Fresh station, solved with the hints up to (not including) `stepId`. */
function arriveAt(station: Station, stepId: string): { shell: Shell; check: (ctx: ExecContext) => boolean } {
  const shell = createShell(station.shellOptions());
  const done = new Set<string>();
  station.setup(shell, { isStepDone: (id) => done.has(id), say: () => {} });
  for (const step of station.steps) {
    if (step.id === stepId) return { shell, check: step.check };
    runLine(shell, step.id === 's3-sudo' ? 'sudo kill -9 7421' : step.hints[2].replace(/^Tippe:\s*/, ''));
    done.add(step.id);
    step.onDone?.(shell);
  }
  throw new Error(`unknown step ${stepId}`);
}

/** True if one of the lines (typed in order) satisfies the step. */
function solves(station: Station, stepId: string, lines: string[]): { ok: boolean; output: string } {
  const { shell, check } = arriveAt(station, stepId);
  let output = '';
  for (const line of lines) {
    const ctx = runLine(shell, line);
    output += ctx.result.output;
    if (check(ctx)) return { ok: true, output };
  }
  return { ok: false, output };
}

const ACCEPTED: [Station, string, string[]][] = [
  // station 1: other flags, relative paths, other tools
  [station1, 's1-pwd', ['echo $PWD']],
  [station1, 's1-ls', ['ls -la']],
  [station1, 's1-ls', ['dir']],
  [station1, 's1-ls', ['tree']],
  [station1, 's1-ls', ['echo *']],
  [station1, 's1-cat', ['head -n 3 README.txt']],
  [station1, 's1-cat', ['cat ~/README.txt']],
  [station1, 's1-cd', ['cd /srv', 'cd storage']],
  [station1, 's1-hidden', ['ls -A maintenance']],
  [station1, 's1-hidden', ['ls -al /srv/storage/maintenance']],
  [station1, 's1-hidden', ['find maintenance -name ".*"']],
  [station1, 's1-hidden', ['cat maintenance/.access_code']],
  [station1, 's1-code', ['grep . maintenance/.access_code']],
  [station1, 's1-code', ['head -n 1 /srv/storage/maintenance/.access_code']],
  [station1, 's1-mkdir', ['mkdir -p /srv/airlock/config']],
  [station1, 's1-mkdir', ['cd /srv/airlock', 'mkdir config']],
  [station1, 's1-cp', ['cd /srv/airlock/config', 'cp /opt/backup/airlock.conf.bak .']],
  [station1, 's1-cp', ['cp /opt/backup/airlock.conf.bak /srv/airlock/config/airlock.conf']],
  [station1, 's1-mv', ['cd /srv/airlock/config', 'mv airlock.conf.bak airlock.conf']],
  [station1, 's1-mv', ['cp /srv/airlock/config/airlock.conf.bak /srv/airlock/config/airlock.conf']],
  // station 2
  [station2, 's2-grep', ['cat /var/log/security/auth.log | grep KEYFRAG_A']],
  [station2, 's2-grep', ['grep -n KEYFRAG_A /var/log/security/auth.log']],
  [station2, 's2-find', ['find /usr -name "*.frag"']],
  [station2, 's2-find', ['find / -type f -name beta.frag 2>/dev/null']],
  [station2, 's2-find', ['grep -r KEYFRAG_B /usr']],
  [station2, 's2-fragb', ['grep KEYFRAG /usr/share/misc/.cache/beta.frag']],
  [station2, 's2-pipe', ['grep -rh KEYFRAG_C /var/log | tail -1']],
  [station2, 's2-pipe', ['grep -r KEYFRAG_C /var/log > /tmp/c.txt', 'tail -n 1 /tmp/c.txt']],
  [station2, 's2-head', ['cat /opt/vault/repair_shutters.sh']],
  [station2, 's2-head', ['head -n 3 /opt/vault/repair_shutters.sh']],
  [station2, 's2-chmod', ['chmod 755 /opt/vault/repair_shutters.sh']],
  [station2, 's2-chmod', ['chmod u+x /opt/vault/repair_shutters.sh']],
  [station2, 's2-chmod', ['cd /opt/vault', 'chmod a+x repair_shutters.sh']],
  [station2, 's2-run', ['cd /opt/vault', './repair_shutters.sh']],
  [station2, 's2-run', ['bash /opt/vault/repair_shutters.sh']],
  // station 3
  [station3, 's3-tailf', ['tail -n 5 -f /var/log/reactor.log']],
  [station3, 's3-tailf', ['tail --follow /var/log/reactor.log']],
  [station3, 's3-ps', ['ps -ef']],
  [station3, 's3-ps', ['ps aux | grep rogue']],
  [station3, 's3-ps', ['pgrep -l rogue_daemon']],
  [station3, 's3-ps', ['top']],
  [station3, 's3-kill', ['kill -KILL 6660']],
  [station3, 's3-kill', ['killall -9 rogue_daemon']],
  [station3, 's3-kill', ['pkill -9 rogue_daemon']],
  [station3, 's3-sudo', ['sudo killall -9 heat_miner']],
  [station3, 's3-df', ['df']],
  [station3, 's3-df', ['df -h /var']],
  [station3, 's3-du', ['du -h /var/crash']],
  [station3, 's3-du', ['ls -lh /var/crash']],
  [station3, 's3-du', ['find /var -name "*.core"']],
  [station3, 's3-rm', ['sudo rm -f /var/crash/rogue_daemon.core']],
  [station3, 's3-wc', ['wc -l < /backup/MANIFEST.txt']],
  [station3, 's3-wc', ['cat /backup/MANIFEST.txt | wc -l']],
  [station3, 's3-wc', ['grep -c "" /backup/MANIFEST.txt']],
  [station3, 's3-tar', ['cd /opt/reactor', 'tar -xzf /backup/core_backup.tar.gz']],
  [station3, 's3-tar', ['tar xzf /backup/core_backup.tar.gz -C /opt/reactor']],
  [station3, 's3-restart', ['sudo systemctl restart reactor.service']],
];

const REJECTED: [Station, string, string[]][] = [
  [station1, 's1-hidden', ['ls maintenance']], // hidden file not shown
  [station1, 's1-code', ['ls -la maintenance']], // file seen, not read
  [station1, 's1-mv', ['touch /srv/airlock/config/airlock.conf']], // empty config does not power the bridge
  [station2, 's2-grep', ['cat /var/log/security/auth.log']], // hundreds of lines, nothing filtered
  [station2, 's2-pipe', ['grep -r KEYFRAG_C /var/log']], // six matches, newest not isolated
  [station2, 's2-chmod', ['ls -l /opt/vault/repair_shutters.sh']],
  [station2, 's2-run', ['./repair_shutters.sh']], // wrong directory
  [station3, 's3-kill', ['kill 6660']], // the daemon ignores SIGTERM
  [station3, 's3-sudo', ['kill -9 7421']], // root process, no sudo
  [station3, 's3-wc', ['cat /backup/MANIFEST.txt']],
  [station3, 's3-rm', ['rm /var/crash/rogue_daemon.core']], // not permitted without sudo
  [station3, 's3-restart', ['systemctl restart reactor']],
];

describe('equivalent solutions are accepted', () => {
  it.each(ACCEPTED.map((c) => [`${c[1]}: ${c[2].join(' ; ')}`, ...c] as const))('%s', (_title, station, stepId, lines) => {
    const r = solves(station, stepId, lines);
    expect(r.ok, `${stepId}: ${lines.join(' ; ')} -> ${r.output.slice(0, 300)}`).toBe(true);
  });
});

describe('wrong or incomplete attempts are not accepted', () => {
  it.each(REJECTED.map((c) => [`${c[1]}: ${c[2].join(' ; ')}`, ...c] as const))('%s', (_title, station, stepId, lines) => {
    const r = solves(station, stepId, lines);
    expect(r.ok, `${stepId}: ${lines.join(' ; ')} must not solve the step`).toBe(false);
  });
});
