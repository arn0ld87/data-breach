import { describe, expect, it } from 'vitest';
import { createShell } from '../../src/shell/index.ts';
import type { CommandRecord, ExecResult, KillRecord, ProgramRecord, Shell } from '../../src/shell/index.ts';
import type { ExecContext, Station } from '../../src/game/types.ts';
import { solutionOf } from '../../src/game/checks.ts';
import { compileScenario } from '../../src/game/scenario/compile.ts';
import { evaluate, evaluateStatic } from '../../src/game/scenario/conditions.ts';
import type { ScenarioState } from '../../src/game/scenario/conditions.ts';
import type { Condition, Scenario } from '../../src/game/scenario/schema.ts';
import { validateScenario } from '../../src/game/scenario/validate.ts';
import { coreReactor } from '../../src/game/scenarios/core-reactor.ts';
import { securityHub } from '../../src/game/scenarios/security-hub.ts';
import { storageBay } from '../../src/game/scenarios/storage-bay.ts';
import { station1 } from '../../src/game/station1.ts';
import { station2 } from '../../src/game/station2.ts';
import { station3 } from '../../src/game/station3.ts';
import { mk } from '../shell/helpers.ts';

function collect(shell: Shell, raw: string, run: () => ExecResult = () => shell.exec(raw)): ExecContext {
  const records: CommandRecord[] = [];
  const kills: KillRecord[] = [];
  const programs: ProgramRecord[] = [];
  const offs = [shell.on('command', (r) => records.push(r)), shell.on('kill', (k) => kills.push(k)), shell.on('program', (p) => programs.push(p))];
  const result = run();
  offs.forEach((o) => o());
  return { shell, raw, result, records, kills, programs };
}

/** Plays a station from the first to the last step with each step's solving line. */
function play(station: Station): Shell {
  const shell = createShell(station.shellOptions());
  const done = new Set<string>();
  station.setup(shell, { isStepDone: (id) => done.has(id), say: () => {} });
  for (const step of station.steps) {
    const line = solutionOf(step);
    const ctx = collect(shell, line);
    expect(step.check(ctx), `${step.id}: "${line}" -> ${ctx.result.output}`).toBe(true);
    done.add(step.id);
    step.onDone?.(shell);
  }
  return shell;
}

const noState: ScenarioState = { flags: new Set(), isStepDone: () => false };

// ------------------------------------------------------------------ storage bay

describe('storage-bay scenario', () => {
  it('passes validation without problems', () => {
    expect(validateScenario(storageBay)).toEqual([]);
  });

  it('survives a JSON round trip and plays from first to last step', () => {
    const copy = JSON.parse(JSON.stringify(storageBay)) as Scenario;
    expect(copy).toEqual(storageBay);
    expect(validateScenario(copy)).toEqual([]);
    const station = compileScenario(copy);
    expect(station.steps).toHaveLength(storageBay.steps.length);
    const shell = play(station);
    expect(shell.exec('airlock status').output).toContain('door   : OPEN');
  });

  it('is what station1 exports', () => {
    expect(station1.name).toBe('Storage Bay');
    expect(station1.steps.map((s) => s.id)).toEqual(storageBay.steps.map((s) => s.id));
  });
});

// ------------------------------------------------------------------ airlock command

describe('airlock scenario command', () => {
  function fresh(isStepDone: (id: string) => boolean = () => false): { shell: Shell; station: Station } {
    const station = compileScenario(storageBay);
    const shell = createShell(station.shellOptions());
    station.setup(shell, { isStepDone, say: () => {} });
    return { shell, station };
  }
  function repair(shell: Shell): void {
    shell.exec('mkdir /srv/airlock/config');
    shell.exec('cp /opt/backup/airlock.conf.bak /srv/airlock/config/airlock.conf');
  }

  it('shows the status before and after the config exists', () => {
    const { shell } = fresh();
    const before = shell.exec('airlock status');
    expect(before).toEqual({
      output: 'airlock-02\n  config : MISSING\n  power  : bridge offline\n  door   : LOCKED',
      code: 0,
    });
    expect(shell.exec('airlock').output).toBe(before.output);
    repair(shell);
    expect(shell.exec('airlock status').output).toBe(
      'airlock-02\n  config : /srv/airlock/config/airlock.conf\n  power  : bridge online\n  door   : LOCKED',
    );
  });

  it('rejects a wrong code with exit 1', () => {
    const { shell } = fresh();
    repair(shell);
    expect(shell.exec('airlock open 1234')).toEqual({ output: 'airlock-02: ACCESS DENIED (wrong code)', code: 1 });
  });

  it('asks for the code, the config and a known subcommand', () => {
    const { shell } = fresh();
    expect(shell.exec('airlock open 7391')).toEqual({
      output: 'airlock: cannot read /srv/airlock/config/airlock.conf: No such file or directory\nairlock: bridge power offline',
      code: 2,
    });
    repair(shell);
    expect(shell.exec('airlock open')).toEqual({ output: 'airlock: missing access code\nusage: airlock open <code>', code: 2 });
    expect(shell.exec('airlock close')).toEqual({
      output: "airlock: unknown subcommand 'close'\nusage: airlock status | airlock open <code>",
      code: 2,
    });
  });

  it('accepts the code, sets the flag and solves the last step', () => {
    const { shell, station } = fresh();
    repair(shell);
    const last = station.steps[station.steps.length - 1];
    expect(last.id).toBe('s1-open');
    expect(last.check(collect(shell, 'airlock open 1234'))).toBe(false);
    const ctx = collect(shell, 'airlock open 73-91');
    expect(ctx.result).toEqual({ output: 'airlock-02: code accepted\nairlock-02: hydraulics engaged\nairlock-02: door OPEN', code: 0 });
    expect(last.check(ctx)).toBe(true);
    expect(shell.exec('airlock status').output).toContain('door   : OPEN');
  });

  it('forgets the flag when the shell options are rebuilt, but a solved step keeps the door open', () => {
    const { shell, station } = fresh();
    repair(shell);
    shell.exec('airlock open 7391');
    station.shellOptions();
    expect(station.steps[station.steps.length - 1].check(collect(shell, 'echo hi'))).toBe(false);
    // restored save: flag lost, step solved
    const restored = fresh((id) => id === 's1-open');
    repair(restored.shell);
    expect(restored.shell.exec('airlock status').output).toContain('door   : OPEN');
  });

  it('makes the keypad react to a wrong code', () => {
    const { shell, station } = fresh();
    repair(shell);
    const fb = station.feedback![0];
    expect(fb.id).toBe('s1-code-denied');
    expect(fb.when(collect(shell, 'airlock open 1234'))).toBe(true);
    expect(fb.when(collect(shell, 'airlock status'))).toBe(false);
  });
});

// ------------------------------------------------------------------ evaluate

