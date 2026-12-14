import { describe, expect, it } from 'vitest';
import { Harness, STATIONS } from './harness.ts';
import { fakeStorage } from './env.ts';
import { missingFor, solutionOf } from '../../src/game/checks.ts';
import { createShell } from '../../src/shell/index.ts';

const stepIds = (sector: 1 | 2 | 3): string[] => STATIONS[sector - 1].steps.map((s) => s.id);
const fxOf = (sector: 1 | 2 | 3): string[] => STATIONS[sector - 1].steps.flatMap((s) => (s.effects ?? []).map((e) => e.fx));

describe('happy path through the game', () => {
  it('station 1: every step done, effects fired, commands unlocked', async () => {
    const h = Harness.start();
    await h.solveStation(1);
    expect(h.state.done).toEqual(stepIds(1));
    expect(h.state.fx).toEqual(fxOf(1));
    expect([...h.fx]).toEqual(expect.arrayContaining(['S1_POWER_ON', 'S1_AIRLOCK_OPEN']));
    expect(h.state.unlocked).toEqual(expect.arrayContaining(['pwd', 'ls', 'cd', 'cat', 'mkdir', 'cp', 'mv']));
    expect(h.state.current).toBe('s2-grep');
    expect(h.state.won).toBe(false);
  });

  it('station 2: vault and shutters open', async () => {
    const h = Harness.start();
    await h.solveStation(1);
    await h.solveStation(2);
    expect(h.state.done).toEqual([...stepIds(1), ...stepIds(2)]);
    expect([...h.fx]).toEqual(expect.arrayContaining(['S2_VAULT_OPEN', 'S2_SHUTTERS_OPEN']));
    expect(h.state.current).toBe('s3-tailf');
  });

  it('station 3: processes killed, backup restored, reactor stable, game won', async () => {
    const h = Harness.start();
    for (const s of [1, 2, 3] as const) await h.solveStation(s);
    expect(h.state.done).toEqual([...stepIds(1), ...stepIds(2), ...stepIds(3)]);
    expect([...h.fx]).toEqual(expect.arrayContaining(['S3_DRONE_DOWN', 'S3_MINER_DOWN', 'S3_BACKUP_RESTORED', 'S3_REACTOR_STABLE']));
    expect(h.state.fx).toEqual([...fxOf(1), ...fxOf(2), ...fxOf(3)]);
    expect(h.state.current).toBeNull();
    expect(h.state.won).toBe(true);
    expect(h.audioCalls).toContainEqual(['play', 'victory']);
  });

  it('every step explains itself: one "why" line per solved step', async () => {
    const h = Harness.start();
    await h.solveStation(1);
    for (const step of STATIONS[0].steps) expect(h.said, step.id).toContain(step.why);
  });
});

describe('alternative ways through a station', () => {
  it('station 1 with relative paths, other flags and other tools', async () => {
    const h = Harness.start();
    h.enter(1);
    for (const line of [
      'echo $PWD',
      'ls -la',
      'head -n 20 README.txt',
      'cd /srv',
      'cd storage',
      'find . -name ".*"',
      'grep . maintenance/.access_code',
      'cd /srv/airlock',
      'mkdir -p config',
      'cp /opt/backup/airlock.conf.bak config/airlock.conf',
      'airlock open 7391',
    ]) await h.type(line);
    expect(h.state.done).toEqual(stepIds(1));
  });

  it('station 2 without the suggested commands', async () => {
    const h = Harness.start();
    await h.solveStation(1);
    h.enter(2);
    for (const line of [
      'cat /var/log/security/auth.log | grep -n KEYFRAG_A',
      'find /usr -type f -name "*.frag"',
      'grep KEYFRAG /usr/share/misc/.cache/beta.frag',
      'grep -rh KEYFRAG_C /var/log > /tmp/c.txt',
      'tail -n 1 /tmp/c.txt',
      'vault unlock k9x-7qm-t4z',
      'cat /opt/vault/repair_shutters.sh',
      'cd /opt/vault',
      'chmod 755 repair_shutters.sh',
      './repair_shutters.sh',
    ]) await h.type(line);
    expect(h.state.done).toEqual([...stepIds(1), ...stepIds(2)]);
  });

  it('station 3 with killall, pkill and other counting tools', async () => {
    const h = Harness.start();
    await h.solveStation(1);
    await h.solveStation(2);
    h.enter(3);
    for (const line of [
      'tail -n 3 -f /var/log/reactor.log',
      'ps -ef | grep rogue',
      'pkill -9 rogue_daemon',
      'sudo killall -9 heat_miner',
      'df -h /var',
      'ls -lh /var/crash',
      'sudo rm -f /var/crash/rogue_daemon.core',
      'grep -c "" /backup/MANIFEST.txt',
      'cd /opt/reactor',
      'tar xzf /backup/core_backup.tar.gz',
      'sudo systemctl restart reactor.service',
    ]) await h.type(line);
    expect(h.state.won).toBe(true);
  });

  it('a later step solved early is credited as soon as its turn comes', async () => {
    const h = Harness.start();
    h.enter(1);
    await h.type('mkdir -p /srv/airlock/config');
    expect(h.done('s1-mkdir')).toBe(false); // still at "where am I?"
    for (const id of ['s1-pwd', 's1-ls', 's1-cat', 's1-cd', 's1-hidden', 's1-code']) await h.type(solutionOf(STATIONS[0].steps.find((s) => s.id === id)!));
    expect(h.done('s1-mkdir')).toBe(true);
    expect(h.state.current).toBe('s1-cp');
  });

  it('steps of the next station do not count before the player gets there', async () => {
    const h = Harness.start();
    h.enter(1);
    await h.type('pwd');
    expect(h.state.done).toEqual(['s1-pwd']);
    expect(h.state.current).toBe('s1-ls');
  });
});

