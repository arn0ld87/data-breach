import type { ExecResult, Shell } from '../shell/types.ts';

/** What the terminal view talks to. The game wraps a Shell to observe commands. */
export interface TerminalBackend {
  id: string;
  title: string;
  shell: Shell;
  exec(line: string): ExecResult;
  answer(value: string): ExecResult;
  cancel(): void;
  /** Printed once when this backend is first shown. */
  banner?: string;
}

export interface TerminalCallbacks {
  onKeySound?: (kind: 'key' | 'enter' | 'error') => void;
  onClose?: () => void;
  onHint?: () => void;
  onCheats?: () => void;
}

type Mode = 'input' | 'password' | 'follow';

const MAX_LINES = 700;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

export class TerminalView {
  readonly root: HTMLElement;
  private out: HTMLElement;
  private body: HTMLElement;
  private promptEl: HTMLElement;
  private input: HTMLInputElement;
  private titleEl: HTMLElement;
  private statusEl: HTMLElement;
  private backend: TerminalBackend | null = null;
  private seen = new Set<string>();
  private buffers = new Map<string, DocumentFragment>();
  private mode: Mode = 'input';
  private histIndex = -1;
  private draft = '';
  private followTimer: number | null = null;
  private lastTabLine: string | null = null;
  private open = false;

  constructor(parent: HTMLElement, private cb: TerminalCallbacks = {}) {
    this.root = el('div', 'term hidden');
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-label', 'Linux-Terminal');

    const head = el('div', 'term-head');
    this.titleEl = el('div', 'term-title', 'terminal');
    const btns = el('div', 'term-btns');
    const hint = el('button', 'term-btn', 'Tipp');
    hint.title = 'Alex um einen Tipp bitten (oder "hint" tippen)';
    hint.onclick = () => {
      this.cb.onHint?.();
      this.focus();
    };
    const cheats = el('button', 'term-btn', 'Cheatsheet');
    cheats.onclick = () => this.cb.onCheats?.();
    const close = el('button', 'term-btn term-close', 'ESC ✕');
    close.onclick = () => this.cb.onClose?.();
    btns.append(hint, cheats, close);
    head.append(this.titleEl, btns);

    this.body = el('div', 'term-body');
    this.out = el('div', 'term-out');
    const line = el('div', 'term-line');
    this.promptEl = el('span', 'term-prompt');
    this.input = el('input', 'term-input');
    this.input.type = 'text';
    this.input.autocomplete = 'off';
    this.input.spellcheck = false;
    this.input.setAttribute('autocapitalize', 'off');
    this.input.setAttribute('autocorrect', 'off');
    this.input.setAttribute('aria-label', 'Befehl eingeben');
    line.append(this.promptEl, this.input);
    this.body.append(this.out, line);

    this.statusEl = el('div', 'term-status');
    this.setStatus();

    this.root.append(head, this.body, this.statusEl);
    parent.append(this.root);

    this.body.addEventListener('mouseup', () => {
      if (!window.getSelection()?.toString()) this.focus();
    });
    this.input.addEventListener('keydown', (e) => this.onKey(e));
  }

  isOpen(): boolean {
    return this.open;
  }

  currentBackend(): TerminalBackend | null {
    return this.backend;
  }

  show(backend: TerminalBackend): void {
    if (this.backend && this.backend.id !== backend.id) {
      // stash the old screen
      const frag = document.createDocumentFragment();
      while (this.out.firstChild) frag.append(this.out.firstChild);
      this.buffers.set(this.backend.id, frag);
      this.stopFollow(false);
      const old = this.buffers.get(backend.id);
      if (old) this.out.append(old);
    }
    this.backend = backend;
    this.titleEl.textContent = backend.title;
    if (!this.seen.has(backend.id)) {
      this.seen.add(backend.id);
      if (backend.banner) this.print(backend.banner, 'dim');
    }
    this.mode = 'input';
    this.input.type = 'text';
    this.refreshPrompt();
    this.root.classList.remove('hidden');
    this.open = true;
    this.histIndex = -1;
    this.scrollDown();
    this.focus();
  }

