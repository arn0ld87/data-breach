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
