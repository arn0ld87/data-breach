import { createShell, restoreShell } from '../shell/index.ts';
import type { CommandRecord, ExecResult, KillRecord, ProgramRecord, Shell, ShellSnapshot } from '../shell/types.ts';
import type { FxId, Interactable, SectorId, World } from '../world/api.ts';
import type { AudioApi } from '../audio/api.ts';
import type { TerminalBackend } from '../ui/terminal.ts';
import { Ui, sleep } from '../ui/ui.ts';
import { Voice } from './voice.ts';
import type { Evidence, ExecContext, RadioLine, Station, Step, StepEffect } from './types.ts';
import { station1 } from './station1.ts';
import { station2 } from './station2.ts';
import { station3 } from './station3.ts';
import { CHEATSHEET } from './cheatsheet.ts';
import { SANDBOX_BANNER, sandboxOptions } from './sandbox.ts';
import { missingFor, solutionOf } from './checks.ts';

const SAVE_KEY = 'data-breach.save.v1';
const SANDBOX_KEY = 'data-breach.sandbox.v1';
const MUTE_KEY = 'data-breach.muted';

// The game was called "Kernel Breach" before; carry saves made under that name over once.
try {
  for (const key of [SAVE_KEY, SANDBOX_KEY, MUTE_KEY]) {
    const old = key.replace('data-breach', 'kernel-breach');
    const value = localStorage.getItem(old);
    if (value !== null && localStorage.getItem(key) === null) localStorage.setItem(key, value);
    localStorage.removeItem(old);
  }
} catch {
  // storage unavailable: nothing to carry over
}

export const STATIONS: Station[] = [station1, station2, station3];

interface SaveData {
  v: 1;
  done: string[];
  unlocked: string[];
  fx: FxId[];
  arrived: number[];
  hintLevel: Record<string, number>;
  stats: { commands: number; hints: number; elapsedMs: number };
  won: boolean;
  evidence?: string[];
  shells: Record<string, ShellSnapshot>;
  savedAt: number;
}

type Mode = 'menu' | 'play' | 'sandbox';

interface Current {
  station: Station;
  step: Step;
}

export class Game {
  readonly voice = new Voice();
  private shells = new Map<SectorId, Shell>();
  private backends = new Map<SectorId, TerminalBackend>();
  private sandbox: TerminalBackend | null = null;
  private done = new Set<string>();
  private satisfied = new Set<string>();
  private unlocked = new Set<string>();
  private fxLog: FxId[] = [];
  private arrived = new Set<number>([1]);
  private hintLevel = new Map<string, number>();
  private stats = { commands: 0, hints: 0, elapsedMs: 0 };
  private evidence = new Set<string>();
  private won = false;
  private mode: Mode = 'menu';
  private hasGame = false;
  private fxChain: Promise<void> = Promise.resolve();
  private cutCancel: (() => void) | null = null;
  private lastTick = performance.now();
  private terminalSector: SectorId | null = null;

  constructor(
    private world: World,
    private audio: AudioApi,
    readonly ui: Ui,
  ) {
    for (const c of CHEATSHEET) if (c.always) this.unlocked.add(c.key);

    world.onSectorChange((s) => this.onSector(s));
    world.onFocusChange((i) => this.onFocus(i));
    world.onPointerLockChange((locked) => this.ui.setLockHint(!locked && this.mode === 'play' && !this.anyOverlay()));
    window.addEventListener('keydown', (e) => this.onKey(e));
    window.setInterval(() => this.tick(), 1000);
    window.addEventListener('beforeunload', () => this.save());

    const muted = localStorage.getItem(MUTE_KEY) === '1';
    this.audio.setMuted(muted);
    this.voice.setMuted(muted);
    this.ui.setMuted(muted);
  }

  // ---------------------------------------------------------------- boot
  boot(): void {
    void this.voice.load();
    this.world.start();
    this.world.setControlsEnabled(false);
    this.showMenu();
  }