describe('evaluate', () => {
  const ev = (cond: Condition, ctx: ExecContext, state: ScenarioState = noState): boolean => evaluate(cond, ctx, state);

  it('combinators', () => {
    const ctx = collect(mk(), 'pwd');
    expect(ev({ all: [{ used: ['pwd'] }, { not: { used: ['ls'] } }] }, ctx)).toBe(true);
    expect(ev({ all: [{ used: ['pwd'] }, { used: ['ls'] }] }, ctx)).toBe(false);
    expect(ev({ any: [{ used: ['ls'] }, { used: ['pwd'] }] }, ctx)).toBe(true);
    expect(ev({ any: [{ used: ['ls'] }, { used: ['cat'] }] }, ctx)).toBe(false);
    expect(ev({ not: { used: ['ls'] } }, ctx)).toBe(true);
    expect(ev({ not: { used: ['pwd'] } }, ctx)).toBe(false);
  });

  it('printed, also into a pipe, optionally by a command', () => {
    const ctx = collect(mk(), 'cat notes.txt | wc -l');
    expect(ev({ printed: 'beta' }, ctx)).toBe(true);
    expect(ev({ printed: 'beta', by: ['cat'] }, ctx)).toBe(true);
    expect(ev({ printed: 'beta', by: ['wc'] }, ctx)).toBe(false);
    expect(ev({ printed: 'delta' }, ctx)).toBe(false);
  });

  it('output with a minimum count', () => {
    const ctx = collect(mk(), 'echo ab ab ab');
    expect(ev({ output: 'ab' }, ctx)).toBe(true);
    expect(ev({ output: 'ab', times: 3 }, ctx)).toBe(true);
    expect(ev({ output: 'ab', times: 4 }, ctx)).toBe(false);
    expect(ev({ output: 'zz' }, ctx)).toBe(false);
  });

  it('used needs a successful run', () => {
    const sh = mk();
    expect(ev({ used: ['ls', 'dir'] }, collect(sh, 'ls'))).toBe(true);
    expect(ev({ used: ['ls'] }, collect(sh, 'cat missing.txt'))).toBe(false);
    expect(ev({ used: ['ls'] }, collect(sh, 'ls /nope'))).toBe(false);
  });

  it('ran matches name, argument pattern and exit code', () => {
    const sh = mk();
    const ok = collect(sh, 'ls -l docs');
    expect(ev({ ran: ['ls'], arg: '^-l' }, ok)).toBe(true);
    expect(ev({ ran: ['ls'], arg: '^-a' }, ok)).toBe(false);
    expect(ev({ ran: ['ls'], code: 0 }, ok)).toBe(true);
    expect(ev({ ran: ['cat'] }, ok)).toBe(false);
    const bad = collect(sh, 'ls /nope');
    expect(ev({ ran: ['ls'] }, bad)).toBe(true);
    expect(ev({ ran: ['ls'], code: 0 }, bad)).toBe(false);
    expect(ev({ ran: ['ls'], code: 2 }, bad)).toBe(true);
  });

  it('raw matches the entered line', () => {
    const ctx = collect(mk(), 'echo hello');
    expect(ev({ raw: '^echo\\s+hello$' }, ctx)).toBe(true);
    expect(ev({ raw: '^ls' }, ctx)).toBe(false);
  });

  it('facts', () => {
    const sh = mk();
    expect(ev({ fact: 'showed-working-dir' }, collect(sh, 'pwd'))).toBe(true);
    expect(ev({ fact: 'showed-working-dir' }, collect(sh, 'ls'))).toBe(false);
    expect(ev({ fact: 'listed-files' }, collect(sh, 'ls'))).toBe(true);
    expect(ev({ fact: 'listed-files' }, collect(sh, 'pwd'))).toBe(false);
  });

  it('cwd exactly or below', () => {
    const sh = mk();
    sh.exec('cd /home/operator/docs');
    const ctx = collect(sh, 'pwd');
    expect(ev({ cwd: '/home/operator/docs' }, ctx)).toBe(true);
    expect(ev({ cwd: '/home/operator' }, ctx)).toBe(false);
    expect(ev({ cwd: '/home/operator', orBelow: true }, ctx)).toBe(true);
    expect(ev({ cwd: '/home/oper', orBelow: true }, ctx)).toBe(false);
    expect(ev({ cwd: '/', orBelow: true }, ctx)).toBe(true);
  });

  it('file with content and executable bit', () => {
    const sh = mk();
    const ctx = collect(sh, 'echo x');
    expect(ev({ file: '/home/operator/notes.txt' }, ctx)).toBe(true);
    expect(ev({ file: '/home/operator/notes.txt', contains: 'beta' }, ctx)).toBe(true);
    expect(ev({ file: '/home/operator/notes.txt', contains: 'delta' }, ctx)).toBe(false);
    expect(ev({ file: '/home/operator/docs' }, ctx)).toBe(false);
    expect(ev({ file: '/home/operator/none' }, ctx)).toBe(false);
    expect(ev({ file: '/home/operator/notes.txt', executable: true }, ctx)).toBe(false);
    sh.exec('chmod +x /home/operator/notes.txt');
    expect(ev({ file: '/home/operator/notes.txt', executable: true }, ctx)).toBe(true);
  });

  it('dir and missing', () => {
    const ctx = collect(mk(), 'echo x');
    expect(ev({ dir: '/home/operator/docs' }, ctx)).toBe(true);
    expect(ev({ dir: '/home/operator/notes.txt' }, ctx)).toBe(false);
    expect(ev({ missing: '/home/operator/none' }, ctx)).toBe(true);
    expect(ev({ missing: '/home/operator/notes.txt' }, ctx)).toBe(false);
    expect(ev({ missing: '/home/operator/docs' }, ctx)).toBe(false);
  });

  it('process alive or gone', () => {
    const sh = mk();
    const ctx = collect(sh, 'echo x');
    expect(ev({ process: 'polite' }, ctx)).toBe(true);
    expect(ev({ process: 'polite', alive: false }, ctx)).toBe(false);
    expect(ev({ process: 'ghost' }, ctx)).toBe(false);
    expect(ev({ process: 'ghost', alive: false }, ctx)).toBe(true);
    sh.exec('kill 700');
    expect(ev({ process: 'polite' }, ctx)).toBe(false);
    expect(ev({ process: 'polite', alive: false }, ctx)).toBe(true);
  });

  it('killed with signal filters', () => {
    const sh = mk();
    const term = collect(sh, 'kill 700');
    expect(ev({ killed: 'polite' }, term)).toBe(true);
    expect(ev({ killed: 'polite', signal: 15 }, term)).toBe(true);
    expect(ev({ killed: 'polite', signal: 9 }, term)).toBe(false);
    expect(ev({ killed: 'polite', notSignal: 9 }, term)).toBe(true);
    expect(ev({ killed: 'polite', notSignal: 15 }, term)).toBe(false);
    const kill9 = collect(sh, 'kill -9 600');
    expect(ev({ killed: 'stubborn', signal: 9 }, kill9)).toBe(true);
    expect(ev({ killed: 'stubborn', notSignal: 9 }, kill9)).toBe(false);
    expect(ev({ killed: 'polite' }, kill9)).toBe(false);
  });

  it('flag and stepDone read the scenario state', () => {
    const ctx = collect(mk(), 'echo x');
    const state: ScenarioState = { flags: new Set(['open']), isStepDone: (id) => id === 'a' };
    expect(ev({ flag: 'open' }, ctx, state)).toBe(true);
    expect(ev({ flag: 'closed' }, ctx, state)).toBe(false);
    expect(ev({ stepDone: 'a' }, ctx, state)).toBe(true);
    expect(ev({ stepDone: 'b' }, ctx, state)).toBe(false);
  });

  it('evaluateStatic has no line: line-based conditions are false, system conditions work', () => {
    const sh = mk();
    sh.exec('cd docs');
    const state: ScenarioState = { flags: new Set(['f']), isStepDone: () => true };
    const st = (c: Condition): boolean => evaluateStatic(c, sh, state);
    for (const c of [
      { printed: 'x' },
      { output: 'x' },
      { used: ['cd'] },
      { ran: ['cd'] },
      { raw: '.*' },
      { fact: 'showed-working-dir' },
      { killed: 'polite' },
    ] as Condition[]) {
      expect(st(c), JSON.stringify(c)).toBe(false);
    }
    expect(st({ not: { used: ['cd'] } })).toBe(true);
    expect(st({ cwd: '/home/operator/docs' })).toBe(true);
    expect(st({ file: '/home/operator/notes.txt', contains: 'alpha' })).toBe(true);
    expect(st({ dir: '/home/operator/docs' })).toBe(true);
    expect(st({ missing: '/nope' })).toBe(true);
    expect(st({ process: 'polite' })).toBe(true);
    expect(st({ flag: 'f' })).toBe(true);
    expect(st({ stepDone: 'any' })).toBe(true);
  });
});

// ------------------------------------------------------------------ validation

