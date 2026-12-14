import type { CmdCtx, CmdDef } from './ctx';
import { getopt } from './ctx';
import type { ShellHost } from './host';
import type { VNode } from './vfs';
import type { Engine } from './engine';
import type { Registry } from './registry';
import { HELP_CATEGORIES, renderMan, renderUsage } from './man';
import { errMsg } from './util';

export type BuiltinsHost = Pick<ShellHost, 'vfs' | 'cwdPath'>;

/** Commands that need shell internals: bash/sh/source/. (script runners), man and help. */
export function makeShellCommands(engine: Engine, sh: BuiltinsHost, registry: Registry): Record<string, CmdDef> {
  const runInterp = (c: CmdCtx, source: boolean): number => {
    const prog = c.name;
    if (!source && (c.args[0] === '-c')) {
      if (c.args[1] === undefined) {
        c.err(`${prog}: -c: option requires an argument\n`);
        return 2;
      }
      return engine.runLine(c.args[1], { ...c.env, depth: c.env.depth + 1, params: [prog, ...c.args.slice(2)] }, { out: c.out, err: c.err, stdoutTerm: c.stdoutTerm });
    }
    const file = c.args.find((a) => !a.startsWith('-') || a === '-');
    if (file === undefined) {
      if (source) {
        c.err(`bash: ${prog}: filename argument required\n${prog}: usage: ${prog} filename [arguments]\n`);
        return 2;
      }
      if (!c.stdinTerm) return engine.runScript(c.stdin, prog, [], c, c.env, false);
      c.err(`${prog}: nested interactive shells are not available on this emergency console\n`);
      return 1;
    }
    const idx = c.args.indexOf(file);
    const fargs = c.args.slice(idx + 1);
    const abs = sh.vfs.norm(file, sh.cwdPath);
    let node: VNode;
    try {
      node = sh.vfs.lookup(abs, c.user, true);
    } catch (e) {
      c.err(source ? `bash: ${file}: ${errMsg(e)}\n` : `${prog}: ${file}: ${errMsg(e)}\n`);
      return source ? 1 : 127;
    }
    if (node.kind === 'dir') {
      c.err(source ? `bash: ${file}: is a directory\n` : `${prog}: ${file}: Is a directory\n`);
      return source ? 1 : 126;
    }
    if (node.kind !== 'file') return 1;
    if (node.program === undefined && !sh.vfs.can(node, c.user, 'r')) {
      c.err(`${source ? 'bash' : prog}: ${file}: Permission denied\n`);
      return 126;
    }
    return engine.runFile(node, abs, file, fargs, c, c.env, source);
  };
  return {
    bash: { noHelp: true, fn: (c) => runInterp(c, false) },
    sh: { noHelp: true, fn: (c) => runInterp(c, false) },
    source: { builtin: true, fn: (c) => runInterp(c, true) },
    '.': { builtin: true, fn: (c) => runInterp(c, true) },
    man: {
      fn: (c) => {
        const p = getopt(c, { flags: 'kfa' });
        if (!p) return 1;
        if (!p.rest.length) {
          c.err('What manual page do you want?\nFor example, try \'man man\'.\n');
          return 1;
        }
        let code = 0;
        const pages: string[] = [];
        for (const n of p.rest) {
          if (p.o.k || p.o.f) {
            const e = registry.manEntry(n);
            if (e) pages.push(`${n} (1)${' '.repeat(Math.max(1, 14 - n.length))}- ${e.summary}`);
            else {
              c.err(`${n}: nothing appropriate.\n`);
              code = 16;
            }
            continue;
          }
          const e = registry.manEntry(n);
          if (!e) {
            c.err(`No manual entry for ${n}\n`);
            code = 16;
            continue;
          }
          pages.push(renderMan(e));
        }
        if (pages.length) c.out(pages.join('\n\n') + '\n');
        return code;
      },
    },
    help: {
      builtin: true,
      fn: (c) => {
        if (c.args.length) {
          const e = registry.manEntry(c.args[0]);
          if (!e) {
            c.err(`bash: help: no help topics match \`${c.args[0]}'.  Try \`help help' or \`man -k ${c.args[0]}' or \`info ${c.args[0]}'.\n`);
            return 1;
          }
          c.out(renderUsage(e) + '\n');
          return 0;
        }
        const lines = ['FacilityOS emergency console - available commands', ''];
        const row = (n: string) => {
          const e = registry.manEntry(n);
          return `  ${n.padEnd(10)}${e ? e.summary : ''}`;
        };
        for (const [cat, names] of HELP_CATEGORIES) {
          lines.push(`${cat}:`);
          for (const n of names) if (registry.commands[n]) lines.push(row(n));
          lines.push('');
        }
        if (registry.custom.size) {
          lines.push('Station tools:');
          for (const n of [...registry.custom.keys()].sort()) lines.push(row(n));
          lines.push('');
        }
        lines.push("Use 'man COMMAND' for a manual page and 'COMMAND --help' for a short usage.");
        lines.push('Operators: |  >  >>  <  2>  2>&1  &&  ||  ;   Run scripts with ./script.sh');
        c.out(lines.join('\n') + '\n');
        return 0;
      },
    },
  };
}