  private showMenu(): void {
    this.mode = 'menu';
    const save = this.readSave();
    const has = this.hasGame || !!save;
    let info = '';
    if (this.hasGame) info = `Laufendes Spiel · ${this.done.size}/${this.totalSteps()} Schritte`;
    else if (save) info = `Spielstand: ${save.done.length}/${this.totalSteps()} Schritte · ${new Date(save.savedAt).toLocaleString('de-DE')}`;
    this.ui.buildMenu(
      {
        onNew: () => this.newGame(),
        onContinue: () => (this.hasGame ? this.resume() : this.continueGame()),
        onSandbox: () => this.openSandbox(),
        onSandboxReset: () => {
          localStorage.removeItem(SANDBOX_KEY);
          this.sandbox = null;
        },
        onToggleMute: () => this.toggleMute(),
      },
      has,
      info,
    );
    this.ui.setMuted(this.audio.isMuted());
    this.ui.showHud(false);
    this.ui.showMenu(true);
    this.world.setControlsEnabled(false);
    this.audio.setAlarm(false);
  }

  private totalSteps(): number {
    return STATIONS.reduce((n, s) => n + s.steps.length, 0);
  }

  // ------------------------------------------------------------ lifecycle
  newGame(): void {
    localStorage.removeItem(SAVE_KEY);
    this.done.clear();
    this.satisfied.clear();
    this.unlocked.clear();
    for (const c of CHEATSHEET) if (c.always) this.unlocked.add(c.key);
    this.fxLog = [];
    this.arrived = new Set([1]);
    this.hintLevel.clear();
    this.stats = { commands: 0, hints: 0, elapsedMs: 0 };
    this.evidence.clear();
    this.won = false;
    this.ui.terminal.reset();
    this.ui.clearTux();
    this.ui.hideVictory();
    this.buildShells(null);
    this.world.reset();
    this.world.teleportToSector(1);
    this.hasGame = true;
    this.startPlay();
    this.ui.banner('SEKTOR 1 · STORAGE BAY', 'Facility 09 – Notbetrieb');
    this.ui.say({ text: station1.intro, voice: 's1-intro' });
    this.radio(station1.radioIntro, 's1-radio-intro');
    this.ui.say({ text: station1.steps[0].brief, voice: 's1-pwd-brief' });
  }

  continueGame(): void {
    const save = this.readSave();
    if (!save) return this.newGame();
    this.done = new Set(save.done);
    this.satisfied = new Set(save.done);
    this.unlocked = new Set(save.unlocked);
    for (const c of CHEATSHEET) if (c.always) this.unlocked.add(c.key);
    this.fxLog = save.fx.slice();
    this.arrived = new Set(save.arrived.length ? save.arrived : [1]);
    this.hintLevel = new Map(Object.entries(save.hintLevel ?? {}));
    this.stats = { ...save.stats };
    this.evidence = new Set(save.evidence ?? []);
    this.won = save.won;
    this.ui.terminal.reset();
    this.ui.clearTux();
    this.ui.hideVictory();
    this.buildShells(save.shells);
    this.world.reset();
    this.world.applyInstant(this.fxLog);
    const cur = this.current();
    const target = cur && this.arrived.has(cur.station.sector) ? cur.station.sector : (Math.max(...this.arrived) as SectorId);
    this.world.teleportToSector(target);
    this.hasGame = true;
    this.startPlay();
    const st = STATIONS[target - 1];
    this.ui.banner(`SEKTOR ${target} · ${st.name.toUpperCase()}`, 'Spielstand geladen');
    if (cur && this.arrived.has(cur.station.sector)) {
      this.ui.say('Willkommen zurück. Wir machen genau da weiter, wo du aufgehört hast.');
      this.ui.say({ text: cur.step.brief, voice: `${cur.step.id}-brief` });
    } else if (cur) {
      this.ui.say(`Willkommen zurück. Der Weg in den Sektor ${cur.station.name} ist frei – geh hinüber.`);
    } else {
      this.ui.say('Willkommen zurück. Die Anlage läuft stabil – sieh dich ruhig um.');
    }
  }

  private resume(): void {
    this.startPlay();
  }