describe('typical mistakes do not end the game', () => {
  it('wrong folder: a typo in mkdir is not accepted and can be corrected', async () => {
    const h = Harness.start();
    await h.arriveAt('s1-mkdir');
    await h.type('mkdir /srv/airlock/conf');
    await h.type('cp /opt/backup/airlock.conf.bak /srv/airlock/conf/');
    expect(h.done('s1-mkdir')).toBe(false);
    await h.type('mkdir /srv/airlock/config');
    await h.type('mv /srv/airlock/conf/airlock.conf.bak /srv/airlock/config/airlock.conf');
    expect(h.done('s1-mv')).toBe(true);
  });

  it('config deleted before opening the airlock: the door stays shut until it is copied again', async () => {
    const h = Harness.start();
    await h.arriveAt('s1-open');
    await h.type('rm /srv/airlock/config/airlock.conf');
    expect(await h.type('airlock open 7391')).toContain('bridge power offline');
    expect(h.done('s1-open')).toBe(false);
    await h.type('cp /opt/backup/airlock.conf.bak /srv/airlock/config/airlock.conf');
    await h.type('airlock open 7391');
    expect(h.done('s1-open')).toBe(true);
  });

  it('the backup of the airlock config cannot be removed by the operator', async () => {
    const h = Harness.start();
    await h.arriveAt('s1-cp');
    expect(await h.type('rm /opt/backup/airlock.conf.bak')).toContain('Permission denied');
  });

  const SOFTLOCKS: [step: string, destroy: string, lost: string][] = [
    ['s1-hidden', 'rm maintenance/.access_code', '.access_code'],
    ['s1-code', 'rm -rf /srv/storage', '.access_code'],
    ['s2-chmod', 'rm /opt/vault/repair_shutters.sh', 'repair_shutters.sh'],
    ['s2-run', 'mv /opt/vault/repair_shutters.sh /tmp/gone.sh', 'repair_shutters.sh'],
    ['s2-fragb', 'echo -n > /usr/share/misc/.cache/beta.frag', 'beta.frag'],
    ['s3-tailf', 'sudo rm /var/log/reactor.log', 'reactor.log'],
    ['s3-wc', 'sudo rm /backup/MANIFEST.txt', 'MANIFEST.txt'],
    ['s3-tar', 'sudo rm /backup/core_backup.tar.gz', 'core_backup.tar.gz'],
  ];

  it.each(SOFTLOCKS)('%s after "%s": Alex warns, rollback restores, the game can be finished', async (stepId, destroy, lost) => {
    const h = Harness.start();
    await h.arriveAt(stepId);
    const before = h.state.done.slice();
    await h.type(destroy);
    await h.type('true'); // any further line: the warning must not depend on the destructive one
    expect(h.said.some((t) => t.includes(lost) && t.includes('rollback')), `warning names ${lost}`).toBe(true);

    await h.type('rollback');
    expect(h.state.done, 'progress survives the rollback').toEqual(before);
    const sector = STATIONS.find((s) => s.steps.some((x) => x.id === stepId))!.sector;
    for (const step of STATIONS[sector - 1].steps) {
      if (h.done(step.id)) continue;
      await h.type(solutionOf(step));
      expect(h.done(step.id), `${step.id} solvable after rollback`).toBe(true);
    }
    expect(h.state.fx.length, 'no effect fired twice').toBe(new Set(h.state.fx).size);
  });

  it('rollback on an intact station changes nothing about the progress', async () => {
    const h = Harness.start();
    await h.arriveAt('s2-vault');
    const before = h.state;
    await h.type('rollback');
    expect(h.state.done).toEqual(before.done);
    expect(h.state.fx).toEqual(before.fx);
    await h.type('vault unlock K9X-7QM-T4Z');
    expect(h.done('s2-vault')).toBe(true);
  });

  it('every file a step needs exists on a fresh station that is solved up to that step', () => {
    for (const st of STATIONS) {
      const shell = createShell(st.shellOptions());
      const done = new Set<string>();
      st.setup(shell, { isStepDone: (id) => done.has(id), say: () => {} });
      for (const step of st.steps) {
        expect(missingFor(step, shell), step.id).toEqual([]);
        const res = shell.exec(solutionOf(step));
        if (res.prompt) shell.answerPrompt(st.shellOptions().sudoPassword ?? '');
        done.add(step.id);
        step.onDone?.(shell);
      }
    }
  });
});

