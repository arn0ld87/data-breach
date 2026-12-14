import type { FsSpec, ProgramHandler, Shell, ShellOptions } from '../../shell/types';
import type { Evidence, Feedback, GameHooks, Station, Step } from '../types';
import { makeLog } from '../loggen.ts';
import { evaluate, evaluateStatic } from './conditions.ts';
import type { ScenarioState } from './conditions.ts';
import type { ArgTest, CommandRule, FsNode, OutputLine, Scenario, ScenarioCommand } from './schema';
import { validateScenario } from './validate.ts';

/** Drops keys whose value is undefined so the result stays plain data. */
function defined<T extends object>(o: T): T {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
}

function clone<T>(x: T): T {
  return JSON.parse(JSON.stringify(x)) as T;
}

function compileNode(node: FsNode): FsSpec | string {
  if (typeof node === 'string') return node;
  if (node.type === 'file') return defined<FsSpec>({ type: 'file', content: node.content, owner: node.owner, group: node.group, mode: node.mode });
  if (node.type === 'log') {
    const content = makeLog({ seed: node.seed, lines: node.lines, host: node.host, templates: node.templates, inject: node.inject });
    return node.owner === undefined && node.mode === undefined ? content : defined<FsSpec>({ type: 'file', content, owner: node.owner, mode: node.mode });
  }
  const children: Record<string, FsSpec | string> = {};
  for (const [name, child] of Object.entries(node.children)) children[name] = compileNode(child);
  return defined<FsSpec>({ type: 'dir', owner: node.owner, group: node.group, mode: node.mode, children });
}

function argValue(args: string[], index: number): string {
  return args[index] ?? '';
}

function argMatches(test: ArgTest, args: string[]): boolean {
  const value = argValue(args, test.arg);
  if ('missing' in test) return value === '';
  if ('digits' in test) return value !== '' && value.replace(/\D/g, '') === test.digits;
  return (Array.isArray(test.is) ? test.is : [test.is]).includes(value);
}

function renderLine(line: OutputLine, shell: Shell, args: string[], state: ScenarioState): string {
  const text = typeof line === 'string' ? line : evaluateStatic(line.if, shell, state) ? line.then : line.else;
  return text.replace(/\{\{arg(\d+)\}\}/g, (_, i: string) => argValue(args, Number(i)));
}

function commandHandler(cmd: ScenarioCommand, state: ScenarioState & { flags: Set<string> }): ProgramHandler {
  return ({ shell, args }) => {
    const rule: CommandRule | undefined = cmd.rules.find(
      (r) => (r.args ?? []).every((t) => argMatches(t, args)) && (r.when === undefined || evaluateStatic(r.when, shell, state)),
    );
    if (!rule) return { output: cmd.usage, code: 2 };
    for (const flag of rule.set ?? []) state.flags.add(flag);
    return { output: rule.output.map((l) => renderLine(l, shell, args, state)).join('\n'), code: rule.code ?? 0 };
  };
}

/**
 * Turns a scenario into the station the game runs. Throws with all problems if the scenario is
 * invalid (see validateScenario).
 *
 * Flags set by scenario commands live per compiled station and are reset whenever `shellOptions()`
 * is called, like a module variable in a hand-written station.
 */
export function compileScenario(s: Scenario): Station {
  const problems = validateScenario(s);
  if (problems.length > 0) throw new Error(`Invalid scenario "${(s as { id?: unknown }).id}":\n${problems.join('\n')}`);

  const flags = new Set<string>();
  /** State seen by step conditions: hooks of the most recent setup(). */
  const state: ScenarioState = { flags, isStepDone: () => false };

  const steps: Step[] = s.steps.map((st) => {
    const { done, setDisks, mistakes, ...rest } = st;
    const step: Step = {
      ...rest,
      check: (ctx) => evaluate(done, ctx, state),
    };
    if (setDisks) step.onDone = (shell) => shell.setDisks(clone(setDisks));
    if (mistakes?.length) {
      step.react = (ctx) => mistakes.find((m) => evaluate(m.when, ctx, state))?.say ?? null;
    }
    return step;
  });

  const feedback: Feedback[] | undefined = s.feedback?.map((f) => defined({ id: f.id, when: (ctx) => evaluate(f.when, ctx, state), pulse: f.pulse, sound: f.sound }));
  const evidence: Evidence[] | undefined = s.evidence?.map((e) => ({ id: e.id, label: e.label, check: (ctx) => evaluate(e.found, ctx, state), radio: e.radio }));

  return defined({
    sector: s.sector,
    name: s.name,
    tagline: s.tagline,
    intro: s.intro,
    shellOptions: (): ShellOptions => {
      flags.clear();
      const sys = s.system;
      const fs: Record<string, FsSpec | string> = {};
      for (const [name, node] of Object.entries(sys.fs)) fs[name] = compileNode(node);
      return defined({
        hostname: sys.hostname,
        user: sys.user,
        home: sys.home,
        env: sys.env ? { ...sys.env } : undefined,
        disks: sys.disks ? clone(sys.disks) : undefined,
        processes: sys.processes ? clone(sys.processes) : undefined,
        fs,
      });
    },
    setup: (shell: Shell, hooks: GameHooks) => {
      state.isStepDone = hooks.isStepDone;
      // commands of this setup call see the hooks they were registered with
      const local: ScenarioState & { flags: Set<string> } = { flags, isStepDone: hooks.isStepDone };
      for (const cmd of s.commands ?? []) shell.registerCommand(cmd.name, commandHandler(cmd, local), clone(cmd.man));
    },
    steps,
    outro: s.outro,
    radioIntro: s.radioIntro,
    radioOutro: s.radioOutro,
    feedback,
    evidence,
  }) as Station;
}