  hide(): void {
    if (!this.open) return;
    if (this.mode === 'password') {
      this.backend?.cancel();
      this.mode = 'input';
      this.input.type = 'text';
    }
    this.stopFollow(true);
    this.root.classList.add('hidden');
    this.open = false;
    this.input.blur();
  }

  /** Forget all screens (new game). */
  reset(): void {
    this.out.textContent = '';
    this.buffers.clear();
    this.seen.clear();
    this.backend = null;
  }

  focus(): void {
    if (this.open) this.input.focus({ preventScroll: true });
  }

  setFaded(faded: boolean): void {
    this.root.classList.toggle('faded', faded);
  }

  print(text: string, cls?: string): void {
    if (text === '') return;
    for (const l of text.split('\n')) {
      const d = el('div', cls ? `term-l ${cls}` : 'term-l');
      d.textContent = l === '' ? ' ' : l;
      this.out.append(d);
    }
    while (this.out.childElementCount > MAX_LINES) this.out.firstElementChild?.remove();
    this.scrollDown();
  }

  /** Run a line as if the user typed it (used by QA and by the game). */
  run(line: string): ExecResult | null {
    if (!this.backend) return null;
    if (this.mode === 'follow') this.stopFollow(true);
    if (this.mode === 'password') return this.submitPassword(line);
    return this.submit(line);
  }

  private setStatus(text?: string): void {
    this.statusEl.textContent = text ?? 'TAB vervollständigen · ↑↓ Verlauf · Strg+C abbrechen · Strg+L leeren · ESC schließen · hint · man <befehl>';
  }

  private refreshPrompt(): void {
    if (!this.backend) return;
    if (this.mode === 'input') this.promptEl.textContent = this.backend.shell.getPrompt();
    this.promptEl.classList.toggle('root', false);
  }

  private scrollDown(): void {
    this.body.scrollTop = this.body.scrollHeight;
  }