  private startPlay(): void {
    this.mode = 'play';
    this.audio.init();
    this.ui.showMenu(false);
    this.ui.showHud(true);
    this.ui.setTerminalMode(false);
    this.world.setControlsEnabled(true);
    this.world.requestPointerLock();
    this.ui.setLockHint(!this.world.isPointerLocked());
    this.lastTick = performance.now();
    this.updateObjective();
    this.updateMood();
    this.onFocus(this.world.getFocused());
  }

  private buildShells(snapshots: Record<string, ShellSnapshot> | null): void {
    this.shells.clear();
    this.backends.clear();
    for (const st of STATIONS) {
      const opts = st.shellOptions();
      const snap = snapshots?.[String(st.sector)];
      const shell = snap ? restoreShell(opts, snap) : createShell(opts);
      st.setup(shell, { isStepDone: (id) => this.done.has(id), say: (t) => this.ui.say(t) });
      this.registerGameCommands(shell, st);
      this.shells.set(st.sector, shell);
      this.backends.set(st.sector, this.makeBackend(st, shell));
    }
  }

  private registerGameCommands(shell: Shell, station: Station): void {
    shell.registerCommand(
      'hint',
      () => ({ output: `ALEX: ${this.requestHint()}`, code: 0 }),
      { name: 'hint', summary: 'ask Alex for a hint (three levels)', synopsis: 'hint', description: 'Prints the next hint for the current objective. Each call is a little more explicit.' },
    );
    shell.registerCommand(
      'mission',
      () => {
        const cur = this.current();
        if (!cur) return { output: 'Alle Ziele erreicht. Facility 09 ist stabil.', code: 0 };
        return { output: `ZIEL: ${cur.step.title}\n${cur.step.brief}`, code: 0 };
      },
      { name: 'mission', summary: 'show the current objective', synopsis: 'mission', description: 'Prints the current mission objective.' },
    );
    shell.registerCommand(
      'rollback',
      () => {
        // swap the system once the terminal has printed this output
        queueMicrotask(() => this.rollbackStation(station));
        return {
          output: `rollback: stelle ${station.name} aus dem Abbild 9.4.0 wieder her ...\nrollback: erledigte Schritte werden nachgezogen\nrollback: fertig. Eigene Dateien auf diesem System sind weg.`,
          code: 0,
        };
      },
      {
        name: 'rollback',
        summary: 'restore this station from the last good image',
        synopsis: 'rollback',
        description:
          'Rebuilds the file system and process table of this station from the 9.4.0 image and re-applies every step you already solved. Use it when a file the mission needs was deleted or overwritten. Files you created yourself are lost.',
      },
    );
  }

  /**
   * Fresh system for one station with the solved steps applied again, so that a deleted or
   * overwritten mission file never ends the game. Progress, effects and statistics stay.
   */
  private rollbackStation(station: Station): void {
    const opts = station.shellOptions();
    const shell = createShell(opts);
    const applied = new Set<string>();
    let replaying = true;
    station.setup(shell, { isStepDone: (id) => this.done.has(id) && (!replaying || applied.has(id)), say: (t) => this.ui.say(t) });
    for (const step of station.steps) {
      if (!this.done.has(step.id)) continue;
      try {
        const res = shell.exec(solutionOf(step));
        if (res.prompt) shell.answerPrompt(opts.sudoPassword ?? '');
        step.onDone?.(shell);
      } catch (err) {
        console.error('rollback: could not re-apply', step.id, err);
      }
      applied.add(step.id);
    }
    replaying = false; // the working directory stays where the solved steps left it
    this.registerGameCommands(shell, station);
    this.shells.set(station.sector, shell);
    const backend = this.makeBackend(station, shell);
    this.backends.set(station.sector, backend);
    if (this.ui.terminal.isOpen() && this.terminalSector === station.sector) this.ui.terminal.show(backend);
    this.ui.say('System wiederhergestellt. Deine erledigten Schritte habe ich nachgezogen – wir machen beim aktuellen Ziel weiter.', true);
    this.save();
  }

