import type { ManEntry, ProgramHandler } from './types';
import type { CmdDef } from './ctx';
import type { Vfs } from './vfs';
import { builtinMan } from './man';

export const NO_SUDO = new Set(['cd', 'export', 'unset', 'source', '.', 'history', 'exit', 'logout', 'type']);
const KEYWORDS = new Set(['if', 'then', 'else', 'elif', 'fi', 'for', 'while', 'until', 'do', 'done', 'case', 'esac', 'function', 'in']);
const SBIN = new Set(['killall', 'reboot', 'shutdown']);

/** Command lookup: built-in commands, game-registered commands and file programs. */
export class Registry {
  commands: Record<string, CmdDef> = {};
  readonly programs = new Map<string, ProgramHandler>();
  readonly custom = new Map<string, { handler: ProgramHandler; man?: ManEntry }>();

  commandNames(): string[] {
    const names = new Set([...Object.keys(this.commands), ...this.custom.keys()]);
    return [...names].sort();
  }

  exists(name: string): boolean {
    return name.includes('/') || this.custom.has(name) || !!this.commands[name];
  }

  /** Where a command name resolves: absolute path, 'builtin', 'keyword' or null. */
  locate(name: string, forType: boolean, vfs: Vfs, cwd: string): string | null {
    if (name.includes('/')) {
      const n = vfs.tryGet(vfs.norm(name, cwd));
      return n && n.kind === 'file' && (n.mode & 0o111) !== 0 ? name : null;
    }
    if (forType && KEYWORDS.has(name)) return 'keyword';
    if (this.custom.has(name)) return `/usr/local/bin/${name}`;
    const def = this.commands[name];
    if (!def) return null;
    if (forType && def.builtin) return 'builtin';
    if (NO_SUDO.has(name)) return forType ? 'builtin' : null;
    return SBIN.has(name) ? `/usr/sbin/${name}` : `/usr/bin/${name}`;
  }

  manEntry(name: string): ManEntry | null {
    const c = this.custom.get(name);
    if (c) return c.man ?? null;
    if (!this.commands[name]) return null;
    return builtinMan(name);
  }
}