describe('validateScenario', () => {
  const clone = (): Scenario => JSON.parse(JSON.stringify(storageBay)) as Scenario;
  const problems = (s: unknown): string => validateScenario(s).join('\n');

  it('rejects things that are not scenarios', () => {
    expect(validateScenario(null)).toEqual(['$: scenario must be an object']);
    expect(problems({ ...clone(), format: 2 })).toContain('format: must be 1');
  });

  it('reports a duplicate step id', () => {
    const s = clone();
    s.steps[3].id = s.steps[1].id;
    expect(problems(s)).toContain('steps[3].id: duplicate id "s1-ls" (first used at steps[1].id)');
  });

  it('reports an unknown fx id', () => {
    const s = clone();
    s.steps[5].effects = [{ fx: 'S1_NOPE' as never }];
    expect(problems(s)).toContain('steps[5].effects[0].fx: unknown fx id "S1_NOPE"');
  });

  it('reports an unknown pulse id', () => {
    const s = clone();
    s.feedback![0].pulse = 'NOPE' as never;
    expect(problems(s)).toContain('feedback[0].pulse: unknown pulse id "NOPE"');
  });

  it('reports stepDone to a missing step', () => {
    const s = clone();
    s.steps[2].done = { any: [{ printed: 'x' }, { stepDone: 's1-ghost' }] };
    expect(problems(s)).toContain('steps[2].done.any[1].stepDone: unknown step id "s1-ghost"');
  });

  it('reports a flag that is never set', () => {
    const s = clone();
    s.steps[9].done = { flag: 'never-set' };
    expect(problems(s)).toContain('steps[9].done.flag: flag "never-set" is never set by any command rule');
  });

  it('reports a needs path missing from the file system', () => {
    const s = clone();
    s.steps[2].needs = ['/home/operator/README.txt', '/home/operator/gone.txt'];
    const text = problems(s);
    expect(text).toContain('steps[2].needs[1]: "/home/operator/gone.txt" does not exist in system.fs at the start');
    expect(text).not.toContain('steps[2].needs[0]');
  });

  it('reports an invalid regular expression', () => {
    const s = clone();
    s.steps[0].done = { raw: '(' };
    s.steps[1].done = { ran: ['ls'], arg: '[' };
    const text = problems(s);
    expect(text).toContain('steps[0].done.raw: invalid regular expression "("');
    expect(text).toContain('steps[1].done.arg: invalid regular expression "["');
  });

  it('reports a condition with an unknown key or several main keys', () => {
    const s = clone();
    s.steps[0].done = { any: [{ printed: 'x' }, { bogus: 1 } as never] };
    s.steps[1].done = { used: ['ls'], printed: 'x' } as never;
    s.steps[2].done = { used: ['ls'], times: 2 } as never;
    const text = problems(s);
    expect(text).toContain('steps[0].done.any[1]: unknown condition');
    expect(text).toContain('steps[1].done: condition has more than one discriminating key (used, printed)');
    expect(text).toContain('steps[2].done.times: unknown key for condition "used"');
  });

  it('reports the wrong number of hints', () => {
    const s = clone();
    (s.steps[4] as { hints: string[] }).hints = ['one', 'two'];
    expect(problems(s)).toContain('steps[4].hints: must contain exactly 3 strings, got 2');
  });

  it('reports missing required fields and wrong types', () => {
    const s = clone() as unknown as Record<string, unknown>;
    delete s.intro;
    (s.steps as Record<string, unknown>[])[0].title = 5;
    const text = problems(s);
    expect(text).toContain('$.intro: missing');
    expect(text).toContain('steps[0].title: must be a string, got number');
  });

  it('reports a bad argument test in a command rule', () => {
    const s = clone();
    s.commands![0].rules[1].args = [{ arg: 0, missing: false as never }];
    expect(problems(s)).toContain('commands[0].rules[1].args[0].missing: must be true');
  });

  it('compileScenario throws with the joined problems', () => {
    const s = clone();
    s.steps[1].id = s.steps[0].id;
    s.steps[2].hints = ['a'] as never;
    expect(() => compileScenario(s)).toThrow(/duplicate id[\s\S]*hints/);
  });
});

// ------------------------------------------------------------------ a new episode needs no code

describe('a second scenario defined as plain data', () => {
  const tiny: Scenario = {
    format: 1,
    id: 'tiny',
    sector: 2,
    name: 'Tiny',
    tagline: 'Test',
    intro: 'Hallo.',
    outro: 'Fertig.',
    system: {
      hostname: 'tiny-box',
      user: 'dev',
      home: '/home/dev',
      fs: {
        home: { type: 'dir', owner: 'root', children: { dev: { type: 'dir', children: { 'a.txt': 'alpha\n' } } } },
        var: {
          type: 'dir',
          owner: 'root',
          children: {
            log: {
              type: 'dir',
              owner: 'root',
              children: {
                'svc.log': {
                  type: 'log',
                  seed: 3,
                  lines: 10,
                  host: 'tiny-box',
                  templates: ['svc[{n}]: tick'],
                  inject: { 4: 'svc[1]: SECRET-TOKEN seen' },
                },
              },
            },
          },
        },
      },
    },
    commands: [
      {
        name: 'gate',
        man: { name: 'gate', summary: 'toy gate', synopsis: 'gate PASS', description: 'Opens with the right pass.' },
        usage: 'usage: gate PASS',
        rules: [
          { args: [{ arg: 0, is: 'swordfish' }], output: ['gate: open'], set: ['gate-open'] },
          { output: ['gate: denied ({{arg0}})'], code: 1 },
        ],
      },
    ],
    steps: [
      {
        id: 't-find',
        title: 'Find the token',
        brief: 'Find it.',
        hints: ['a', 'b', 'Tippe: grep SECRET /var/log/svc.log'],
        teaches: ['grep'],
        why: 'grep searches.',
        needs: ['/var/log/svc.log'],
        done: { printed: 'SECRET-TOKEN' },
      },
      {
        id: 't-gate',
        title: 'Open the gate',
        brief: 'Open it.',
        hints: ['a', 'b', 'Tippe: gate swordfish'],
        teaches: [],
        why: 'Commands.',
        done: { all: [{ flag: 'gate-open' }, { stepDone: 't-find' }] },
        effects: [{ fx: 'S2_VAULT_OPEN' }],
      },
    ],
  };

  it('is valid, compiles and plays through', () => {
    expect(validateScenario(tiny)).toEqual([]);
    const station = compileScenario(JSON.parse(JSON.stringify(tiny)) as Scenario);
    expect(station.sector).toBe(2);
    const shell = play(station);
    expect(shell.exec('gate nope')).toEqual({ output: 'gate: denied (nope)', code: 1 });
    expect(shell.exec('gate')).toEqual({ output: 'gate: denied ()', code: 1 });
    expect(shell.exec('man gate').output).toContain('Opens with the right pass.');
    expect(shell.fs.readFile('/var/log/svc.log')).toContain('svc[1]: SECRET-TOKEN seen');
  });
});

// ------------------------------------------------------------------ stations 2 and 3 as data

/** Runs one line and answers a sudo password prompt the way a player would. */
function runLine(shell: Shell, line: string, password: string): ExecContext & { prompted: boolean } {
  const records: CommandRecord[] = [];
  const kills: KillRecord[] = [];
  const programs: ProgramRecord[] = [];
  const offs = [shell.on('command', (r) => records.push(r)), shell.on('kill', (k) => kills.push(k)), shell.on('program', (p) => programs.push(p))];
  let result = shell.exec(line);
  const prompted = result.prompt?.kind === 'password';
  if (prompted) result = shell.answerPrompt(password);
  offs.forEach((o) => o());
  return { shell, raw: line, result, records, kills, programs, prompted };
}

