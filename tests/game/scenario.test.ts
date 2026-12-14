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
import { storageBay } from '../../src/game/scenarios/storage-bay.ts';
import { station1 } from '../../src/game/station1.ts';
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