  private onKey(e: KeyboardEvent): void {
    if (!this.backend) return;
    e.stopPropagation();
    const ctrl = e.ctrlKey || e.metaKey;

    if (e.key === 'Escape') {
      e.preventDefault();
      this.cb.onClose?.();
      return;
    }
    if (e.key === 'F1') {
      e.preventDefault();
      this.cb.onCheats?.();
      return;
    }
    if (ctrl && (e.key === 'c' || e.key === 'C')) {
      if (this.input.selectionStart !== this.input.selectionEnd) return; // allow copy
      e.preventDefault();
      this.interrupt();
      return;
    }
    if (ctrl && (e.key === 'l' || e.key === 'L')) {
      e.preventDefault();
      this.out.textContent = '';
      return;
    }
    if (this.mode === 'follow') {
      e.preventDefault();
      if (e.key === 'q') this.interrupt();
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      const value = this.input.value;
      this.input.value = '';
      if (this.mode === 'password') this.submitPassword(value);
      else this.submit(value);
      return;
    }
    if (this.mode === 'password') {
      if (e.key.length === 1) this.cb.onKeySound?.('key');
      return;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      this.completeNow();
      return;
    }
    this.lastTabLine = null;
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      this.moveHistory(e.key === 'ArrowUp' ? 1 : -1);
      return;
    }
    if (e.key.length === 1 || e.key === 'Backspace') this.cb.onKeySound?.('key');
  }

  private moveHistory(dir: 1 | -1): void {
    const hist = this.backend!.shell.history;
    if (!hist.length) return;
    if (this.histIndex === -1) this.draft = this.input.value;
    const next = this.histIndex + dir;
    if (next < -1 || next >= hist.length) return;
    this.histIndex = next;
    this.input.value = next === -1 ? this.draft : hist[hist.length - 1 - next];
    const n = this.input.value.length;
    requestAnimationFrame(() => this.input.setSelectionRange(n, n));
  }

  private completeNow(): void {
    const line = this.input.value;
    // Only complete at the end of the line (like the contract says).
    if (this.input.selectionStart !== line.length) return;
    const res = this.backend!.shell.complete(line);
    if (res.line !== line) {
      this.input.value = res.line;
      this.lastTabLine = null;
      this.cb.onKeySound?.('key');
      return;
    }
    if (res.candidates.length > 1) {
      if (this.lastTabLine === line) {
        this.print(this.promptEl.textContent + line, 'echo');
        this.print(formatColumns(res.candidates), 'dim');
        this.lastTabLine = null;
      } else {
        this.lastTabLine = line;
      }
    }
  }

  private interrupt(): void {
    if (this.mode === 'follow') {
      this.stopFollow(true);
      return;
    }
    if (this.mode === 'password') {
      this.backend!.cancel();
      this.print('', '');
      this.mode = 'input';
      this.input.type = 'text';
      this.input.value = '';
      this.refreshPrompt();
      return;
    }
    this.print(this.promptEl.textContent + this.input.value + '^C', 'echo');
    this.input.value = '';
    this.histIndex = -1;
  }

  private submit(line: string): ExecResult {
    const backend = this.backend!;
    this.print(this.promptEl.textContent + line, 'echo');
    this.histIndex = -1;
    this.lastTabLine = null;
    this.cb.onKeySound?.('enter');
    const res = backend.exec(line);
    this.handle(res);
    return res;
  }

  private submitPassword(value: string): ExecResult {
    this.print(this.promptEl.textContent ?? '', 'echo');
    const res = this.backend!.answer(value);
    this.mode = 'input';
    this.input.type = 'text';
    this.handle(res);
    return res;
  }

  private handle(res: ExecResult): void {
    if (res.clear) this.out.textContent = '';
    if (res.output) this.print(res.output, res.code !== 0 ? 'err' : undefined);
    if (res.code !== 0 && !res.prompt) this.cb.onKeySound?.('error');
    if (res.prompt) {
      this.mode = 'password';
      this.input.type = 'password';
      this.input.value = '';
      this.promptEl.textContent = res.prompt.text;
      this.setStatus('Passwort eingeben (wird nicht angezeigt) · Enter bestätigen · Strg+C abbrechen');
      this.scrollDown();
      return;
    }
    this.setStatus();
    if (res.follow) {
      this.startFollow(res.follow.lines.slice(), res.follow.intervalMs);
      return;
    }
    this.refreshPrompt();
    this.scrollDown();
    if (res.output === 'logout') this.cb.onClose?.();
  }

  private startFollow(lines: string[], interval: number): void {
    this.mode = 'follow';
    this.promptEl.textContent = '';
    this.input.value = '';
    this.root.classList.add('following');
    this.setStatus('tail -f läuft … neue Zeilen erscheinen live · Strg+C beendet');
    this.followTimer = window.setInterval(() => {
      const l = lines.shift();
      if (l !== undefined) this.print(l);
    }, Math.max(120, interval));
  }

  private stopFollow(echo: boolean): void {
    if (this.followTimer !== null) {
      clearInterval(this.followTimer);
      this.followTimer = null;
    }
    if (this.mode !== 'follow') return;
    if (echo) this.print('^C', 'echo');
    this.mode = 'input';
    this.root.classList.remove('following');
    this.setStatus();
    this.refreshPrompt();
  }
}

function formatColumns(items: string[], width = 96): string {
  const w = Math.min(40, Math.max(...items.map((i) => i.length)) + 2);
  const cols = Math.max(1, Math.floor(width / w));
  const rows: string[] = [];
  for (let i = 0; i < items.length; i += cols) rows.push(items.slice(i, i + cols).map((s) => s.padEnd(w)).join('').trimEnd());
  return rows.join('\n');
}
