import type { FxId, PulseId } from '../../world/api';
import type { SfxName } from '../../audio/api';
import type { StepEffect } from '../types';
import { CONDITION_KEYS, CONDITION_MODIFIERS, compileRegex } from './conditions.ts';
import { SCENARIO_FORMAT } from './schema.ts';

// ---------------------------------------------------------------- known ids

/**
 * Ids the 3D world and the audio engine know. src/world/api.ts only exports them as types, so the
 * lists are repeated here; the type checks below fail to compile when a list and its union differ.
 */
export const FX_IDS = [
  'S1_CODE_ACCEPTED',
  'S1_POWER_ON',
  'S1_AIRLOCK_OPEN',
  'S2_FRAGMENT_1',
  'S2_FRAGMENT_2',
  'S2_FRAGMENT_3',
  'S2_VAULT_OPEN',
  'S2_SCRIPT_ARMED',
  'S2_SHUTTERS_OPEN',
  'S3_DRONE_TAGGED',
  'S3_DRONE_DOWN',
  'S3_MINER_DOWN',
  'S3_DISK_FREED',
  'S3_BACKUP_RESTORED',
  'S3_REACTOR_STABLE',
] as const satisfies readonly FxId[];

export const PULSE_IDS = ['S1_KEYPAD_DENIED', 'S2_VAULT_DENIED', 'S3_DRONE_AGITATED', 'S3_RACK_SURGE', 'S3_REACTOR_SURGE'] as const satisfies readonly PulseId[];

export const STEP_SOUNDS = ['door', 'powerup', 'vault', 'explosion', 'spark', 'unlock'] as const satisfies readonly NonNullable<StepEffect['sound']>[];

export const SFX_NAMES = [
  'key',
  'enter',
  'error',
  'success',
  'unlock',
  'door',
  'powerup',
  'spark',
  'explosion',
  'vault',
  'tux',
  'footstep',
  'ui-open',
  'ui-close',
  'sector',
  'victory',
] as const satisfies readonly SfxName[];

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
/** Compile-time proof that the lists above are complete. Never used at run time. */
export type ListsAreComplete = [
  Same<(typeof FX_IDS)[number], FxId>,
  Same<(typeof PULSE_IDS)[number], PulseId>,
  Same<(typeof STEP_SOUNDS)[number], NonNullable<StepEffect['sound']>>,
  Same<(typeof SFX_NAMES)[number], SfxName>,
] extends [true, true, true, true]
  ? true
  : never;
export const LISTS_ARE_COMPLETE: ListsAreComplete = true;

const SECTORS = [1, 2, 3];
const FACTS = ['showed-working-dir', 'listed-files'];

// ---------------------------------------------------------------- helpers

type Rec = Record<string, unknown>;

function isRec(x: unknown): x is Rec {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}

class Report {
  readonly problems: string[] = [];
  add(path: string, msg: string): void {
    this.problems.push(`${path}: ${msg}`);
  }
}

function str(r: Report, o: Rec, key: string, path: string, required = true): void {
  const v = o[key];
  if (v === undefined) {
    if (required) r.add(`${path}.${key}`, 'missing');
  } else if (typeof v !== 'string') r.add(`${path}.${key}`, `must be a string, got ${typeof v}`);
}

function num(r: Report, o: Rec, key: string, path: string, required = true): void {
  const v = o[key];
  if (v === undefined) {
    if (required) r.add(`${path}.${key}`, 'missing');
  } else if (typeof v !== 'number' || !Number.isFinite(v)) r.add(`${path}.${key}`, 'must be a number');
}

function strList(r: Report, v: unknown, path: string): v is string[] {
  if (!Array.isArray(v)) {
    r.add(path, 'must be an array of strings');
    return false;
  }
  v.forEach((x, i) => {
    if (typeof x !== 'string') r.add(`${path}[${i}]`, 'must be a string');
  });
  return true;
}

// ---------------------------------------------------------------- conditions

interface Ctx {
  r: Report;
  stepIds: Set<string>;
  flagsRead: { flag: string; path: string }[];
}

