import { TerminalView, type TerminalCallbacks } from './terminal.ts';
import type { CheatDef } from '../game/cheatsheet.ts';
import brandLogoUrl from '../assets/brand/as-logo-domain-on-dark.svg?url';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

/** alex-schneider.dev logo as a link (opens outside the game). */
function brandLink(cls: string, lead: string): HTMLAnchorElement {
  const a = el('a', `brand ${cls}`);
  a.href = 'https://alex-schneider.dev';
  a.target = '_blank';
  a.rel = 'noopener';
  const img = el('img');
  img.src = brandLogoUrl;
  img.alt = 'alex-schneider.dev';
  a.append(el('span', undefined, lead), img);
  return a;
}

export interface Objective {
  sector: string;
  tagline: string;
  title: string;
  text: string;
  done: number;
  total: number;
}

export interface MenuHandlers {
  onNew: () => void;
  onContinue: () => void;
  onSandbox: () => void;
  onSandboxReset: () => void;
  onToggleMute: () => void;
}

export interface VictoryStats {
  commands: number;
  hints: number;
  minutes: number;
  unlocked: number;
  evidence: number;
  evidenceTotal: number;
}

export interface TuxLine {
  text: string;
  /** Voice clip id (public/voice/<id>.mp3), if one exists. */
  voice?: string;
  /** Who is talking: TUX-9 (default) or a colleague on the radio. */
  speaker?: 'tux' | 'alex';
}

export interface UiCallbacks extends TerminalCallbacks {
  /** Play a voice clip; resolves when it ended (or immediately if unavailable). */
  playVoice?: (id: string) => Promise<boolean>;
  stopVoice?: () => void;
  onTuxTalking?: (talking: boolean) => void;
  onTuxBlip?: () => void;
  onToggleMute?: () => void;
  onCheatsToggle?: () => void;
  onHintClick?: () => void;
}

export class Ui {
  readonly terminal: TerminalView;
  private hud: HTMLElement;
  private objective: HTMLElement;
  private objSector: HTMLElement;
  private objTitle: HTMLElement;
  private objText: HTMLElement;
  private objBar: HTMLElement;
  private objCount: HTMLElement;
  private promptEl: HTMLElement;
  private lockHint: HTMLElement;
  private bannerEl: HTMLElement;
  private toastBox: HTMLElement;
  private tuxBox: HTMLElement;
  private tuxText: HTMLElement;
  private tuxName: HTMLElement;
  private muteBtn: HTMLButtonElement;
  private menu: HTMLElement;
  private menuContinue!: HTMLButtonElement;
  private menuMute!: HTMLButtonElement;
  private cheats: HTMLElement;
  private cheatsBody: HTMLElement;
  private cine: HTMLElement;
  private cineLabel: HTMLElement;
  private victory: HTMLElement;
  private crosshair: HTMLElement;

  private tuxQueue: TuxLine[] = [];
  private tuxBusy = false;
  private tuxToken = 0;
  private tuxHideTimer: number | null = null;
  private bannerTimer: number | null = null;

