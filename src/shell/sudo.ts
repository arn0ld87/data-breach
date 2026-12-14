import type { ExecResult } from './types';
import type { RunEnv } from './ctx';
import type { Pipeline } from './parser';
import { wordIs } from './parser';
import type { ShellHost } from './host';
import type { IO } from './exec-types';
import { trimNl } from './exec-types';
import type { Registry } from './registry';
import { NO_SUDO } from './registry';
import { builtinMan, renderUsage } from './man';

export type SudoHost = Pick<ShellHost, 'user' | 'hostname' | 'cwdPath' | 'sudoPassword' | 'sudoAuthed' | 'emit'>;
/** Runs an argv through the command dispatcher. */
export type Invoker = (argv: string[], io: IO, env: RunEnv) => number;

/** The prompt shown while a sudo password is pending. */
export function sudoPrompt(user: string): ExecResult['prompt'] {
  return { kind: 'password', text: `[sudo] password for ${user}: ` };
}

/** The `sudo` command and the password-gate checks that go with it. */
export class SudoFlow {
  constructor(
    private readonly sh: SudoHost,
    private readonly registry: Registry,
    private readonly invoke: Invoker,
  ) {}

  sudoNeedsPassword(env: RunEnv): boolean {
    return this.sh.sudoPassword !== undefined && !this.sh.sudoAuthed && !env.root;
  }

  needsPrompt(p: Pipeline, env: RunEnv): boolean {
    if (!this.sudoNeedsPassword(env)) return false;
    for (const cmd of p.cmds) {
      const w = cmd.words;
      if (!w[0] || !wordIs(w[0], 'sudo')) continue;
      const a = w[1];
      if (!a) continue;
      if (['-k', '-K', '-h', '--help', '-V', '--version'].some((x) => wordIs(a, x))) continue;
      return true;
    }
    return false;
  }

  // ------------------------------------------------------------ sudo

  sudoCmd(args: string[], io: IO, env: RunEnv): number {
    const record = (code: number, out = '') =>
      this.sh.emit('command', { name: 'sudo', args, code, stdout: trimNl(out), sudo: false, piped: env.piped, raw: env.raw, cwd: this.sh.cwdPath });
    let i = 0;
    let list = false;
    let reset = false;
    let validate = false;
    let shell = false;
    for (; i < args.length; i++) {
      const a = args[i];
      if (a === '--') {
        i++;
        break;
      }
      if (!a.startsWith('-') || a === '-') break;
      if (a === '-u') {
        const u = args[++i];
        if (u !== 'root' && u !== undefined) {
          io.err(`sudo: running commands as ${u} is not permitted on this console\n`);
          record(1);
          return 1;
        }
        continue;
      }
      if (a === '-h' || a === '--help') {
        const t = renderUsage(builtinMan('sudo')!) + '\n';
        io.out(t);
        record(0, t);
        return 0;
      }
      if (a === '-V' || a === '--version') {
        io.out('Sudo version 1.9.15p5\n');
        record(0);
        return 0;
      }
      for (const ch of a.slice(1)) {
        if (ch === 'l') list = true;
        else if (ch === 'k' || ch === 'K') reset = true;
        else if (ch === 'v') validate = true;
        else if (ch === 'i' || ch === 's') shell = true;
        else if (ch === 'E' || ch === 'H' || ch === 'S' || ch === 'n') continue;
        else {
          io.err(`sudo: invalid option -- '${ch}'\nusage: sudo -h | -K | -k | -V\nusage: sudo [-u user] command [arg ...]\n`);
          record(1);
          return 1;
        }
      }
    }
    const rest = args.slice(i);
    if (reset) {
      this.sh.sudoAuthed = false;
      if (!rest.length && !list) {
        record(0);
        return 0;
      }
    }
    if (!list && !validate && !shell && !rest.length) {
      io.err('usage: sudo -h | -K | -k | -V\nusage: sudo -v [-ABkNnS] [-g group] [-h host] [-p prompt] [-u user]\nusage: sudo -l [-ABkNnS] [-g group] [-h host] [-p prompt] [-U user] [-u user] [command [arg ...]]\nusage: sudo [-ABbEHkNnPS] [-C num] [-D directory] [-g group] [-h host] [-p prompt] [-R directory] [-T timeout] [-u user] [VAR=value] [-i | -s] [command [arg ...]]\n');
      record(1);
      return 1;
    }
    if (this.sudoNeedsPassword(env)) {
      io.err('sudo: a terminal is required to read the password; either use the -S option to read from standard input or configure an askpass helper\nsudo: a password is required\n');
      record(1);
      return 1;
    }
    if (validate && !rest.length) {
      record(0);
      return 0;
    }
    if (list) {
      const t =
        `Matching Defaults entries for ${this.sh.user} on ${this.sh.hostname}:\n    env_reset, mail_badpass, secure_path=/usr/local/sbin\\:/usr/local/bin\\:/usr/sbin\\:/usr/bin\\:/sbin\\:/bin, use_pty\n\n` +
        `User ${this.sh.user} may run the following commands on ${this.sh.hostname}:\n    (ALL : ALL) ALL\n`;
      io.out(t);
      record(0, t);
      return 0;
    }
    if (shell || ['su', 'bash', 'sh', 'zsh'].includes(rest[0]) && rest.length === 1) {
      io.err('sudo: interactive root shells are disabled on this emergency console.\nRun single commands as root: sudo COMMAND\n');
      record(1);
      return 1;
    }
    const cmd = rest[0];
    if (cmd === 'sudo') return this.sudoCmd(rest.slice(1), io, { ...env, root: true, sudo: true });
    if (!this.registry.exists(cmd) || NO_SUDO.has(cmd)) {
      io.err(`sudo: ${cmd}: command not found\n`);
      this.sh.emit('command', { name: cmd, args: rest.slice(1), code: 1, stdout: '', sudo: true, piped: env.piped, raw: env.raw, cwd: this.sh.cwdPath });
      return 1;
    }
    return this.invoke(rest, io, { ...env, root: true, sudo: true });
  }
}