function checkCondition(c: Ctx, cond: unknown, path: string): void {
  const { r } = c;
  if (!isRec(cond)) {
    r.add(path, 'condition must be an object');
    return;
  }
  const keys = Object.keys(cond);
  const main = keys.filter((k) => (CONDITION_KEYS as readonly string[]).includes(k));
  if (main.length === 0) {
    r.add(path, `unknown condition (keys: ${keys.join(', ') || 'none'}; expected one of ${CONDITION_KEYS.join(', ')})`);
    return;
  }
  if (main.length > 1) {
    r.add(path, `condition has more than one discriminating key (${main.join(', ')})`);
    return;
  }
  const kind = main[0] as (typeof CONDITION_KEYS)[number];
  for (const k of keys) {
    if (k !== kind && !CONDITION_MODIFIERS[kind].includes(k)) r.add(`${path}.${k}`, `unknown key for condition "${kind}"`);
  }
  const v = cond[kind];
  const at = `${path}.${kind}`;
  switch (kind) {
    case 'all':
    case 'any':
      if (!Array.isArray(v) || v.length === 0) r.add(at, 'must be a non-empty array of conditions');
      else v.forEach((x, i) => checkCondition(c, x, `${at}[${i}]`));
      break;
    case 'not':
      checkCondition(c, v, at);
      break;
    case 'printed':
      if (typeof v !== 'string') r.add(at, 'must be a string');
      if (cond.by !== undefined) strList(r, cond.by, `${path}.by`);
      break;
    case 'output':
      if (typeof v !== 'string') r.add(at, 'must be a string');
      if (cond.times !== undefined && (typeof cond.times !== 'number' || cond.times < 1)) r.add(`${path}.times`, 'must be a number >= 1');
      break;
    case 'used':
      if (strList(r, v, at) && v.length === 0) r.add(at, 'must not be empty');
      break;
    case 'ran':
      if (strList(r, v, at) && v.length === 0) r.add(at, 'must not be empty');
      if (cond.arg !== undefined) regex(r, cond.arg, `${path}.arg`);
      if (cond.code !== undefined && typeof cond.code !== 'number') r.add(`${path}.code`, 'must be a number');
      break;
    case 'raw':
      regex(r, v, at);
      break;
    case 'fact':
      if (typeof v !== 'string' || !FACTS.includes(v)) r.add(at, `unknown fact (expected ${FACTS.join(' or ')})`);
      break;
    case 'cwd':
    case 'dir':
    case 'missing':
      if (typeof v !== 'string' || !v.startsWith('/')) r.add(at, 'must be an absolute path');
      if (kind === 'cwd' && cond.orBelow !== undefined && typeof cond.orBelow !== 'boolean') r.add(`${path}.orBelow`, 'must be a boolean');
      break;
    case 'file':
      if (typeof v !== 'string' || !v.startsWith('/')) r.add(at, 'must be an absolute path');
      if (cond.contains !== undefined && typeof cond.contains !== 'string') r.add(`${path}.contains`, 'must be a string');
      if (cond.executable !== undefined && typeof cond.executable !== 'boolean') r.add(`${path}.executable`, 'must be a boolean');
      break;
    case 'process':
      if (typeof v !== 'string') r.add(at, 'must be a string');
      if (cond.alive !== undefined && typeof cond.alive !== 'boolean') r.add(`${path}.alive`, 'must be a boolean');
      break;
    case 'killed':
      if (typeof v !== 'string') r.add(at, 'must be a string');
      for (const k of ['signal', 'notSignal']) if (cond[k] !== undefined && typeof cond[k] !== 'number') r.add(`${path}.${k}`, 'must be a number');
      break;
    case 'flag':
      if (typeof v !== 'string') r.add(at, 'must be a string');
      else c.flagsRead.push({ flag: v, path: at });
      break;
    case 'stepDone':
      if (typeof v !== 'string') r.add(at, 'must be a string');
      else if (!c.stepIds.has(v)) r.add(at, `unknown step id "${v}"`);
      break;
  }
}

function regex(r: Report, v: unknown, path: string): void {
  if (typeof v !== 'string') r.add(path, 'must be a string (regular expression)');
  else if (compileRegex(v) === null) r.add(path, `invalid regular expression ${JSON.stringify(v)}`);
}

// ---------------------------------------------------------------- file system

type Found = 'file' | 'dir' | null;

/** What lies at `path` in the scenario's file system tree at the start. */
function lookup(fs: Rec, path: string): Found {
  const parts = path.split('/').filter(Boolean);
  let node: unknown = { type: 'dir', children: fs };
  for (const part of parts) {
    if (!isRec(node) || node.type !== 'dir' || !isRec(node.children)) return null;
    node = node.children[part];
    if (node === undefined) return null;
  }
  return isRec(node) && node.type === 'dir' ? 'dir' : 'file';
}