  constructor(private root: HTMLElement, private cb: UiCallbacks) {
    // ---------- HUD ----------
    this.hud = el('div', 'hud hidden');
    this.objective = el('div', 'objective');
    this.objSector = el('div', 'obj-sector');
    this.objTitle = el('div', 'obj-title');
    this.objText = el('div', 'obj-text');
    const barWrap = el('div', 'obj-barwrap');
    this.objBar = el('div', 'obj-bar');
    this.objCount = el('span', 'obj-count');
    barWrap.append(this.objBar);
    const barRow = el('div', 'obj-row');
    barRow.append(barWrap, this.objCount);
    this.objective.append(this.objTitle, this.objText, barRow, this.objSector);

    const keys = el('div', 'keys');
    const mk = (k: string, label: string, fn?: () => void): HTMLButtonElement => {
      const b = el('button', 'key');
      b.append(el('kbd', undefined, k), el('span', undefined, label));
      if (fn) b.onclick = fn;
      b.tabIndex = -1;
      return b;
    };
    this.muteBtn = mk('M', 'Ton an', () => this.cb.onToggleMute?.());
    keys.append(
      mk('TAB', 'Cyber-Deck'),
      mk('E', 'Benutzen'),
      mk('T', 'Tipp', () => this.cb.onHintClick?.()),
      mk('H', 'Cheatsheet', () => this.cb.onCheatsToggle?.()),
      this.muteBtn,
    );

    this.crosshair = el('div', 'crosshair');
    this.promptEl = el('div', 'interact hidden');
    this.lockHint = el('div', 'lockhint hidden', 'Klicken, um dich umzusehen · WASD bewegen · Shift rennen');
    this.bannerEl = el('div', 'banner hidden');
    this.toastBox = el('div', 'toasts');

    this.tuxBox = el('div', 'tux hidden');
    const tuxHead = el('div', 'tux-head');
    this.tuxName = el('span', 'tux-name', 'ALEX');
    tuxHead.append(el('span', 'tux-eye'), this.tuxName);
    this.tuxText = el('div', 'tux-text');
    this.tuxBox.append(tuxHead, this.tuxText);

    this.hud.append(this.objective, keys, this.crosshair, this.promptEl, this.lockHint);

    // ---------- cinematic (security cam cut) ----------
    this.cine = el('div', 'cine hidden');
    this.cineLabel = el('div', 'cine-label');
    this.cine.append(el('div', 'cine-bar top'), el('div', 'cine-bar bottom'), this.cineLabel, el('div', 'cine-rec', '● REC'));

    // ---------- terminal ----------
    const termLayer = el('div', 'term-layer');
    this.terminal = new TerminalView(termLayer, cb);

    // ---------- cheatsheet ----------
    this.cheats = el('div', 'overlay cheats hidden');
    const cPanel = el('div', 'panel');
    const cHead = el('div', 'panel-head');
    cHead.append(el('h2', undefined, 'Lern-Cheatsheet'), el('span', 'panel-sub', 'Freigeschaltete Befehle · H oder ESC schließt'));
    const cClose = el('button', 'term-btn', '✕');
    cClose.onclick = () => this.cb.onCheatsToggle?.();
    cHead.append(cClose);
    this.cheatsBody = el('div', 'cheats-body');
    cPanel.append(cHead, this.cheatsBody);
    this.cheats.append(cPanel);

    // ---------- menu ----------
    this.menu = el('div', 'overlay menu');
    // ---------- victory ----------
    this.victory = el('div', 'overlay victory hidden');

    root.append(this.hud, this.cine, this.tuxBox, termLayer, this.bannerEl, this.toastBox, this.cheats, this.victory, this.menu);
  }