  private makeBackend(station: Station, shell: Shell): TerminalBackend {
    const pend = { records: [] as CommandRecord[], kills: [] as KillRecord[], programs: [] as ProgramRecord[] };
    shell.on('command', (r) => pend.records.push(r));
    shell.on('kill', (r) => pend.kills.push(r));
    shell.on('program', (r) => pend.programs.push(r));
    let awaiting = false;
    let raw = '';
    const finish = (res: ExecResult): ExecResult => {
      if (res.prompt) {
        awaiting = true;
        return res;
      }
      awaiting = false;
      const ctx: ExecContext = {
        shell,
        raw,
        result: res,
        records: pend.records.splice(0),
        kills: pend.kills.splice(0),
        programs: pend.programs.splice(0),
      };
      // Evaluate after the terminal printed the output.
      queueMicrotask(() => this.afterLine(station, ctx));
      return res;
    };
    return {
      id: `station-${station.sector}`,
      title: `operator@${shell.hostname} — ${station.name}`,
      shell,
      banner: `FacilityOS 9.4.0 (Rollback) · ${station.name} · Notfallkonsole\nTippe "mission" für dein Ziel, "hint" für einen Tipp, "help" für alle Befehle.\nEtwas Wichtiges gelöscht? "rollback" stellt dieses System wieder her.\n`,
      exec: (line) => {
        if (!awaiting) {
          pend.records.length = 0;
          pend.kills.length = 0;
          pend.programs.length = 0;
        }
        raw = line;
        return finish(shell.exec(line));
      },
      answer: (v) => finish(shell.answerPrompt(v)),
      cancel: () => {
        shell.cancelPrompt();
        awaiting = false;
      },
    };
  }

  // ------------------------------------------------------------- missions
  current(): Current | null {
    for (const station of STATIONS) for (const step of station.steps) if (!this.done.has(step.id)) return { station, step };
    return null;
  }

  private stationDone(st: Station): boolean {
    return st.steps.every((s) => this.done.has(s.id));
  }

  /** Queue a radio message from a colleague, if the station defines one. */
  private radio(line: RadioLine | undefined, voice: string, interrupt = false): void {
    if (line) this.ui.say({ text: line.text, voice, speaker: line.from }, interrupt);
  }

  private afterLine(station: Station, ctx: ExecContext): void {
    if (!ctx.raw.trim()) return;
    this.stats.commands++;
    const found: Evidence[] = [];
    for (const ev of station.evidence ?? []) {
      if (this.evidence.has(ev.id)) continue;
      try {
        if (ev.check(ctx)) {
          this.evidence.add(ev.id);
          found.push(ev);
          this.ui.toast('Beleg gesichert', ev.label);
        }
      } catch (err) {
        console.error('evidence check failed', ev.id, err);
      }
    }
    for (const fb of station.feedback ?? []) {
      try {
        if (!fb.when(ctx)) continue;
        if (fb.pulse) this.world.pulse(fb.pulse);
        if (fb.sound) this.audio.play(fb.sound);
      } catch (err) {
        console.error('feedback check failed', fb.id, err);
      }
    }
    for (const step of station.steps) {
      if (this.done.has(step.id)) continue;
      try {
        if (step.check(ctx)) this.satisfied.add(step.id);
      } catch (err) {
        console.error('step check failed', step.id, err);
      }
    }
    const completed: Current[] = [];
    for (;;) {
      const cur = this.current();
      if (!cur || !this.satisfied.has(cur.step.id)) break;
      this.completeStep(cur);
      completed.push(cur);
    }
    if (completed.length) {
      this.audio.play('success');
      // Explain the last solved step (earlier ones were solved "in passing").
      const last = completed[completed.length - 1];
      this.ui.say({ text: last.step.why, voice: `${last.step.id}-why` }, true);
      this.radio(last.step.radio, `${last.step.id}-radio`);
      for (const ev of found) this.radio(ev.radio, ev.id);
      const next = this.current();
      if (this.stationDone(last.station)) {
        this.ui.say({ text: last.station.outro, voice: `s${last.station.sector}-outro` });
        this.radio(last.station.radioOutro, `s${last.station.sector}-radio-outro`);
        if (!next) this.win();
      } else if (next) {
        this.ui.say({ text: next.step.brief, voice: `${next.step.id}-brief` });
      }
      this.updateObjective();
      this.updateMood();
    } else if (found.length) {
      found.forEach((ev, i) => this.radio(ev.radio, ev.id, i === 0));
    } else {
      const cur = this.current();
      if (cur && cur.station === station) {
        const lost = missingFor(cur.step, ctx.shell);
        const r = lost.length
          ? `Stopp: ${lost[0]} fehlt oder ist leer – ohne die Datei kommen wir hier nicht weiter. Tippe rollback, das stellt dieses System wieder her; dein Fortschritt bleibt.`
          : cur.step.react?.(ctx);
        if (r) this.ui.say(r, true);
      }
    }
    this.save();
  }