/** Plays a station with each step's solution; solved steps are fed back into isStepDone like in the game. */
function playWithSudo(station: Station): { shell: Shell; prompts: string[] } {
  const shell = createShell(station.shellOptions());
  const done = new Set<string>();
  station.setup(shell, { isStepDone: (id) => done.has(id), say: () => {} });
  const prompts: string[] = [];
  for (const step of station.steps) {
    const line = solutionOf(step);
    const ctx = runLine(shell, line, station.shellOptions().sudoPassword ?? '');
    if (ctx.prompted) prompts.push(step.id);
    expect(step.check(ctx), `${step.id}: "${line}" -> ${ctx.result.output}`).toBe(true);
    done.add(step.id);
    step.onDone?.(shell);
  }
  return { shell, prompts };
}

describe.each([
  ['security-hub', securityHub, station2, 8],
  ['core-reactor', coreReactor, station3, 10],
] as const)('%s scenario', (_name, scenario, exported, stepCount) => {
  it('passes validation without problems', () => {
    expect(validateScenario(scenario)).toEqual([]);
  });

  it('survives a JSON round trip and plays from first to last step', () => {
    const copy = JSON.parse(JSON.stringify(scenario)) as Scenario;
    expect(copy).toEqual(scenario);
    expect(validateScenario(copy)).toEqual([]);
    const station = compileScenario(copy);
    expect(station.steps).toHaveLength(stepCount);
    const { shell, prompts } = playWithSudo(station);
    // sudo asks for the password exactly where the scenario says it must
    // (sudo remembers the password for the following lines, as on a real system)
    expect(prompts).toEqual(scenario.system.sudoPassword ? ['s3-sudo'] : []);
    expect(shell.exec('pwd').code).toBe(0);
  });

  it('is what the station file exports', () => {
    expect(exported.name).toBe(scenario.name);
    expect(exported.steps.map((s) => s.id)).toEqual(scenario.steps.map((s) => s.id));
  });
});

describe('station 2 and 3 end states', () => {
  it('the vault opened, the script runs, the shutters are open', () => {
    const { shell } = playWithSudo(compileScenario(securityHub));
    expect(shell.exec('vault status').output).toBe('vault-01: OPEN');
    expect(shell.fs.exists('/opt/vault/SEALED')).toBe(false);
    expect(shell.fs.readFile('/opt/vault/MANIFEST')).toBe('repair_shutters.sh  Notfall-Skript Schotts (sec-team)\n');
    expect(shell.exec('/opt/vault/repair_shutters.sh').output).toContain('shutterctl: all segments OPEN');
  });

  it('the reactor is stable after the restart', () => {
    const { shell } = playWithSudo(compileScenario(coreReactor));
    expect(shell.exec('systemctl status reactor').output).toContain('Active: active (running)');
    expect(shell.exec('df').output).toContain('8388608');
  });

  it('station 3 refuses a wrong sudo password', () => {
    const shell = createShell(station3.shellOptions());
    station3.setup(shell, { isStepDone: () => false, say: () => {} });
    expect(shell.exec('sudo kill -9 7421').prompt?.kind).toBe('password');
    expect(shell.answerPrompt('wrong').output).not.toBe('');
    expect(shell.processes.some((p) => p.name === 'heat_miner')).toBe(true);
  });
});

// ------------------------------------------------------------------ new format features

/** A small scenario to exercise one feature at a time. */
function mini(over: Partial<Scenario> = {}, system: Partial<Scenario['system']> = {}): Scenario {
  return {
    format: 1,
    id: 'mini',
    sector: 1,
    name: 'Mini',
    tagline: 'Test',
    intro: 'Hallo.',
    outro: 'Fertig.',
    system: {
      hostname: 'box',
      user: 'dev',
      home: '/home/dev',
      fs: {
        home: { type: 'dir', owner: 'root', children: { dev: { type: 'dir', children: { 'a.txt': 'alpha\n' } } } },
        tmp: { type: 'dir', mode: 0o1777, owner: 'root', children: {} },
        opt: { type: 'dir', owner: 'dev', children: {} },
      },
      ...system,
    },
    steps: [{ id: 'm1', title: 'T', brief: 'B', hints: ['a', 'b', 'Tippe: ls'], teaches: [], why: 'W', done: { used: ['ls'] } }],
    ...over,
  };
}

function boot(s: Scenario, isStepDone: (id: string) => boolean = () => false): { shell: Shell; station: Station } {
  const station = compileScenario(s);
  const shell = createShell(station.shellOptions());
  station.setup(shell, { isStepDone, say: () => {} });
  return { shell, station };
}

describe('condition "record": all tests bind to one command record', () => {
  const ev = (cond: Condition, ctx: ExecContext): boolean => evaluate(cond, ctx, noState);
  const rec = (record: Extract<Condition, { record: unknown }>['record']): Condition => ({ record });

  it('name, exit code and notCode', () => {
    const sh = mk();
    const ctx = collect(sh, 'echo yes; ls /nope');
    expect(ev(rec({ name: ['echo'] }), ctx)).toBe(true);
    expect(ev(rec({ name: ['echo'], code: 0 }), ctx)).toBe(true);
    expect(ev(rec({ name: ['echo'], notCode: 0 }), ctx)).toBe(false);
    expect(ev(rec({ name: ['ls'], notCode: 0 }), ctx)).toBe(true);
    expect(ev(rec({ name: ['ls'], code: 0 }), ctx)).toBe(false);
    expect(ev(rec({ name: ['cat', 'ls'], notCode: 0 }), ctx)).toBe(true);
    expect(ev(rec({ name: ['cat'] }), ctx)).toBe(false);
  });

  it('does not mix tests of different records (what "all" over line-wide conditions would do)', () => {
    const ctx = collect(mk(), 'echo yes; ls /nope');
    // a record named echo exists and a failed record exists, but not the same one
    expect(ev(rec({ name: ['echo'], notCode: 0 }), ctx)).toBe(false);
    expect(ev({ all: [{ ran: ['echo'] }, { not: { used: ['ls'] } }] }, ctx)).toBe(true);
    // stdout of one record, exit code of another
    expect(ev(rec({ code: 0, stdout: { contains: 'yes' } }), ctx)).toBe(true);
    expect(ev(rec({ notCode: 0, stdout: { contains: 'yes' } }), ctx)).toBe(false);
  });

  it('arg is a regular expression on any argument, flags make it case-insensitive', () => {
    const ctx = collect(mk(), 'ls -L docs');
    expect(ev(rec({ name: ['ls'], arg: '^-l' }), ctx)).toBe(false);
    expect(ev(rec({ name: ['ls'], arg: '^-l', flags: 'i' }), ctx)).toBe(true);
    expect(ev(rec({ name: ['ls'], arg: '^-L$' }), ctx)).toBe(true);
    expect(ev(rec({ name: ['ls'], arg: '^docs$' }), ctx)).toBe(true);
    expect(ev(rec({ name: ['ls'], arg: '^zzz' }), ctx)).toBe(false);
  });

  it('args are positional tests', () => {
    const ctx = collect(mk(), 'ls -l docs');
    expect(ev(rec({ name: ['ls'], args: [{ arg: 0, is: '-l' }, { arg: 1, is: 'docs' }] }), ctx)).toBe(true);
    expect(ev(rec({ name: ['ls'], args: [{ arg: 0, is: 'docs' }] }), ctx)).toBe(false);
    expect(ev(rec({ name: ['ls'], args: [{ arg: 2, missing: true }] }), ctx)).toBe(true);
    expect(ev(rec({ name: ['ls'], args: [{ arg: 0, is: ['-L', '-l'], ignoreCase: true }] }), ctx)).toBe(true);
  });

  it('stdout contains, lacks, matches', () => {
    const ctx = collect(mk(), 'cat notes.txt');
    expect(ev(rec({ stdout: { contains: 'beta' } }), ctx)).toBe(true);
    expect(ev(rec({ stdout: { contains: 'delta' } }), ctx)).toBe(false);
    expect(ev(rec({ stdout: { lacks: 'delta' } }), ctx)).toBe(true);
    expect(ev(rec({ stdout: { lacks: 'beta' } }), ctx)).toBe(false);
    expect(ev(rec({ stdout: { matches: '^beta$' } }), ctx)).toBe(false);
    expect(ev(rec({ stdout: { matches: '^beta$' }, flags: 'm' }), ctx)).toBe(true);
    expect(ev(rec({ stdout: { matches: 'BETA' } }), ctx)).toBe(false);
    expect(ev(rec({ stdout: { matches: 'BETA' }, flags: 'i' }), ctx)).toBe(true);
    expect(ev(rec({ stdout: { contains: 'alpha', lacks: 'beta' } }), ctx)).toBe(false);
  });

  it('stdout trim runs the tests on the trimmed text', () => {
    const ctx = collect(mk(), 'echo "  42  "');
    expect(ctx.records[0].stdout).toBe('  42  ');
    expect(ev(rec({ stdout: { matches: '^42$' } }), ctx)).toBe(false);
    expect(ev(rec({ stdout: { matches: '^42$', trim: true } }), ctx)).toBe(true);
    expect(ev(rec({ stdout: { contains: ' 42 ', trim: true } }), ctx)).toBe(false);
  });

  it('stdout lines: fewer than (lt) and more than (gt) the newline-separated pieces', () => {
    const ctx = collect(mk(), 'cat notes.txt');
    const n = ctx.records[0].stdout.split('\n').length;
    expect(ev(rec({ stdout: { lines: { lt: n + 1 } } }), ctx)).toBe(true);
    expect(ev(rec({ stdout: { lines: { lt: n } } }), ctx)).toBe(false);
    expect(ev(rec({ stdout: { lines: { gt: n - 1 } } }), ctx)).toBe(true);
    expect(ev(rec({ stdout: { lines: { gt: n } } }), ctx)).toBe(false);
    expect(ev(rec({ stdout: { lines: { gt: 1, lt: 100 } } }), ctx)).toBe(true);
    expect(ev(rec({ name: ['ls'], stdout: { lines: { gt: 1 } } }), ctx)).toBe(false);
  });

  it('is false without a line (evaluateStatic) and for a line without records', () => {
    const sh = mk();
    expect(evaluateStatic(rec({ name: ['ls'] }), sh, noState)).toBe(false);
    expect(evaluateStatic({ not: rec({ name: ['ls'] }) }, sh, noState)).toBe(true);
    expect(ev(rec({ code: 0 }), collect(sh, ''))).toBe(false);
  });
});