  // ------------------------------------------------------------------ menu
  buildMenu(h: MenuHandlers, hasSave: boolean, saveInfo: string): void {
    this.menu.textContent = '';
    const box = el('div', 'menu-box');
    const logo = el('div', 'logo');
    logo.append(el('span', 'logo-k', 'KERNEL'), el('span', 'logo-b', 'BREACH'));
    const brand = brandLink('menu-brand', 'Ein Lernspiel von');
    const sub = el('div', 'menu-sub', 'Nachtschicht bei Rechenwerk Ostwind. Ein Update, das niemand freigegeben hat, hat Facility 09 lahmgelegt. Du bringst die Anlage mit echten Linux-Befehlen wieder hoch.');
    const btns = el('div', 'menu-btns');
    this.menuContinue = el('button', 'btn primary', 'Fortsetzen');
    this.menuContinue.onclick = h.onContinue;
    const info = el('div', 'menu-save', saveInfo);
    const bNew = el('button', hasSave ? 'btn' : 'btn primary', 'Neues Spiel');
    bNew.onclick = h.onNew;
    const bSand = el('button', 'btn', 'Sandbox-Terminal');
    bSand.onclick = h.onSandbox;
    const row = el('div', 'menu-row');
    const bReset = el('button', 'btn small', 'Sandbox zurücksetzen');
    bReset.onclick = () => {
      h.onSandboxReset();
      bReset.textContent = 'Sandbox zurückgesetzt ✓';
      window.setTimeout(() => (bReset.textContent = 'Sandbox zurücksetzen'), 1600);
    };
    this.menuMute = el('button', 'btn small', 'Ton: an');
    this.menuMute.onclick = h.onToggleMute;
    row.append(bReset, this.menuMute);
    if (hasSave) btns.append(this.menuContinue, info);
    btns.append(bNew, bSand, row);

    const crew = el('div', 'menu-crew');
    crew.append(el('h2', undefined, 'Heute Nacht im Dienst'));
    const roster = el('dl');
    const people: [string, string][] = [
      ['Du', 'Azubi, allein vor Ort'],
      ['Alex', 'Leiter IT-Betrieb, läuft mit und gibt Tipps'],
      ['Micha', 'Nachtschicht, sitzt im Leitstand fest'],
      ['Timo Kessler', 'Fernwartung'],
      ['Nadia Brem', 'Datenbankverwaltung'],
      ['Margit Ostwind', 'Geschäftsführung, will um sechs einen Bericht'],
    ];
    for (const [name, role] of people) roster.append(el('dt', undefined, name), el('dd', undefined, role));
    crew.append(roster);
    const main = el('div', 'menu-main');
    main.append(btns, crew);

    const help = el('div', 'menu-help');
    const rows: [string, string][] = [
      ['W A S D', 'Bewegen'],
      ['Maus', 'Umsehen (Klick aktiviert)'],
      ['Shift', 'Rennen'],
      ['E', 'Terminal / Objekt benutzen'],
      ['TAB', 'Cyber-Deck (Terminal überall)'],
      ['T', 'Tipp von Alex'],
      ['H', 'Cheatsheet'],
      ['M', 'Ton an/aus'],
      ['ESC', 'Terminal schließen / Menü'],
    ];
    for (const [k, v] of rows) {
      const r = el('div', 'help-row');
      r.append(el('kbd', undefined, k), el('span', undefined, v));
      help.append(r);
    }
    const foot = el('div', 'menu-foot', 'Alle Grafiken und Soundeffekte prozedural erzeugt · Stimmen: fish.audio · Spielstand lokal im Browser');
    box.append(logo, brand, sub, main, help, foot);
    this.menu.append(box);
  }

  showMenu(show: boolean): void {
    this.menu.classList.toggle('hidden', !show);
    if (show) (this.menu.querySelector('.btn.primary') as HTMLElement | null)?.focus();
  }

  isMenuOpen(): boolean {
    return !this.menu.classList.contains('hidden');
  }

  // ------------------------------------------------------------------- hud
  showHud(show: boolean): void {
    this.hud.classList.toggle('hidden', !show);
  }

  setObjective(o: Objective): void {
    this.objSector.textContent = `${o.sector} — ${o.tagline}`;
    this.objTitle.textContent = o.title;
    this.objText.textContent = o.text;
    this.objBar.style.transform = `scaleX(${o.total ? o.done / o.total : 0})`;
    this.objCount.textContent = `${o.done}/${o.total}`;
    this.objective.classList.remove('pulse');
    void this.objective.offsetWidth;
    this.objective.classList.add('pulse');
  }

  setInteract(text: string | null): void {
    this.promptEl.classList.toggle('hidden', !text);
    this.crosshair.classList.toggle('active', !!text);
    if (text) {
      this.promptEl.textContent = '';
      this.promptEl.append(el('kbd', undefined, 'E'), el('span', undefined, text));
    }
  }

  setLockHint(show: boolean): void {
    this.lockHint.classList.toggle('hidden', !show);
  }

  setMuted(muted: boolean): void {
    this.muteBtn.lastElementChild!.textContent = muted ? 'Ton aus' : 'Ton an';
    this.muteBtn.classList.toggle('off', muted);
    if (this.menuMute) this.menuMute.textContent = muted ? 'Ton: aus' : 'Ton: an';
  }

