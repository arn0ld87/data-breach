import type { ExecResult } from './types';
import type { RunEnv } from './ctx';
import type { ListItem } from './parser';
import { ParseError, parse } from './parser';
import type { ShellHost } from './host';
import type { Base, Pending } from './exec-types';
import { trimNl } from './exec-types';
import type { Engine } from './engine';
import { sudoPrompt } from './sudo';
import { errMsg } from './util';

export type SessionHost = Pick<ShellHost, 'user' | 'hist' | 'histOffset' | 'lastCode' | 'cwdPath' | 'sudoPassword' | 'sudoAuthed' | 'emit'>;

/** Top-level command lines: result buffering, history and the sudo password prompt flow. */
export class Session {
  private pending: Pending | null = null;
  private chunks: string[] = [];
  private clearFlag = false;
  private followRes: { lines: string[]; intervalMs: number } | null = null;
  /** Remembers where a line paused for the sudo password. */
  private readonly pause = (p: Pending): void => {
    this.pending = p;
  };

  constructor(
    private readonly sh: SessionHost,
    private readonly engine: Engine,
  ) {}

  setFollow(lines: string[]): void {
    this.followRes = { lines, intervalMs: 700 };
  }

  requestClear(): void {
    this.clearFlag = true;
    this.chunks.length = 0;
  }

  private topBase(): Base {
    return { out: (s) => this.chunks.push(s), err: (s) => this.chunks.push(s), stdoutTerm: true };
  }

  private topEnv(raw: string): RunEnv {
    return { root: false, depth: 0, params: ['bash'], piped: false, raw, sudo: false };
  }

  private beginResult(): void {
    this.chunks = [];
    this.clearFlag = false;
    this.followRes = null;
  }

  private finish(code: number, prompt?: ExecResult['prompt']): ExecResult {
    const res: ExecResult = { output: trimNl(this.chunks.join('')), code };
    if (this.clearFlag) res.clear = true;
    if (this.followRes) res.follow = this.followRes;
    if (prompt) res.prompt = prompt;
    this.chunks = [];
    return res;
  }

  exec(line: string): ExecResult {
    try {
      this.pending = null;
      this.beginResult();
      if (line.trim()) {
        this.sh.hist.push(line);
        if (this.sh.hist.length > 1000) {
          this.sh.histOffset += this.sh.hist.length - 1000;
          this.sh.hist.splice(0, this.sh.hist.length - 1000);
        }
      }
      let items: ListItem[];
      try {
        items = parse(line);
      } catch (e) {
        if (e instanceof ParseError) {
          this.sh.lastCode = 2;
          this.chunks.push(e.message + '\n');
          return this.finish(2);
        }
        throw e;
      }
      const env = this.topEnv(line);
      const r = this.engine.runItems(items, 0, this.sh.lastCode, false, env, this.topBase(), this.pause);
      if (r.paused) return this.finish(0, sudoPrompt(this.sh.user));
      return this.finish(r.code);
    } catch (e) {
      this.chunks = [];
      this.sh.lastCode = 1;
      return { output: `bash: internal error: ${errMsg(e)}`, code: 1 };
    }
  }

  answerPrompt(input: string): ExecResult {
    try {
      const p = this.pending;
      if (!p) return { output: '', code: this.sh.lastCode };
      this.beginResult();
      if (input === this.sh.sudoPassword) {
        this.pending = null;
        this.sh.sudoAuthed = true;
        const r = this.engine.runItems(p.items, p.idx, p.code, true, p.env, this.topBase(), this.pause);
        if (r.paused) return this.finish(0, sudoPrompt(this.sh.user));
        return this.finish(r.code);
      }
      p.attempts++;
      if (p.attempts < 3) {
        this.chunks.push('Sorry, try again.\n');
        return this.finish(1, sudoPrompt(this.sh.user));
      }
      this.pending = null;
      this.chunks.push('sudo: 3 incorrect password attempts\n');
      this.sh.lastCode = 1;
      this.sh.emit('command', { name: 'sudo', args: [], code: 1, stdout: '', sudo: false, piped: false, raw: p.env.raw, cwd: this.sh.cwdPath });
      const r = this.engine.runItems(p.items, p.idx + 1, 1, false, p.env, this.topBase(), this.pause);
      if (r.paused) return this.finish(0, sudoPrompt(this.sh.user));
      return this.finish(r.code);
    } catch (e) {
      this.pending = null;
      return { output: `bash: internal error: ${errMsg(e)}`, code: 1 };
    }
  }

  cancelPrompt(): void {
    this.pending = null;
  }
}