function checkFsNode(r: Report, node: unknown, path: string): void {
  if (typeof node === 'string') return;
  if (!isRec(node)) {
    r.add(path, 'file system node must be a string or an object');
    return;
  }
  for (const k of ['owner', 'group']) str(r, node, k, path, false);
  num(r, node, 'mode', path, false);
  switch (node.type) {
    case 'file':
      str(r, node, 'content', path);
      break;
    case 'dir':
      if (!isRec(node.children)) r.add(`${path}.children`, 'must be an object');
      else for (const [name, child] of Object.entries(node.children)) checkFsNode(r, child, `${path}.children[${JSON.stringify(name)}]`);
      break;
    case 'log':
      num(r, node, 'seed', path);
      num(r, node, 'lines', path);
      str(r, node, 'host', path);
      if (node.templates === undefined) r.add(`${path}.templates`, 'missing');
      else if (strList(r, node.templates, `${path}.templates`) && node.templates.length === 0) r.add(`${path}.templates`, 'must not be empty');
      if (node.inject !== undefined) {
        if (!isRec(node.inject)) r.add(`${path}.inject`, 'must be an object');
        else {
          for (const [i, line] of Object.entries(node.inject)) {
            if (!/^\d+$/.test(i)) r.add(`${path}.inject[${JSON.stringify(i)}]`, 'key must be a line index');
            else if (typeof node.lines === 'number' && Number(i) >= node.lines) r.add(`${path}.inject[${i}]`, `line index outside 0..${node.lines - 1}`);
            if (typeof line !== 'string') r.add(`${path}.inject[${JSON.stringify(i)}]`, 'must be a string');
          }
        }
      }
      break;
    default:
      r.add(`${path}.type`, `unknown node type ${JSON.stringify(node.type)} (expected file, dir or log)`);
  }
}

// ---------------------------------------------------------------- pieces

function checkDisks(r: Report, v: unknown, path: string): void {
  if (!Array.isArray(v)) {
    r.add(path, 'must be an array');
    return;
  }
  v.forEach((d, i) => {
    const p = `${path}[${i}]`;
    if (!isRec(d)) return r.add(p, 'must be an object');
    str(r, d, 'filesystem', p);
    str(r, d, 'mount', p);
    num(r, d, 'sizeKb', p);
    num(r, d, 'usedKb', p);
  });
}

function checkRadio(r: Report, v: unknown, path: string): void {
  if (!isRec(v)) return r.add(path, 'must be an object {from, text}');
  if (v.from !== 'alex') r.add(`${path}.from`, 'must be "alex"');
  str(r, v, 'text', path);
}

function checkArgTest(r: Report, t: unknown, path: string): void {
  if (!isRec(t)) return r.add(path, 'must be an object');
  if (!Number.isInteger(t.arg) || (t.arg as number) < 0) r.add(`${path}.arg`, 'must be a non-negative integer');
  const kinds = ['is', 'missing', 'digits'].filter((k) => k in t);
  if (kinds.length !== 1) return r.add(path, `unknown arg test (needs exactly one of is, missing, digits)`);
  if (kinds[0] === 'is' && typeof t.is !== 'string') strList(r, t.is, `${path}.is`);
  if (kinds[0] === 'missing' && t.missing !== true) r.add(`${path}.missing`, 'must be true');
  if (kinds[0] === 'digits' && !(typeof t.digits === 'string' && /^\d+$/.test(t.digits))) r.add(`${path}.digits`, 'must be a string of digits');
}

function checkCommand(c: Ctx, cmd: unknown, path: string, setFlags: Set<string>): void {
  const { r } = c;
  if (!isRec(cmd)) return r.add(path, 'must be an object');
  str(r, cmd, 'name', path);
  str(r, cmd, 'usage', path);
  if (!isRec(cmd.man)) r.add(`${path}.man`, 'missing or not an object');
  else {
    for (const k of ['name', 'summary', 'synopsis', 'description']) str(r, cmd.man, k, `${path}.man`);
    if (cmd.man.examples !== undefined) strList(r, cmd.man.examples, `${path}.man.examples`);
  }
  if (!Array.isArray(cmd.rules) || cmd.rules.length === 0) return r.add(`${path}.rules`, 'must be a non-empty array');
  cmd.rules.forEach((rule: unknown, i: number) => {
    const p = `${path}.rules[${i}]`;
    if (!isRec(rule)) return r.add(p, 'must be an object');
    if (rule.args !== undefined) {
      if (!Array.isArray(rule.args)) r.add(`${p}.args`, 'must be an array');
      else rule.args.forEach((t, j) => checkArgTest(r, t, `${p}.args[${j}]`));
    }
    if (rule.when !== undefined) checkCondition(c, rule.when, `${p}.when`);
    if (!Array.isArray(rule.output)) r.add(`${p}.output`, 'must be an array of lines');
    else {
      rule.output.forEach((line: unknown, j: number) => {
        const lp = `${p}.output[${j}]`;
        if (typeof line === 'string') return;
        if (!isRec(line) || !('if' in line)) return r.add(lp, 'must be a string or {if, then, else}');
        checkCondition(c, line.if, `${lp}.if`);
        str(r, line, 'then', lp);
        str(r, line, 'else', lp);
      });
    }
    num(r, rule, 'code', p, false);
    if (rule.set !== undefined && strList(r, rule.set, `${p}.set`)) for (const f of rule.set as string[]) setFlags.add(f);
  });
}

