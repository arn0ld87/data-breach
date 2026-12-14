import { vi } from 'vitest';
import { fakeStorage } from './env.ts';
import type { FxId, SectorId } from '../../src/world/api.ts';
import type { TerminalBackend } from '../../src/ui/terminal.ts';
import type { ExecResult } from '../../src/shell/types.ts';

vi.mock('../../src/ui/ui.ts', () => ({ Ui: class {}, sleep: () => Promise.resolve() }));

const { Game, STATIONS } = await import('../../src/game/game.ts');
export { STATIONS };

type Call = [name: string, ...args: unknown[]];

/** Object whose unknown methods do nothing but are written to `calls`. */
function recorder<T extends object>(known: T, calls: Call[]): T {
  return new Proxy(known, {
    get(target, prop) {
      if (prop in target) return (target as Record<string | symbol, unknown>)[prop];
      if (typeof prop !== 'string' || prop === 'then') return undefined;
      return (...args: unknown[]) => void calls.push([prop, ...args]);
    },
  });
}

export const SUDO_PASSWORD = 'kernel09';

/** The game wired to fakes for world, audio and UI; the shells and station logic are real. */
export class Harness {
  readonly worldCalls: Call[] = [];
  readonly audioCalls: Call[] = [];
  readonly uiCalls: Call[] = [];
  readonly fx = new Set<FxId>();
  readonly said: string[] = [];
  private sector: SectorId = 1;
  private onSector: (s: SectorId) => void = () => {};
  private backend: TerminalBackend | null = null;
  readonly game: InstanceType<typeof Game>;

  constructor() {
    const world = recorder(
      {
        onSectorChange: (cb: (s: SectorId) => void) => void (this.onSector = cb),
        fx: (id: FxId) => {
          this.fx.add(id);
          this.worldCalls.push(['fx', id]);
        },
        hasFx: (id: FxId) => this.fx.has(id),
        applyInstant: (ids: FxId[]) => ids.forEach((id) => this.fx.add(id)),
        reset: () => this.fx.clear(),
        getCurrentSector: () => this.sector,
        teleportToSector: (s: SectorId) => void (this.sector = s),
        isPointerLocked: () => false,
        getFocused: () => null,
        debug: { getPose: () => ({}), setPose: () => {}, viewpoint: () => ({}) },
      },
      this.worldCalls,
    );
    const audio = recorder({ isMuted: () => false }, this.audioCalls);
    const terminal = {
      show: (b: TerminalBackend) => void (this.backend = b),
      hide: () => void (this.backend = null),
      isOpen: () => this.backend !== null,
      reset: () => {},
      focus: () => {},
    };
    const ui = recorder(
      {
        terminal,
        isCheatsOpen: () => false,
        isMenuOpen: () => false,
        isVictoryOpen: () => false,
        say: (line: string | { text: string }) => void this.said.push(typeof line === 'string' ? line : line.text),
      },
      this.uiCalls,
    );
    this.game = new Game(world as never, audio as never, ui as never);
  }

  /** Fresh storage and a new game, standing in sector 1. */
  static start(): Harness {
    fakeStorage.clear();
    const h = new Harness();
    h.game.newGame();
    return h;
  }

  /** Walk into a sector and open its terminal. */
  enter(sector: SectorId): void {
    this.game.closeTerminal();
    this.sector = sector;
    this.onSector(sector);
    this.game.openTerminal(sector);
    if (!this.backend) throw new Error(`no terminal in sector ${sector}`);
  }

  /** Type one line into the open terminal; answers a sudo prompt. Returns what the terminal printed. */
  async type(line: string): Promise<string> {
    if (!this.backend) throw new Error('terminal is closed');
    let res: ExecResult = this.backend.exec(line);
    let output = res.output;
    if (res.prompt?.kind === 'password') {
      res = this.backend.answer(SUDO_PASSWORD);
      output += res.output;
    }
    await this.settle();
    return output;
  }

  /** Let the step evaluation and queued world effects run. */
  async settle(): Promise<void> {
    for (let i = 0; i < 3; i++) await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }

  get state(): { done: string[]; current: string | null; fx: FxId[]; won: boolean; unlocked: string[]; evidence: string[]; arrived: number[] } {
    return this.game.debugState() as never;
  }

  done(id: string): boolean {
    return this.state.done.includes(id);
  }

  /** Solve every step of a station with its third hint. */
  async solveStation(sector: SectorId): Promise<void> {
    this.enter(sector);
    for (const step of STATIONS[sector - 1].steps) {
      await this.type(step.id === 's3-sudo' ? 'sudo kill -9 7421' : step.hints[2].replace(/^Tippe:\s*/, ''));
      if (!this.done(step.id)) throw new Error(`hint did not solve ${step.id}`);
    }
  }

  /** Solve the station's steps before `stepId`, leaving the terminal open at that step. */
  async arriveAt(stepId: string): Promise<void> {
    for (const st of STATIONS) {
      if (!st.steps.some((s) => s.id === stepId)) {
        await this.solveStation(st.sector);
        continue;
      }
      this.enter(st.sector);
      for (const step of st.steps) {
        if (step.id === stepId) return;
        await this.type(step.id === 's3-sudo' ? 'sudo kill -9 7421' : step.hints[2].replace(/^Tippe:\s*/, ''));
      }
    }
    throw new Error(`unknown step ${stepId}`);
  }
}