  private completeStep(cur: Current): void {
    const { step, station } = cur;
    this.done.add(step.id);
    const fresh: string[] = [];
    for (const k of step.teaches) if (!this.unlocked.has(k)) fresh.push(k);
    for (const c of CHEATSHEET) if (c.after === step.id && !this.unlocked.has(c.key)) fresh.push(c.key);
    for (const k of fresh) {
      this.unlocked.add(k);
      const def = CHEATSHEET.find((c) => c.key === k);
      if (def) this.ui.toast('Neu im Cheatsheet', def.cmd);
    }
    try {
      step.onDone?.(this.shells.get(station.sector)!);
    } catch (err) {
      console.error('onDone failed', step.id, err);
    }
    if (step.effects?.length) this.queueEffects(step.effects, station.sector);
  }

  private queueEffects(effects: StepEffect[], sector: SectorId): void {
    for (const e of effects) this.fxLog.push(e.fx);
    this.fxChain = this.fxChain.then(async () => {
      for (const e of effects) {
        const cut = !!e.cam && this.ui.terminal.isOpen() && this.mode === 'play';
        const saved = this.world.debug.getPose();
        if (cut) {
          this.world.debug.setPose(this.world.debug.viewpoint(sector, e.cam));
          this.ui.cinematic(true, `CAM ${sector}-${(e.cam ?? 'A').toUpperCase()} · ${STATIONS[sector - 1].name.toUpperCase()} · LIVE`);
        }
        this.world.fx(e.fx);
        if (e.sound) this.audio.play(e.sound);
        if (cut) {
          await new Promise<void>((resolve) => {
            const t = window.setTimeout(resolve, e.fx === 'S3_REACTOR_STABLE' ? 6500 : 4200);
            this.cutCancel = () => {
              clearTimeout(t);
              resolve();
            };
          });
          this.cutCancel = null;
          this.ui.cinematic(false);
          this.world.debug.setPose(saved);
          this.ui.terminal.focus();
        }
      }
    });
  }

  private win(): void {
    this.won = true;
    this.updateMood();
    this.audio.play('victory');
    void this.fxChain.then(async () => {
      await sleep(1200);
      if (!this.won || this.mode !== 'play') return;
      this.closeTerminal(false);
      this.world.setControlsEnabled(false);
      this.ui.showVictory(
        {
          commands: this.stats.commands,
          hints: this.stats.hints,
          minutes: Math.max(1, Math.round(this.stats.elapsedMs / 60000)),
          unlocked: [...this.unlocked].length,
          evidence: this.evidence.size,
          evidenceTotal: STATIONS.reduce((n, s) => n + (s.evidence?.length ?? 0), 0),
        },
        {
          onExplore: () => {
            this.ui.hideVictory();
            this.startPlay();
          },
          onSandbox: () => {
            this.ui.hideVictory();
            this.openSandbox();
          },
          onMenu: () => {
            this.ui.hideVictory();
            this.showMenu();
          },
        },
      );
    });
  }

  requestHint(): string {
    const cur = this.current();
    let text: string;
    if (!cur) text = 'Es gibt nichts mehr zu tun – die Anlage läuft. Probier im Sandbox-Terminal weiter.';
    else if (!this.arrived.has(cur.station.sector)) text = `Hier ist alles erledigt. Geh weiter in den Sektor ${cur.station.name}.`;
    else {
      const lvl = Math.min(2, this.hintLevel.get(cur.step.id) ?? 0);
      text = cur.step.hints[lvl];
      this.hintLevel.set(cur.step.id, Math.min(2, lvl + 1));
      this.stats.hints++;
    }
    this.ui.say(text, true);
    return text;
  }