  /** Terminal open: move objective + TUX next to it and hide crosshair etc. */
  setTerminalMode(on: boolean): void {
    this.root.classList.toggle('term-open', on);
  }

  banner(title: string, sub: string): void {
    this.bannerEl.textContent = '';
    this.bannerEl.append(el('div', 'banner-title', title), el('div', 'banner-sub', sub));
    this.bannerEl.classList.remove('hidden');
    this.bannerEl.classList.remove('show');
    void this.bannerEl.offsetWidth;
    this.bannerEl.classList.add('show');
    if (this.bannerTimer) clearTimeout(this.bannerTimer);
    this.bannerTimer = window.setTimeout(() => this.bannerEl.classList.add('hidden'), 4200);
  }

  toast(title: string, text: string): void {
    const t = el('div', 'toast');
    t.append(el('b', undefined, title), el('span', undefined, text));
    this.toastBox.append(t);
    window.setTimeout(() => t.classList.add('out'), 3800);
    window.setTimeout(() => t.remove(), 4050);
  }

  // ------------------------------------------------------------------- tux
  /** Queue a line. `interrupt` drops everything queued and speaks immediately (hints). */
  say(line: TuxLine | string, interrupt = false): void {
    const l = typeof line === 'string' ? { text: line } : line;
    if (interrupt) {
      this.tuxQueue.length = 0;
      this.tuxToken++;
      this.tuxBusy = false;
      this.cb.stopVoice?.();
    }
    this.tuxQueue.push(l);
    if (!this.tuxBusy) void this.pumpTux();
  }

  clearTux(): void {
    this.tuxQueue.length = 0;
    this.tuxToken++;
    this.tuxBusy = false;
    this.cb.stopVoice?.();
    this.cb.onTuxTalking?.(false);
    this.tuxBox.classList.add('hidden');
  }

  /** Text of the line currently displayed (QA). */
  tuxCurrent(): string {
    return this.tuxText.textContent ?? '';
  }

  private async pumpTux(): Promise<void> {
    const token = this.tuxToken;
    this.tuxBusy = true;
    while (this.tuxQueue.length && token === this.tuxToken) {
      const line = this.tuxQueue.shift()!;
      if (this.tuxHideTimer) clearTimeout(this.tuxHideTimer);
      this.tuxBox.classList.remove('hidden');
      this.tuxBox.classList.add('talking');
      this.cb.onTuxTalking?.(true);
      this.cb.onTuxBlip?.();
      const voiceDone = line.voice && this.cb.playVoice ? this.cb.playVoice(line.voice) : Promise.resolve(false);
      // typewriter
      this.tuxText.textContent = '';
      const step = 3;
      for (let i = 0; i < line.text.length && token === this.tuxToken; i += step) {
        this.tuxText.textContent = line.text.slice(0, i + step);
        await sleep(22);
      }
      if (token !== this.tuxToken) return;
      this.tuxText.textContent = line.text;
      const minRead = Math.min(9000, 1400 + line.text.length * 38);
      const t0 = performance.now();
      const voiced = await Promise.race([voiceDone, sleep(30000).then(() => false)]);
      if (token !== this.tuxToken) return;
      const waited = performance.now() - t0;
      if (!voiced && waited < minRead) await sleep(minRead - waited);
      else await sleep(350);
      if (token !== this.tuxToken) return;
    }
    if (token !== this.tuxToken) return;
    this.tuxBusy = false;
    this.tuxBox.classList.remove('talking');
    this.cb.onTuxTalking?.(false);
    this.tuxHideTimer = window.setTimeout(() => this.tuxBox.classList.add('hidden'), 9000);
  }