// ---------------------------------------------------------------- entry point

/** Problems of a scenario as human-readable lines with a path; an empty list means it is valid. */
export function validateScenario(x: unknown): string[] {
  const r = new Report();
  if (!isRec(x)) return ['$: scenario must be an object'];
  if (x.format !== SCENARIO_FORMAT) r.add('format', `must be ${SCENARIO_FORMAT}, got ${JSON.stringify(x.format)}`);
  for (const k of ['id', 'name', 'tagline', 'intro', 'outro']) str(r, x, k, '$');
  if (typeof x.id === 'string' && x.id === '') r.add('id', 'must not be empty');
  if (!SECTORS.includes(x.sector as number)) r.add('sector', `must be one of ${SECTORS.join(', ')}`);
  for (const k of ['radioIntro', 'radioOutro']) if (x[k] !== undefined) checkRadio(r, x[k], k);

  // ids first: conditions refer to steps
  const steps = Array.isArray(x.steps) ? x.steps : [];
  if (!Array.isArray(x.steps) || steps.length === 0) r.add('steps', 'must be a non-empty array');
  const stepIds = new Set<string>();
  const seen = new Map<string, string>();
  const claim = (id: unknown, path: string): void => {
    if (typeof id !== 'string' || id === '') return;
    const first = seen.get(id);
    if (first) r.add(path, `duplicate id "${id}" (first used at ${first})`);
    else seen.set(id, path);
  };
  steps.forEach((s: unknown, i) => {
    if (isRec(s) && typeof s.id === 'string') stepIds.add(s.id);
    claim(isRec(s) ? s.id : undefined, `steps[${i}].id`);
  });
  const feedback = Array.isArray(x.feedback) ? x.feedback : [];
  const evidence = Array.isArray(x.evidence) ? x.evidence : [];
  feedback.forEach((f: unknown, i) => claim(isRec(f) ? f.id : undefined, `feedback[${i}].id`));
  evidence.forEach((e: unknown, i) => claim(isRec(e) ? e.id : undefined, `evidence[${i}].id`));

  const c: Ctx = { r, stepIds, flagsRead: [] };
  const setFlags = new Set<string>();

  // system
  if (!isRec(x.system)) r.add('system', 'missing or not an object');
  else {
    const sys = x.system;
    for (const k of ['hostname', 'user', 'home']) str(r, sys, k, 'system');
    if (sys.env !== undefined) {
      if (!isRec(sys.env)) r.add('system.env', 'must be an object of strings');
      else for (const [k, v] of Object.entries(sys.env)) if (typeof v !== 'string') r.add(`system.env.${k}`, 'must be a string');
    }
    if (sys.disks !== undefined) checkDisks(r, sys.disks, 'system.disks');
    if (sys.processes !== undefined) {
      if (!Array.isArray(sys.processes)) r.add('system.processes', 'must be an array');
      else {
        sys.processes.forEach((p: unknown, i) => {
          const pp = `system.processes[${i}]`;
          if (!isRec(p)) return r.add(pp, 'must be an object');
          num(r, p, 'pid', pp);
          str(r, p, 'user', pp);
          str(r, p, 'command', pp);
        });
      }
    }
    if (!isRec(sys.fs)) r.add('system.fs', 'missing or not an object');
    else for (const [name, node] of Object.entries(sys.fs)) checkFsNode(r, node, `system.fs[${JSON.stringify(name)}]`);
  }
  const fsRoot = isRec(x.system) && isRec(x.system.fs) ? x.system.fs : null;

  // commands
  if (x.commands !== undefined) {
    if (!Array.isArray(x.commands)) r.add('commands', 'must be an array');
    else {
      const names = new Set<string>();
      x.commands.forEach((cmd: unknown, i) => {
        checkCommand(c, cmd, `commands[${i}]`, setFlags);
        if (isRec(cmd) && typeof cmd.name === 'string') {
          if (names.has(cmd.name)) r.add(`commands[${i}].name`, `duplicate command "${cmd.name}"`);
          names.add(cmd.name);
        }
      });
    }
  }

  // steps
  steps.forEach((s: unknown, i) => {
    const p = `steps[${i}]`;
    if (!isRec(s)) return r.add(p, 'must be an object');
    for (const k of ['id', 'title', 'brief', 'why']) str(r, s, k, p);
    if (typeof s.id === 'string' && s.id === '') r.add(`${p}.id`, 'must not be empty');
    if (!Array.isArray(s.hints) || s.hints.length !== 3) r.add(`${p}.hints`, `must contain exactly 3 strings, got ${Array.isArray(s.hints) ? s.hints.length : typeof s.hints}`);
    else strList(r, s.hints, `${p}.hints`);
    if (s.teaches === undefined) r.add(`${p}.teaches`, 'missing (use [] for none)');
    else strList(r, s.teaches, `${p}.teaches`);
    str(r, s, 'solution', p, false);
    if (s.needs !== undefined && strList(r, s.needs, `${p}.needs`)) {
      (s.needs as string[]).forEach((path, j) => {
        if (!path.startsWith('/')) r.add(`${p}.needs[${j}]`, `must be an absolute path, got "${path}"`);
        else if (fsRoot && lookup(fsRoot, path) === null) r.add(`${p}.needs[${j}]`, `"${path}" does not exist in system.fs at the start`);
        else if (fsRoot && lookup(fsRoot, path) !== 'file') r.add(`${p}.needs[${j}]`, `"${path}" must be a file`);
      });
    }
    if (s.done === undefined) r.add(`${p}.done`, 'missing');
    else checkCondition(c, s.done, `${p}.done`);
    if (s.effects !== undefined) {
      if (!Array.isArray(s.effects)) r.add(`${p}.effects`, 'must be an array');
      else {
        s.effects.forEach((e: unknown, j) => {
          const ep = `${p}.effects[${j}]`;
          if (!isRec(e)) return r.add(ep, 'must be an object');
          if (!(FX_IDS as readonly unknown[]).includes(e.fx)) r.add(`${ep}.fx`, `unknown fx id ${JSON.stringify(e.fx)}`);
          str(r, e, 'cam', ep, false);
          if (e.sound !== undefined && !(STEP_SOUNDS as readonly unknown[]).includes(e.sound)) r.add(`${ep}.sound`, `unknown sound ${JSON.stringify(e.sound)}`);
        });
      }
    }
    if (s.setDisks !== undefined) checkDisks(r, s.setDisks, `${p}.setDisks`);
    if (s.mistakes !== undefined) {
      if (!Array.isArray(s.mistakes)) r.add(`${p}.mistakes`, 'must be an array');
      else {
        s.mistakes.forEach((m: unknown, j) => {
          const mp = `${p}.mistakes[${j}]`;
          if (!isRec(m)) return r.add(mp, 'must be an object');
          checkCondition(c, m.when, `${mp}.when`);
          str(r, m, 'say', mp);
        });
      }
    }
    if (s.radio !== undefined) checkRadio(r, s.radio, `${p}.radio`);
  });

  // feedback and evidence
  feedback.forEach((f: unknown, i) => {
    const p = `feedback[${i}]`;
    if (!isRec(f)) return r.add(p, 'must be an object');
    str(r, f, 'id', p);
    checkCondition(c, f.when, `${p}.when`);
    if (f.pulse !== undefined && !(PULSE_IDS as readonly unknown[]).includes(f.pulse)) r.add(`${p}.pulse`, `unknown pulse id ${JSON.stringify(f.pulse)}`);
    if (f.sound !== undefined && !(SFX_NAMES as readonly unknown[]).includes(f.sound)) r.add(`${p}.sound`, `unknown sound ${JSON.stringify(f.sound)}`);
  });
  if (x.feedback !== undefined && !Array.isArray(x.feedback)) r.add('feedback', 'must be an array');
  evidence.forEach((e: unknown, i) => {
    const p = `evidence[${i}]`;
    if (!isRec(e)) return r.add(p, 'must be an object');
    str(r, e, 'id', p);
    str(r, e, 'label', p);
    checkCondition(c, e.found, `${p}.found`);
    checkRadio(r, e.radio, `${p}.radio`);
  });
  if (x.evidence !== undefined && !Array.isArray(x.evidence)) r.add('evidence', 'must be an array');

  // flags that are read but never set
  for (const { flag, path } of c.flagsRead) {
    if (!setFlags.has(flag)) r.add(path, `flag "${flag}" is never set by any command rule`);
  }
  return r.problems;
}
