import type { FileSpec, FsSpec, ProgramHandler, Shell, ShellOptions } from '../../shell/types';
import type { Evidence, Feedback, GameHooks, Station, Step } from '../types';
import { makeLog } from '../loggen.ts';
import { argMatches, argValue, evaluate, evaluateStatic } from './conditions.ts';
import type { ScenarioState } from './conditions.ts';
import type { CommandRule, FsNode, OutputLine, RuleAction, Scenario } from './schema';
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
  if (node.type === 'dir') {
    return defined<FsSpec>({ type: 'dir', owner: node.owner, group: node.group, mode: node.mode, children: compileEntries(node.children) });
  }
  if (node.type === 'log') {
    const content = makeLog({ seed: node.seed, lines: node.lines, host: node.host, templates: node.templates, inject: node.inject });
    if (node.owner === undefined && node.mode === undefined && node.follow === undefined) return content;
    return defined<FsSpec>({ content, owner: node.owner, mode: node.mode, follow: node.follow ? [...node.follow] : undefined });
  }
  return defined<FsSpec>({
    type: node.type,
    content: node.content,
    owner: node.owner,
    group: node.group,
    mode: node.mode,
    program: node.program,
    archive: node.archive ? compileEntries(node.archive) : undefined,
    follow: node.follow ? [...node.follow] : undefined,
    size: node.size,
  });
}

function compileEntries(entries: Record<string, FsNode>): Record<string, FsSpec | string> {
  const out: Record<string, FsSpec | string> = {};
  for (const [name, child] of Object.entries(entries)) out[name] = compileNode(child);
  return out;
}

const PLACEHOLDER = /\{\{([A-Za-z_][\w-]*)((?:\|[^|}]*)*)\}\}/g;

function transform(value: string, name: string): string {
  if (name === 'upper') return value.toUpperCase();
  if (name === 'lower') return value.toLowerCase();
  if (name.startsWith('strip:')) {
    const suffix = name.slice('strip:'.length);
    return suffix !== '' && value.endsWith(suffix) ? value.slice(0, -suffix.length) : value;
  }
  return value;
}

/** Fills `{{arg0}}`, `{{name}}` and their transforms into a text. */
function fill(text: string, args: string[], values: Record<string, number>): string {
  return text.replace(PLACEHOLDER, (whole, name: string, pipes: string) => {
    const arg = /^arg(\d+)$/.exec(name);
    let base: string;
    if (arg) base = argValue(args, Number(arg[1]));
    else if (Object.hasOwn(values, name)) base = String(values[name]);
    else return whole;
    return pipes
      .split('|')
      .filter((t) => t !== '')
      .reduce(transform, base);
  });
}

/** One line of output, or null when a conditional line without `else` is left out. */
function renderLine(line: OutputLine, shell: Shell, args: string[], values: Record<string, number>, state: ScenarioState): string | null {
  if (typeof line === 'string') return fill(line, args, values);
  const text = evaluateStatic(line.if, shell, state) ? line.then : line.else;
  return text === undefined ? null : fill(text, args, values);
}

function runAction(shell: Shell, action: RuleAction): void {
  if ('write' in action) {
    const spec = defined<Partial<FileSpec>>({ mode: action.mode, program: action.program });
    if (Object.keys(spec).length > 0) shell.fs.writeFile(action.write, action.content, spec);
    else shell.fs.writeFile(action.write, action.content);
  } else if ('append' in action) {
    shell.fs.writeFile(action.append, (shell.fs.readFile(action.append) ?? '') + action.content);
  } else {
    shell.fs.remove(action.remove);
  }
}

/** Handler that answers with the first matching rule, or with `usage` and exit code 2. */
function ruleHandler(rules: CommandRule[], usage: string, state: ScenarioState & { flags: Set<string> }): ProgramHandler {
  return ({ shell, args, root }) => {
    const rule: CommandRule | undefined = rules.find(
      (r) =>
        (r.args ?? []).every((t) => argMatches(t, args)) &&
        (r.root === undefined || r.root === root) &&
        (r.when === undefined || evaluateStatic(r.when, shell, state)),
    );
    if (!rule) return { output: usage, code: 2 };
    for (const flag of rule.set ?? []) state.flags.add(flag);
    for (const action of rule.actions ?? []) runAction(shell, action);
    const values: Record<string, number> = {};
    for (const [name, expr] of Object.entries(rule.values ?? {})) values[name] = expr.matches.filter((t) => argMatches(t, args)).length;
    const lines = rule.output.map((l) => renderLine(l, shell, args, values, state)).filter((l): l is string => l !== null);
    return { output: lines.join('\n'), code: rule.code ?? 0 };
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
        sudoPassword: sys.sudoPassword,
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
      for (const cmd of s.commands ?? []) shell.registerCommand(cmd.name, ruleHandler(cmd.rules, cmd.usage, local), clone(cmd.man));
      for (const prog of s.programs ?? []) shell.registerProgram(prog.id, ruleHandler(prog.rules, prog.usage ?? '', local));
    },
    steps,
    outro: s.outro,
    radioIntro: s.radioIntro,
    radioOutro: s.radioOutro,
    feedback,
    evidence,
  }) as Station;
}