describe('condition "program"', () => {
  const data = mini(
    {
      programs: [{ id: 'hello', rules: [{ args: [{ arg: 0, is: 'bad' }], output: ['no'], code: 3 }, { output: ['hello from the file'] }] }],
    },
    {
      fs: {
        home: { type: 'dir', owner: 'root', children: { dev: { type: 'dir', children: { 'hello.sh': { content: '#!/bin/bash\necho hi\n', mode: 0o755, program: 'hello' }, 'plain.sh': { content: 'echo plain\n', mode: 0o755 } } } } },
      },
    },
  );
  const ev = (cond: Condition, ctx: ExecContext): boolean => evaluate(cond, ctx, noState);

  it('is true when the file with that program id ran, with an optional exit code', () => {
    const { shell } = boot(data);
    const ok = collect(shell, '/home/dev/hello.sh');
    expect(ok.result.output).toBe('hello from the file');
    expect(ev({ program: 'hello' }, ok)).toBe(true);
    expect(ev({ program: 'hello', code: 0 }, ok)).toBe(true);
    expect(ev({ program: 'hello', code: 3 }, ok)).toBe(false);
    const bad = collect(shell, '/home/dev/hello.sh bad');
    expect(ev({ program: 'hello', code: 3 }, bad)).toBe(true);
    expect(ev({ program: 'hello', code: 0 }, bad)).toBe(false);
  });

  it('is false for other programs, plain scripts, unrun files and in evaluateStatic', () => {
    const { shell } = boot(data);
    expect(ev({ program: 'hello' }, collect(shell, '/home/dev/plain.sh'))).toBe(false);
    expect(ev({ program: 'hello' }, collect(shell, 'cat /home/dev/hello.sh'))).toBe(false);
    expect(ev({ program: 'other' }, collect(shell, '/home/dev/hello.sh'))).toBe(false);
    expect(evaluateStatic({ program: 'hello' }, shell, noState)).toBe(false);
  });

  it('needs the x bit for a direct run, like any program', () => {
    const { shell } = boot(data);
    shell.exec('chmod -x /home/dev/hello.sh');
    const ctx = collect(shell, '/home/dev/hello.sh');
    expect(ctx.result.output).toContain('Permission denied');
    expect(ev({ program: 'hello' }, ctx)).toBe(false);
  });

  it('an unmatched rule list prints usage with exit code 2', () => {
    const s = mini({ programs: [{ id: 'p', usage: 'usage: p go', rules: [{ args: [{ arg: 0, is: 'go' }], output: ['going'] }] }] }, {
      fs: { home: { type: 'dir', owner: 'root', children: { dev: { type: 'dir', children: { 'p.sh': { content: 'x\n', mode: 0o755, program: 'p' } } } } } },
    });
    const { shell } = boot(s);
    expect(shell.exec('/home/dev/p.sh go')).toEqual({ output: 'going', code: 0 });
    expect(shell.exec('/home/dev/p.sh stop')).toEqual({ output: 'usage: p go', code: 2 });
  });
});

describe('rule "root"', () => {
  const data = mini(
    {
      commands: [
        {
          name: 'who',
          man: { name: 'who', summary: 's', synopsis: 'who', description: 'd' },
          usage: 'usage: who',
          rules: [
            { root: true, output: ['root'], set: ['was-root'] },
            { root: false, output: ['user {{arg0}}'], code: 1 },
          ],
        },
      ],
      steps: [{ id: 'm1', title: 'T', brief: 'B', hints: ['a', 'b', 'Tippe: sudo who'], teaches: [], why: 'W', done: { flag: 'was-root' } }],
    },
    { sudoPassword: 'pw' },
  );

  it('answers differently with and without sudo, and sudo asks for the system password', () => {
    const { shell, station } = boot(data);
    expect(shell.exec('who x')).toEqual({ output: 'user x', code: 1 });
    expect(station.steps[0].check(collect(shell, 'echo'))).toBe(false);
    const first = shell.exec('sudo who');
    expect(first.prompt?.kind).toBe('password');
    expect(shell.answerPrompt('nope').output).not.toBe('root');
    expect(shell.exec('sudo who').prompt?.kind).toBe('password');
    expect(shell.answerPrompt('pw')).toEqual({ output: 'root', code: 0 });
    expect(station.steps[0].check(collect(shell, 'echo'))).toBe(true);
  });

  it('system.sudoPassword reaches the shell options; without it sudo does not ask', () => {
    expect(compileScenario(data).shellOptions().sudoPassword).toBe('pw');
    const { shell } = boot(mini({ commands: data.commands, steps: data.steps }));
    expect(compileScenario(mini()).shellOptions().sudoPassword).toBeUndefined();
    expect(shell.exec('sudo who')).toEqual({ output: 'root', code: 0 });
  });
});