  private updateObjective(): void {
    const cur = this.current();
    const done = this.done.size;
    const total = this.totalSteps();
    if (!cur) {
      this.ui.setObjective({ sector: 'Facility 09', tagline: 'stabil', title: 'Alle Systeme online', text: 'Erkunde die Anlage oder übe im Sandbox-Terminal weiter.', done, total });
      return;
    }
    const st = cur.station;
    if (!this.arrived.has(st.sector)) {
      this.ui.setObjective({
        sector: STATIONS[st.sector - 2].name,
        tagline: 'abgeschlossen',
        title: `Weiter zu Sektor ${st.sector}: ${st.name}`,
        text: 'Der Durchgang ist offen. Schließ das Terminal (ESC) und geh hindurch.',
        done,
        total,
      });
      return;
    }
    this.ui.setObjective({ sector: st.name, tagline: st.tagline, title: cur.step.title, text: cur.step.brief, done, total });
  }

  private updateMood(): void {
    const sec = this.world.getCurrentSector();
    const st = STATIONS[sec - 1];
    const playing = this.mode === 'play';
    const danger = (sec === 1 && !this.world.hasFx('S1_POWER_ON')) || (sec === 3 && !this.world.hasFx('S3_REACTOR_STABLE') && !this.done.has('s3-restart'));
    this.audio.setAlarm(playing && danger && !this.ui.terminal.isOpen() && !this.won);
    this.audio.setAmbient(this.mode === 'sandbox' ? 'calm' : this.won ? 'victory' : this.stationDone(st) ? 'calm' : 'tense');
  }

  // ----------------------------------------------------------- world glue
  private onSector(s: SectorId): void {
    if (this.mode !== 'play') return;
    const st = STATIONS[s - 1];
    this.audio.play('sector');
    this.ui.banner(`SEKTOR ${s} · ${st.name.toUpperCase()}`, st.tagline);
    if (!this.arrived.has(s)) {
      this.arrived.add(s);
      const cur = this.current();
      this.ui.say({ text: st.intro, voice: `s${s}-intro` }, true);
      this.radio(st.radioIntro, `s${s}-radio-intro`);
      if (cur && cur.station === st) this.ui.say({ text: cur.step.brief, voice: `${cur.step.id}-brief` });
      this.save();
    }
    this.updateObjective();
    this.updateMood();
  }

  private onFocus(item: Interactable | null): void {
    if (this.mode !== 'play' || this.ui.terminal.isOpen()) return this.ui.setInteract(null);
    this.ui.setInteract(item ? (item.kind === 'terminal' ? `${item.label} öffnen` : `${item.label} untersuchen`) : null);
  }

  private describe(item: Interactable): string {
    const fx = (id: FxId): boolean => this.world.hasFx(id);
    switch (item.id) {
      case 's1-bridge':
        return fx('S1_POWER_ON') ? 'Die Strombrücke läuft stabil. Eine Datei am richtigen Ort – mehr war es nicht.' : 'Die Strombrücke ist tot. Die Steuerung findet ihre Konfigurationsdatei nicht.';
      case 's1-airlock':
        return fx('S1_AIRLOCK_OPEN') ? 'Die Schleuse ist offen. Dahinter liegt der Security Hub.' : 'Verriegelt. Die Schleuse braucht Strom, ihre Konfiguration und den Zugangscode – alles über das Terminal.';
      case 's2-vault':
        return fx('S2_VAULT_OPEN') ? 'Der Tresor ist offen. Sein Inhalt liegt jetzt unter /opt/vault.' : 'Der Daten-Tresor. Drei Schlüsselfragmente fehlen – sie stecken irgendwo im Dateisystem.';
      case 's2-shutters':
        return fx('S2_SHUTTERS_OPEN') ? 'Die Schotts sind oben. Der Weg zum Reaktor ist frei.' : 'Massive Sicherheitsschotts. Nur das Reparatur-Skript aus dem Tresor fährt sie auf.';
      case 's3-rack':
        return fx('S3_MINER_DOWN') ? 'Rack sieben ist wieder kühl. Der Miner ist Geschichte.' : 'Rack sieben glüht. Ein Prozess namens heat_miner frisst die gesamte Rechenleistung – und er gehört root.';
      case 's3-backup':
        return fx('S3_BACKUP_RESTORED') ? 'Das Kern-Backup ist eingespielt.' : 'Die Backup-Konsole ist leer. Das Archiv liegt unter /backup und will entpackt werden.';
      case 's3-reactor':
        return fx('S3_REACTOR_STABLE') ? 'Der Reaktor läuft ruhig und stabil. Gute Arbeit.' : 'Der Hauptreaktor – instabil. Erst die Störungen beseitigen, dann den Dienst neu starten.';
      default:
        return 'Interessant. Aber reparieren lässt es sich nur über die Konsole.';
    }
  }