describe('saving and continuing', () => {
  it('a saved game continues at the same step with the same world effects', async () => {
    const h = Harness.start();
    await h.arriveAt('s2-vault');
    h.game.save();
    const saved = h.state;

    const again = new Harness(); // same storage, new game object
    again.game.continueGame();
    expect(again.state.done).toEqual(saved.done);
    expect(again.state.current).toBe('s2-vault');
    expect([...again.fx]).toEqual(saved.fx);
    again.enter(2);
    await again.type('vault unlock K9X-7QM-T4Z');
    expect(again.done('s2-vault')).toBe(true);
  });

  it('a new game wipes the old save', async () => {
    const h = Harness.start();
    await h.solveStation(1);
    h.game.save();
    h.game.newGame();
    expect(h.state.done).toEqual([]);
    expect(fakeStorage.getItem('data-breach.save.v1')).toBeNull();
  });

  it('hints escalate and are counted', async () => {
    const h = Harness.start();
    h.enter(1);
    const first = STATIONS[0].steps[0];
    expect(await h.type('hint')).toContain(first.hints[0]);
    expect(await h.type('hint')).toContain(first.hints[1]);
    expect(await h.type('hint')).toContain(first.hints[2]);
    expect(await h.type('hint')).toContain(first.hints[2]);
    expect((h.game.debugState().stats as { hints: number }).hints).toBe(4);
  });
});

describe('the world answers attempts that do not solve a step', () => {
  const pulses = (h: Harness): unknown[] => h.worldCalls.filter((c) => c[0] === 'pulse').map((c) => c[1]);

  it('wrong airlock code: keypad denies; the right one opens without a pulse', async () => {
    const h = Harness.start();
    await h.arriveAt('s1-open');
    await h.type('airlock open 0000');
    expect(pulses(h)).toEqual(['S1_KEYPAD_DENIED']);
    await h.type('airlock open 7391');
    expect(pulses(h)).toEqual(['S1_KEYPAD_DENIED']);
    expect(h.fx.has('S1_AIRLOCK_OPEN')).toBe(true);
  });

  it('wrong vault key: the vault denies, every time', async () => {
    const h = Harness.start();
    await h.arriveAt('s2-vault');
    await h.type('vault unlock AAA-BBB-CCC');
    await h.type('vault unlock K9X-7QM-XXX');
    expect(pulses(h)).toEqual(['S2_VAULT_DENIED', 'S2_VAULT_DENIED']);
  });

  it('plain kill agitates the drone, kill -9 brings it down', async () => {
    const h = Harness.start();
    await h.arriveAt('s3-kill');
    await h.type('kill 6660');
    expect(pulses(h)).toEqual(['S3_DRONE_AGITATED']);
    expect(h.audioCalls).toContainEqual(['play', 'spark']);
    expect(h.fx.has('S3_DRONE_DOWN')).toBe(false);
    await h.type('kill -9 6660');
    expect(h.fx.has('S3_DRONE_DOWN')).toBe(true);
    expect(pulses(h)).toEqual(['S3_DRONE_AGITATED']);
  });

  it('killing the root process without sudo makes the rack surge', async () => {
    const h = Harness.start();
    await h.arriveAt('s3-sudo');
    await h.type('kill -9 7421');
    expect(pulses(h)).toEqual(['S3_RACK_SURGE']);
    expect(h.fx.has('S3_MINER_DOWN')).toBe(false);
  });

  it('a refused or failing restart makes the reactor surge', async () => {
    const h = Harness.start();
    await h.arriveAt('s3-restart');
    await h.type('systemctl restart reactor');
    expect(pulses(h)).toEqual(['S3_REACTOR_SURGE']);
    await h.type('sudo systemctl restart reactor');
    expect(h.fx.has('S3_REACTOR_STABLE')).toBe(true);
    expect(pulses(h)).toEqual(['S3_REACTOR_SURGE']);
  });

  it('every central terminal action has a world effect', async () => {
    const h = Harness.start();
    for (const s of [1, 2, 3] as const) await h.solveStation(s);
    const expected: Record<string, string> = {
      's1-mv': 'S1_POWER_ON',
      's2-chmod': 'S2_SCRIPT_ARMED',
      's2-run': 'S2_SHUTTERS_OPEN',
      's3-ps': 'S3_DRONE_TAGGED',
      's3-kill': 'S3_DRONE_DOWN',
      's3-sudo': 'S3_MINER_DOWN',
      's3-rm': 'S3_DISK_FREED',
      's3-tar': 'S3_BACKUP_RESTORED',
      's3-restart': 'S3_REACTOR_STABLE',
    };
    for (const [step, fx] of Object.entries(expected)) {
      const def = STATIONS.flatMap((s) => s.steps).find((s) => s.id === step)!;
      expect(def.effects?.map((e) => e.fx), step).toContain(fx);
      expect(h.fx.has(fx as never), fx).toBe(true);
    }
    expect(pulses(h), 'a clean run triggers no denial').toEqual([]);
  });
});