describe('rule "actions": write, append, remove', () => {
  const data = mini({
    commands: [
      {
        name: 'act',
        man: { name: 'act', summary: 's', synopsis: 'act', description: 'd' },
        usage: 'usage: act go|more|run',
        rules: [
          {
            args: [{ arg: 0, is: 'go' }],
            output: ['done'],
            actions: [
              { write: '/tmp/w.txt', content: 'one\n' },
              { append: '/tmp/w.txt', content: 'two\n' },
              { write: '/opt/run.sh', content: '#!/bin/bash\n', mode: 0o755, program: 'runner' },
              { remove: '/home/dev/a.txt' },
              { write: '/tmp/deep/er/file', content: 'x' },
            ],
          },
          { args: [{ arg: 0, is: 'more' }], output: ['more'], actions: [{ append: '/tmp/new.txt', content: 'x' }] },
          { args: [{ arg: 0, is: 'wipe' }], output: ['wiped'], actions: [{ remove: '/tmp' }] },
        ],
      },
    ],
    programs: [{ id: 'runner', rules: [{ output: ['ran'] }] }],
    steps: [{ id: 'm1', title: 'T', brief: 'B', hints: ['a', 'b', 'Tippe: act go'], teaches: [], why: 'W', needs: ['/opt/run.sh'], done: { file: '/tmp/w.txt', contains: 'two' } }],
  });

  it('is valid, also with `needs` naming a file that only a rule writes', () => {
    expect(validateScenario(data)).toEqual([]);
  });

  it('changes nothing until the rule answers', () => {
    const { shell } = boot(data);
    shell.exec('act');
    shell.exec('act nope');
    expect(shell.fs.exists('/tmp/w.txt')).toBe(false);
    expect(shell.fs.exists('/opt/run.sh')).toBe(false);
    expect(shell.fs.exists('/home/dev/a.txt')).toBe(true);
  });

  it('writes, appends and removes in order', () => {
    const { shell, station } = boot(data);
    expect(shell.exec('act go')).toEqual({ output: 'done', code: 0 });
    expect(shell.fs.readFile('/tmp/w.txt')).toBe('one\ntwo\n');
    expect(shell.fs.exists('/home/dev/a.txt')).toBe(false);
    expect(shell.fs.readFile('/tmp/deep/er/file')).toBe('x');
    expect(station.steps[0].check(collect(shell, 'echo'))).toBe(true);
  });

  it('write overwrites an existing file; mode and program are applied', () => {
    const { shell } = boot(data);
    shell.exec('act go');
    shell.exec('act go');
    expect(shell.fs.readFile('/tmp/w.txt')).toBe('one\ntwo\n');
    expect((shell.fs.stat('/opt/run.sh')?.mode ?? 0) & 0o777).toBe(0o755);
    expect(shell.exec('/opt/run.sh')).toEqual({ output: 'ran', code: 0 });
  });

  it('append creates a missing file; remove takes a directory with it', () => {
    const { shell } = boot(data);
    shell.exec('act more');
    expect(shell.fs.readFile('/tmp/new.txt')).toBe('x');
    shell.exec('act more');
    expect(shell.fs.readFile('/tmp/new.txt')).toBe('xx');
    shell.exec('act wipe');
    expect(shell.fs.exists('/tmp')).toBe(false);
  });

  it('a write without mode keeps the default file mode', () => {
    const { shell } = boot(data);
    shell.exec('act go');
    expect(shell.fs.stat('/tmp/w.txt')?.mode).toBe(0o644);
  });
});

describe('arg tests: ignoreCase and part', () => {
  const data = mini({
    commands: [
      {
        name: 'key',
        man: { name: 'key', summary: 's', synopsis: 'key', description: 'd' },
        usage: 'usage: key A-B',
        rules: [
          { args: [{ arg: 0, is: ['One', 'two'], ignoreCase: true }], output: ['word'] },
          { args: [{ arg: 0, part: { sep: ':', index: 1 }, is: 'x' }], output: ['second part is x'] },
          { args: [{ arg: 0, part: { sep: ':', index: 2 }, missing: true }, { arg: 0, part: { sep: ':', index: 0 }, digits: '12' }], output: ['no third part, first is 12'] },
          { output: ['other'], code: 1 },
        ],
      },
    ],
  });

  it('ignoreCase compares without regard to letter case', () => {
    const { shell } = boot(data);
    for (const w of ['One', 'one', 'ONE', 'TWO', 'tWo']) expect(shell.exec(`key ${w}`).output, w).toBe('word');
    expect(shell.exec('key three')).toEqual({ output: 'other', code: 1 });
    expect(shell.exec('key onee').output).toBe('other');
  });

  it('part tests one piece of an argument; a missing piece is empty', () => {
    const { shell } = boot(data);
    expect(shell.exec('key a:x').output).toBe('second part is x');
    expect(shell.exec('key a:y').output).toBe('other');
    expect(shell.exec('key a').output).toBe('other');
    expect(shell.exec('key 1-2:q').output).toBe('no third part, first is 12');
    expect(shell.exec('key 1-2:q:z').output).toBe('other');
  });
});

describe('output: placeholders, values and optional lines', () => {
  const data = mini({
    commands: [
      {
        name: 'echoes',
        man: { name: 'echoes', summary: 's', synopsis: 'echoes', description: 'd' },
        usage: 'usage: echoes',
        rules: [
          {
            args: [{ arg: 0, is: 'count' }],
            values: {
              good: {
                matches: [
                  { arg: 1, part: { sep: '-', index: 0 }, is: 'A', ignoreCase: true },
                  { arg: 1, part: { sep: '-', index: 1 }, is: 'B', ignoreCase: true },
                  { arg: 1, part: { sep: '-', index: 2 }, is: 'C', ignoreCase: true },
                ],
              },
              none: { matches: [{ arg: 2, is: 'zzz' }] },
            },
            output: ['{{good}}/3 valid, {{none}} none'],
          },
          { args: [{ arg: 0, is: 'xform' }], output: ['[{{arg1|upper}}] [{{arg1|lower}}] [{{arg2|strip:.svc}}] [{{arg2|strip:.svc|upper}}] [{{arg3}}] [{{arg1|upper|lower}}]'] },
          {
            args: [{ arg: 0, is: 'lines' }],
            output: [
              'first',
              { if: { file: '/home/dev/a.txt' }, then: 'a.txt exists' },
              { if: { file: '/home/dev/b.txt' }, then: 'b.txt exists' },
              { if: { file: '/home/dev/a.txt' }, then: 'yes', else: 'no' },
              { if: { file: '/home/dev/b.txt' }, then: 'yes', else: 'no' },
              'last',
            ],
          },
          { output: ['{{arg0}}'] },
        ],
      },
    ],
  });

  it('values count the tests that hold', () => {
    const { shell } = boot(data);
    expect(shell.exec('echoes count A-B-C').output).toBe('3/3 valid, 0 none');
    expect(shell.exec('echoes count a-x-c').output).toBe('2/3 valid, 0 none');
    expect(shell.exec('echoes count x-y-z').output).toBe('0/3 valid, 0 none');
    expect(shell.exec('echoes count').output).toBe('0/3 valid, 0 none');
    expect(shell.exec('echoes count A-B-C zzz').output).toBe('3/3 valid, 1 none');
  });

  it('transforms upper, lower and strip:SUFFIX chain with |', () => {
    const { shell } = boot(data);
    expect(shell.exec('echoes xform MiXed foo.svc').output).toBe('[MIXED] [mixed] [foo] [FOO] [] [mixed]');
    // strip only removes a suffix, only once
    expect(shell.exec('echoes xform x foo.svc.svc').output).toBe('[X] [x] [foo.svc] [FOO.SVC] [] [x]');
    expect(shell.exec('echoes xform x svc').output).toBe('[X] [x] [svc] [SVC] [] [x]');
    expect(shell.exec('echoes xform').output).toBe('[] [] [] [] [] []');
  });

  it('a line without else is left out when its condition does not hold', () => {
    const { shell } = boot(data);
    expect(shell.exec('echoes lines').output).toBe('first\na.txt exists\nyes\nno\nlast');
    shell.exec('mv /home/dev/a.txt /home/dev/b.txt');
    expect(shell.exec('echoes lines').output).toBe('first\nb.txt exists\nno\nyes\nlast');
  });

  it('plain text without a placeholder is untouched', () => {
    const { shell } = boot(data);
    expect(shell.exec('echoes something').output).toBe('something');
  });
});