  interact(): void {
    const item = this.world.getFocused();
    if (!item) return;
    if (item.kind === 'terminal') this.openTerminal(item.sector);
    else {
      this.audio.play('tux');
      this.ui.say(this.describe(item), true);
    }
  }

  // --------------------------------------------------------------- overlays
  private anyOverlay(): boolean {
    return this.ui.terminal.isOpen() || this.ui.isCheatsOpen() || this.ui.isMenuOpen() || this.ui.isVictoryOpen();
  }

  openTerminal(sector?: SectorId): void {
    if (this.mode !== 'play') return;
    const s = sector ?? this.world.getCurrentSector();
    const backend = this.backends.get(s);
    if (!backend) return;
    this.terminalSector = s;
    this.audio.init();
    this.audio.play('ui-open');
    this.world.setControlsEnabled(false);
    this.ui.setInteract(null);
    this.ui.setLockHint(false);
    this.ui.setTerminalMode(true);
    this.ui.terminal.show(backend);
    this.updateMood();
  }

  closeTerminal(resume = true): void {
    if (!this.ui.terminal.isOpen()) return;
    this.cutCancel?.();
    this.ui.terminal.hide();
    this.ui.setTerminalMode(false);
    this.audio.play('ui-close');
    this.terminalSector = null;
    if (this.mode === 'sandbox') {
      this.saveSandbox();
      this.showMenu();
      return;
    }
    if (resume && this.mode === 'play' && !this.ui.isVictoryOpen()) {
      this.world.setControlsEnabled(true);
      this.world.requestPointerLock();
      this.ui.setLockHint(!this.world.isPointerLocked());
      this.onFocus(this.world.getFocused());
    }
    this.updateMood();
    this.save();
  }

  openSandbox(): void {
    this.audio.init();
    if (!this.sandbox) {
      const opts = sandboxOptions();
      let snap: ShellSnapshot | null = null;
      try {
        snap = JSON.parse(localStorage.getItem(SANDBOX_KEY) ?? 'null') as ShellSnapshot | null;
      } catch {
        snap = null;
      }
      const shell = snap ? restoreShell(opts, snap) : createShell(opts);
      this.sandbox = {
        id: `sandbox-${Date.now()}`,
        title: 'operator@sandbox — freies Übungsterminal',
        shell,
        banner: SANDBOX_BANNER,
        exec: (l) => shell.exec(l),
        answer: (v) => shell.answerPrompt(v),
        cancel: () => shell.cancelPrompt(),
      };
    }
    this.mode = 'sandbox';
    this.ui.showMenu(false);
    this.ui.showHud(false);
    this.ui.clearTux();
    this.world.setControlsEnabled(false);
    this.ui.setTerminalMode(true);
    this.ui.terminal.show(this.sandbox);
    this.updateMood();
  }

  toggleCheats(): void {
    const show = !this.ui.isCheatsOpen();
    if (show) {
      this.ui.renderCheats(CHEATSHEET, this.mode === 'sandbox' ? new Set(CHEATSHEET.map((c) => c.key)) : this.unlocked);
      this.audio.play('ui-open');
      if (!this.ui.terminal.isOpen()) this.world.setControlsEnabled(false);
    } else {
      this.audio.play('ui-close');
      if (this.ui.terminal.isOpen()) this.ui.terminal.focus();
      else if (this.mode === 'play') {
        this.world.setControlsEnabled(true);
        this.world.requestPointerLock();
      }
    }
    this.ui.showCheats(show);
    this.ui.setLockHint(!show && this.mode === 'play' && !this.ui.terminal.isOpen() && !this.world.isPointerLocked());
  }