  // ------------------------------------------------------------ cheatsheet
  renderCheats(all: CheatDef[], unlocked: Set<string>): void {
    this.cheatsBody.textContent = '';
    const cats = [...new Set(all.map((c) => c.category))];
    const locked = all.filter((c) => !unlocked.has(c.key)).length;
    for (const cat of cats) {
      const items = all.filter((c) => c.category === cat);
      const sec = el('section', 'cheat-cat');
      sec.append(el('h3', undefined, cat));
      const grid = el('div', 'cheat-grid');
      for (const it of items) {
        const open = unlocked.has(it.key);
        const card = el('div', open ? 'cheat' : 'cheat locked');
        if (open) {
          card.append(el('code', 'cheat-cmd', it.cmd), el('p', undefined, it.desc));
          const ex = el('div', 'cheat-ex');
          for (const e of it.examples) ex.append(el('code', undefined, `$ ${e}`));
          card.append(ex);
        } else {
          card.append(el('code', 'cheat-cmd', '? ? ?'), el('p', undefined, 'Noch nicht freigeschaltet – spiel weiter.'));
        }
        grid.append(card);
      }
      sec.append(grid);
      this.cheatsBody.append(sec);
    }
    const foot = el('p', 'cheat-foot', locked ? `${all.length - locked} von ${all.length} Einträgen freigeschaltet.` : 'Alles freigeschaltet. Du kennst jetzt das Handwerkszeug.');
    this.cheatsBody.append(foot);
  }

  showCheats(show: boolean): void {
    this.cheats.classList.toggle('hidden', !show);
  }

  isCheatsOpen(): boolean {
    return !this.cheats.classList.contains('hidden');
  }

  // -------------------------------------------------------------- cinematic
  cinematic(on: boolean, label = ''): void {
    this.cine.classList.toggle('hidden', !on);
    this.cineLabel.textContent = label;
    this.terminal.setFaded(on);
    this.root.classList.toggle('cine-on', on);
  }

  // ---------------------------------------------------------------- victory
  showVictory(stats: VictoryStats, h: { onExplore: () => void; onSandbox: () => void; onMenu: () => void }): void {
    this.victory.textContent = '';
    const box = el('div', 'victory-box');
    box.append(el('h1', undefined, 'Reaktor stabil. Facility\u00a009 läuft\u00a0wieder.'));
    box.append(el('p', 'victory-sub', 'Du hast die Anlage mit nichts als einer Shell gerettet. Alles, was du getippt hast, funktioniert genau so auf echten Linux-Servern. ' +
      (stats.evidence === stats.evidenceTotal
        ? 'Der Bericht für Margit steht: Jede Zeile darin ist belegt.'
        : `Für Margits Bericht fehlen noch ${stats.evidenceTotal - stats.evidence} von ${stats.evidenceTotal} Belegen.`)));
    const grid = el('div', 'stats');
    const stat = (v: string, l: string): void => {
      const s = el('div', 'stat');
      s.append(el('b', undefined, v), el('span', undefined, l));
      grid.append(s);
    };
    stat(String(stats.commands), 'Befehle eingegeben');
    stat(String(stats.unlocked), 'Befehle gelernt');
    stat(String(stats.hints), 'Tipps genutzt');
    stat(`${stats.evidence}/${stats.evidenceTotal}`, 'Belege gesichert');
    stat(`${stats.minutes} min`, 'Spielzeit');
    box.append(grid);
    const btns = el('div', 'menu-btns horizontal');
    const b1 = el('button', 'btn primary', 'Anlage weiter erkunden');
    b1.onclick = h.onExplore;
    const b2 = el('button', 'btn', 'Sandbox-Terminal');
    b2.onclick = h.onSandbox;
    const b3 = el('button', 'btn', 'Hauptmenü');
    b3.onclick = h.onMenu;
    btns.append(b1, b2, b3);
    box.append(btns, brandLink('victory-brand', 'Mehr Linux, Homelab und Projekte auf'));
    this.victory.append(box);
    this.victory.classList.remove('hidden');
  }

  hideVictory(): void {
    this.victory.classList.add('hidden');
  }

  isVictoryOpen(): boolean {
    return !this.victory.classList.contains('hidden');
  }
}

export function sleep(ms: number): Promise<void> {
  return new Promise((r) => window.setTimeout(r, ms));
}