describe('file nodes: program, archive, follow, size', () => {
  const data = mini(
    { programs: [{ id: 'hi', rules: [{ output: ['hi'] }] }] },
    {
      fs: {
        home: {
          type: 'dir',
          owner: 'root',
          children: {
            dev: {
              type: 'dir',
              children: {
                'run.sh': { content: '#!/bin/bash\n', mode: 0o755, program: 'hi' },
                'pack.tar.gz': {
                  content: 'gzip compressed data\n',
                  size: 1_234_567,
                  archive: { pkg: { type: 'dir', children: { 'x.conf': 'K=1\n', 'big.bin': { content: 'd', size: 2048 } } }, 'top.txt': 'top\n' },
                },
                'live.log': { type: 'log', seed: 1, lines: 3, host: 'h', templates: ['t[{n}]'], follow: ['L1', 'L2'] },
                'plain.log': { content: 'line\n', follow: ['N1'], size: 5000 },
              },
            },
          },
        },
        tmp: { type: 'dir', mode: 0o1777, owner: 'root', children: {} },
      },
    },
  );

  it('compiles to the shell specs without a type on plain files', () => {
    const dev = (compileScenario(data).shellOptions().fs.home as { children: Record<string, unknown> }).children.dev as { children: Record<string, unknown> };
    expect(dev.children['run.sh']).toEqual({ content: '#!/bin/bash\n', mode: 0o755, program: 'hi' });
    expect(dev.children['plain.log']).toEqual({ content: 'line\n', follow: ['N1'], size: 5000 });
    expect((dev.children['live.log'] as { follow: string[] }).follow).toEqual(['L1', 'L2']);
    expect(typeof (dev.children['live.log'] as { content: string }).content).toBe('string');
    const pack = dev.children['pack.tar.gz'] as { archive: Record<string, unknown>; size: number };
    expect(pack.size).toBe(1_234_567);
    expect(pack.archive.pkg).toEqual({ type: 'dir', children: { 'x.conf': 'K=1\n', 'big.bin': { content: 'd', size: 2048 } } });
    expect(pack.archive['top.txt']).toBe('top\n');
  });

  it('the file runs its program', () => {
    expect(boot(data).shell.exec('/home/dev/run.sh')).toEqual({ output: 'hi', code: 0 });
  });

  it('tar -x unpacks the archive entries, with the sizes from the entries', () => {
    const { shell } = boot(data);
    const res = shell.exec('tar -xzf /home/dev/pack.tar.gz -C /tmp');
    expect(res.code).toBe(0);
    expect(shell.fs.readFile('/tmp/pkg/x.conf')).toBe('K=1\n');
    expect(shell.fs.readFile('/tmp/top.txt')).toBe('top\n');
    expect(shell.fs.stat('/tmp/pkg/big.bin')?.size).toBe(2048);
    expect(shell.exec('tar -tf /home/dev/pack.tar.gz').output).toContain('pkg/x.conf');
  });

  it('size is what ls shows; the content stays short', () => {
    const { shell } = boot(data);
    expect(shell.exec('ls -l /home/dev/pack.tar.gz').output).toContain('1234567');
    expect(shell.fs.stat('/home/dev/plain.log')?.size).toBe(5000);
    expect(shell.fs.readFile('/home/dev/plain.log')).toBe('line\n');
  });

  it('follow lines come with tail -f', () => {
    const { shell } = boot(data);
    expect(shell.exec('tail -f /home/dev/live.log').follow?.lines).toEqual(['L1', 'L2']);
    expect(shell.exec('tail -f /home/dev/plain.log').follow?.lines).toEqual(['N1']);
    expect(shell.exec('tail /home/dev/plain.log').follow).toBeUndefined();
  });

  it('a log with an owner and follow becomes one file', () => {
    const s = mini({}, {
      fs: { var: { type: 'dir', owner: 'root', children: { 'r.log': { type: 'log', seed: 2, lines: 2, host: 'h', templates: ['x'], owner: 'root', mode: 0o600, follow: ['F'] } } } },
    });
    const spec = compileScenario(s).shellOptions().fs.var as { children: Record<string, { owner: string; mode: number; follow: string[]; content: string }> };
    expect(spec.children['r.log'].owner).toBe('root');
    expect(spec.children['r.log'].mode).toBe(0o600);
    expect(spec.children['r.log'].follow).toEqual(['F']);
  });
});

describe('programs also set flags and read conditions', () => {
  it('a program rule sets a flag that a step reads', () => {
    const s = mini(
      {
        programs: [{ id: 'p', rules: [{ output: ['ran'], set: ['prog-ran'] }] }],
        steps: [{ id: 'm1', title: 'T', brief: 'B', hints: ['a', 'b', 'Tippe: /home/dev/p.sh'], teaches: [], why: 'W', done: { flag: 'prog-ran' } }],
      },
      { fs: { home: { type: 'dir', owner: 'root', children: { dev: { type: 'dir', children: { 'p.sh': { content: 'x\n', mode: 0o755, program: 'p' } } } } } } },
    );
    expect(validateScenario(s)).toEqual([]);
    const { shell, station } = boot(s);
    expect(station.steps[0].check(collect(shell, 'echo'))).toBe(false);
    expect(station.steps[0].check(collect(shell, '/home/dev/p.sh'))).toBe(true);
  });
});

// ------------------------------------------------------------------ validation of the new parts