  toggleMute(): void {
    const m = !this.audio.isMuted();
    this.audio.init();
    this.audio.setMuted(m);
    this.voice.setMuted(m);
    this.ui.setMuted(m);
    localStorage.setItem(MUTE_KEY, m ? '1' : '0');
  }

  private onKey(e: KeyboardEvent): void {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key;
    if (this.ui.isCheatsOpen()) {
      if (k === 'Escape' || k === 'h' || k === 'H' || k === 'F1') {
        e.preventDefault();
        this.toggleCheats();
      }
      return;
    }
    // Keys typed into the terminal are handled (and stopped) by the terminal itself.
    if (this.ui.terminal.isOpen()) {
      if (k === 'Escape') {
        e.preventDefault();
        this.closeTerminal();
      } else if (k === 'Tab') {
        e.preventDefault();
        this.ui.terminal.focus();
      }
      return;
    }
    if (this.mode !== 'play' || this.ui.isVictoryOpen() || this.ui.isMenuOpen()) return;
    switch (k) {
      case 'Tab':
        e.preventDefault();
        this.openTerminal();
        break;
      case 'e':
      case 'E':
        e.preventDefault();
        this.interact();
        break;
      case 'h':
      case 'H':
      case 'F1':
        e.preventDefault();
        this.toggleCheats();
        break;
      case 't':
      case 'T':
        this.audio.play('tux');
        this.requestHint();
        break;
      case 'm':
      case 'M':
        this.toggleMute();
        break;
      case 'Escape':
        if (!this.world.isPointerLocked()) {
          this.save();
          this.showMenu();
        }
        break;
    }
  }

  // ------------------------------------------------------------------ save
  private tick(): void {
    const now = performance.now();
    if (this.mode === 'play' && !document.hidden && !this.won) this.stats.elapsedMs += Math.min(2000, now - this.lastTick);
    this.lastTick = now;
  }

  private readSave(): SaveData | null {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return null;
      const d = JSON.parse(raw) as SaveData;
      if (d?.v !== 1 || !Array.isArray(d.done)) return null;
      return d;
    } catch {
      return null;
    }
  }

  save(): void {
    if (!this.hasGame) return;
    try {
      const shells: Record<string, ShellSnapshot> = {};
      for (const [s, sh] of this.shells) shells[String(s)] = sh.serialize();
      const data: SaveData = {
        v: 1,
        done: [...this.done],
        unlocked: [...this.unlocked],
        fx: this.fxLog,
        arrived: [...this.arrived],
        hintLevel: Object.fromEntries(this.hintLevel),
        stats: this.stats,
        won: this.won,
        evidence: [...this.evidence],
        shells,
        savedAt: Date.now(),
      };
      localStorage.setItem(SAVE_KEY, JSON.stringify(data));
    } catch (err) {
      console.warn('save failed', err);
    }
  }

  private saveSandbox(): void {
    try {
      if (this.sandbox) localStorage.setItem(SANDBOX_KEY, JSON.stringify(this.sandbox.shell.serialize()));
    } catch {
      /* ignore quota errors */
    }
  }

  // -------------------------------------------------------------------- QA
  /** Introspection for automated tests. */
  debugState(): Record<string, unknown> {
    const cur = this.current();
    return {
      mode: this.mode,
      done: [...this.done],
      current: cur?.step.id ?? null,
      unlocked: [...this.unlocked],
      fx: this.fxLog.slice(),
      arrived: [...this.arrived],
      won: this.won,
      sector: this.world.getCurrentSector(),
      terminalOpen: this.ui.terminal.isOpen(),
      terminalSector: this.terminalSector,
      stats: { ...this.stats },
      evidence: [...this.evidence],
    };
  }
}