describe('validateScenario: the new failure modes', () => {
  const hub = (): Scenario => JSON.parse(JSON.stringify(securityHub)) as Scenario;
  const reactor = (): Scenario => JSON.parse(JSON.stringify(coreReactor)) as Scenario;
  const problems = (s: unknown): string => validateScenario(s).join('\n');
  const dirChildren = (s: Scenario, ...path: string[]): Record<string, unknown> => {
    let node = { children: s.system.fs } as { children: Record<string, unknown> };
    for (const p of path) node = node.children[p] as { children: Record<string, unknown> };
    return node.children;
  };

  it('reports a program that does not exist: in a write action, a file node and a condition', () => {
    const s = hub();
    s.programs![0].id = 'other';
    (dirChildren(s, 'home', 'operator') as Record<string, unknown>)['run.sh'] = { content: 'x', program: 'ghost' };
    const text = problems(s);
    expect(text).toContain('commands[0].rules[4].actions[1].program: unknown program "repair-shutters" (not in programs)');
    expect(text).toContain('system.fs["home"].children["operator"].children["run.sh"].program: unknown program "ghost" (not in programs)');
    expect(text).toContain('steps[7].done.program: unknown program "repair-shutters" (not in programs)');
  });

  it('reports duplicate and malformed programs', () => {
    const s = hub();
    s.programs!.push({ id: 'repair-shutters', rules: [{ output: ['x'] }] });
    s.programs!.push({ id: 'empty', rules: [] });
    s.programs!.push({ id: '', rules: [{ output: ['x'] }] });
    const text = problems(s);
    expect(text).toContain('programs[1].id: duplicate program "repair-shutters"');
    expect(text).toContain('programs[2].rules: must be a non-empty array');
    expect(text).toContain('programs[3].id: must not be empty');
    expect(problems({ ...hub(), programs: 5 })).toContain('programs: must be an array');
  });

  it('reports a placeholder with no value behind it (a value that is read but never defined)', () => {
    const s = hub();
    delete (s.commands![0].rules[5] as { values?: unknown }).values;
    expect(problems(s)).toContain('commands[0].rules[5].output[0]: placeholder {{good}} names neither an argument nor a value of the rule');
  });

  it('reports an unknown transform and a strip without suffix', () => {
    const s = hub();
    s.commands![0].rules[6].output = ['{{arg0|shout}} {{arg0|strip:}}'];
    const text = problems(s);
    expect(text).toContain('unknown transform "shout" in {{arg0}}');
    expect(text).toContain('unknown transform "strip:" in {{arg0}}');
  });

  it('reports bad values', () => {
    const s = hub();
    s.commands![0].rules[5].values = { arg1: { matches: [{ arg: 0, is: 'x' }] }, empty: { matches: [] }, 'bad name': { matches: [{ arg: 0, is: 'x' }] } } as never;
    const text = problems(s);
    expect(text).toContain('value names must be words and must not look like arg0, arg1, ...');
    expect(text).toContain('must be {matches: [arg tests]} with at least one test');
  });

  it('reports bad archive content', () => {
    const s = reactor();
    const backup = dirChildren(s, 'backup') as Record<string, { archive?: unknown }>;
    backup['core_backup.tar.gz'].archive = 5;
    backup['old_backup_2087.tar.gz'].archive = { a: { type: 'bogus' }, b: 7, c: { type: 'dir', children: { d: { content: 1 } } } };
    const text = problems(s);
    expect(text).toContain('system.fs["backup"].children["core_backup.tar.gz"].archive: must be an object of file system nodes');
    expect(text).toContain('archive["a"].type: unknown node type "bogus"');
    expect(text).toContain('archive["b"]: file system node must be a string or an object');
    expect(text).toContain('archive["c"].children["d"].content: must be a string, got number');
  });

  it('reports bad follow, size and program types on file nodes', () => {
    const s = reactor();
    const crash = dirChildren(s, 'var', 'crash') as Record<string, Record<string, unknown>>;
    crash['rogue_daemon.core'].size = 'big';
    crash['telemetryd.core'].follow = 'no';
    crash.README.program = 3;
    const text = problems(s);
    expect(text).toContain('["rogue_daemon.core"].size: must be a number');
    expect(text).toContain('["telemetryd.core"].follow: must be an array of strings');
    expect(text).toContain('["README"].program: must be a string, got number');
  });

  it('reports a file node without content when the type is left out', () => {
    const s = reactor();
    (dirChildren(s, 'var', 'crash') as Record<string, unknown>).empty = { owner: 'root' };
    expect(problems(s)).toContain('["empty"].content: missing');
  });

  it('reports a needs path that neither exists nor is written by a rule', () => {
    const s = hub();
    s.steps[5].needs = ['/opt/vault/repair_shutters.sh', '/opt/vault/nothing'];
    const text = problems(s);
    expect(text).toContain('steps[5].needs[1]: "/opt/vault/nothing" does not exist in system.fs at the start and no rule writes it');
    expect(text).not.toContain('steps[5].needs[0]');
  });

  it('reports bad actions', () => {
    const s = hub();
    s.commands![0].rules[4].actions = [
      { write: 'relative', content: 'x' },
      { write: '/a', append: '/b', content: 'x' } as never,
      { remove: '/x', content: 'nope' } as never,
      { write: '/a' } as never,
      { copy: '/a' } as never,
      { append: '/a', content: 'x', mode: 1 } as never,
    ];
    const text = problems(s);
    expect(text).toContain('actions[0].write: must be an absolute path');
    expect(text).toContain('actions[1]: unknown action (needs exactly one of write, append, remove)');
    expect(text).toContain('actions[2].content: unknown key for action "remove"');
    expect(text).toContain('actions[3].content: missing');
    expect(text).toContain('actions[4]: unknown action');
    expect(text).toContain('actions[5].mode: unknown key for action "append"');
    (s.commands![0].rules[4] as { actions: unknown }).actions = 'rm -rf';
    expect(problems(s)).toContain('commands[0].rules[4].actions: must be an array');
  });

  it('reports a rule root that is not a boolean and a bad sudoPassword', () => {
    const s = reactor();
    (s.commands![0].rules[5] as { root: unknown }).root = 'yes';
    (s.system as { sudoPassword: unknown }).sudoPassword = 42;
    const text = problems(s);
    expect(text).toContain('commands[0].rules[5].root: must be a boolean');
    expect(text).toContain('system.sudoPassword: must be a string, got number');
  });

  it('reports bad arg tests: part and ignoreCase', () => {
    const s = hub();
    s.commands![0].rules[0].args = [
      { arg: 0, part: { sep: '', index: 0 }, missing: true },
      { arg: 0, part: { sep: '-', index: -1 }, missing: true },
      { arg: 0, part: 'x', missing: true } as never,
      { arg: 0, missing: true, ignoreCase: true } as never,
      { arg: 0, is: 'x', ignoreCase: 'yes' } as never,
    ];
    const text = problems(s);
    expect(text).toContain('args[0].part.sep: must be a non-empty string');
    expect(text).toContain('args[1].part.index: must be a non-negative integer');
    expect(text).toContain('args[2].part: must be an object {sep, index}');
    expect(text).toContain('args[3].ignoreCase: must be a boolean and only goes with "is"');
    expect(text).toContain('args[4].ignoreCase: must be a boolean and only goes with "is"');
  });

  it('reports bad record tests', () => {
    const s = reactor();
    s.steps[0].done = { any: [
      { record: {} },
      { record: { bogus: 1 } as never },
      { record: { name: [] } },
      { record: { code: 'x' } as never },
      { record: { arg: '(' } },
      { record: { arg: 'a', flags: 'g' } },
      { record: { stdout: { matches: '[' } } },
      { record: { stdout: { contains: 5, bogus: 1 } as never } },
      { record: { stdout: { lines: {} } } },
      { record: { stdout: { lines: { lt: 'x', eq: 1 } } as never } },
      { record: { stdout: { trim: 'yes' } as never } },
      { record: { args: [{ arg: -1, missing: true }] } },
      { record: 5 as never },
      { record: { stdout: 5 as never } },
    ] };
    const text = problems(s);
    expect(text).toContain('steps[0].done.any[0].record: must test something');
    expect(text).toContain('any[1].record.bogus: unknown key for a record test');
    expect(text).toContain('any[2].record.name: must not be empty');
    expect(text).toContain('any[3].record.code: must be a number');
    expect(text).toContain('any[4].record.arg: invalid regular expression "("');
    expect(text).toContain('any[5].record.flags: must be a string of the letters i, m, s, u');
    expect(text).toContain('any[6].record.stdout.matches: invalid regular expression "["');
    expect(text).toContain('any[7].record.stdout.bogus: unknown key for a stdout test');
    expect(text).toContain('any[7].record.stdout.contains: must be a string, got number');
    expect(text).toContain('any[8].record.stdout.lines: needs lt or gt');
    expect(text).toContain('any[9].record.stdout.lines.eq: unknown key (expected lt or gt)');
    expect(text).toContain('any[9].record.stdout.lines.lt: must be a number');
    expect(text).toContain('any[10].record.stdout.trim: must be a boolean');
    expect(text).toContain('any[11].record.args[0].arg: must be a non-negative integer');
    expect(text).toContain('any[12].record: must be an object');
    expect(text).toContain('any[13].record.stdout: must be an object');
  });

  it('reports a bad program condition', () => {
    const s = hub();
    s.steps[7].done = { all: [{ program: 5 as never }, { program: 'repair-shutters', code: 'x' as never }, { program: 'repair-shutters', bogus: 1 } as never] };
    const text = problems(s);
    expect(text).toContain('steps[7].done.all[0].program: must be a string');
    expect(text).toContain('steps[7].done.all[1].code: must be a number');
    expect(text).toContain('steps[7].done.all[2].bogus: unknown key for condition "program"');
  });

  it('reports a flag read by a step that only a program could set but does not', () => {
    const s = hub();
    s.steps[7].done = { flag: 'prog-ran' };
    expect(problems(s)).toContain('steps[7].done.flag: flag "prog-ran" is never set by any command rule');
    s.programs![0].rules[0].set = ['prog-ran'];
    expect(problems(s)).toBe('');
  });

  it('stays quiet about a line-wide condition inside a rule: it is simply false there', () => {
    const s = hub();
    s.commands![0].rules[0].when = { record: { name: ['ls'] } };
    expect(problems(s)).toBe('');
    expect(compileScenario(s).steps).toHaveLength(8);
  });

  it('a leftover empty `else` is a text, not a missing line', () => {
    const s = hub();
    s.commands![0].rules[0].output = [{ if: { flag: 'vault-open' }, then: 'a', else: '' }];
    expect(problems(s)).toBe('');
    const { shell } = boot(s);
    expect(shell.exec('vault').output).toBe('');
  });
});
