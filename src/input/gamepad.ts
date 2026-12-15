/**
 * Game controller support through the browser Gamepad API (standard mapping: DualShock 4,
 * DualSense, Xbox pads). Sticks drive the player directly; buttons are translated into the key
 * presses the game and the menus already understand, so there is one input path to maintain.
 *
 * Typing commands still needs a keyboard: the controller walks, looks, interacts and navigates.
 * With the terminal open, Cross runs the current line and the d-pad recalls earlier lines.
 */

export interface AnalogInput {
  /** Strafe, -1 (left) .. 1 (right). */
  moveX: number;
  /** Walk, -1 (back) .. 1 (forward). */
  moveY: number;
  /** Turn, -1 (left) .. 1 (right). */
  lookX: number;
  /** Look, -1 (down) .. 1 (up). */
  lookY: number;
  run: boolean;
}

export const NO_INPUT: AnalogInput = { moveX: 0, moveY: 0, lookX: 0, lookY: 0, run: false };

/** Standard-mapping button index -> key the game handles (PlayStation names in comments). */
export const BUTTON_KEYS: Record<number, string> = {
  0: 'e', // Cross: interact / confirm
  1: 'Escape', // Circle: back, close terminal or cheatsheet
  2: 't', // Square: hint
  3: 'h', // Triangle: cheatsheet
  5: 'Tab', // R1: open the cyber deck
  8: 'm', // Share: mute
  9: 'Escape', // Options: menu
  17: 'Tab', // Touchpad click: open the cyber deck
};

const DPAD = { up: 12, down: 13, left: 14, right: 15 } as const;
const DEADZONE = 0.16;

/** Radial dead zone with rescaling, so small stick drift does nothing and full tilt is still 1. */
export function stick(x: number, y: number): [number, number] {
  const len = Math.hypot(x, y);
  if (len < DEADZONE) return [0, 0];
  const k = Math.min(1, (len - DEADZONE) / (1 - DEADZONE)) / len;
  return [x * k, y * k];
}

/** Sticks and run button of a pad as game input (looking gets a soft curve for fine aiming). */
export function readAnalog(pad: Pick<Gamepad, 'axes' | 'buttons'>): AnalogInput {
  const [mx, my] = stick(pad.axes[0] ?? 0, pad.axes[1] ?? 0);
  const [lx, ly] = stick(pad.axes[2] ?? 0, pad.axes[3] ?? 0);
  const curve = (v: number): number => v * (0.35 + 0.65 * Math.abs(v));
  const pressed = (i: number): boolean => pad.buttons[i]?.pressed === true;
  return { moveX: mx, moveY: -my || 0, lookX: curve(lx), lookY: curve(-ly) || 0, run: pressed(10) || pressed(7) || pressed(4) };
}

export interface GamepadHost {
  /** Called every frame while a pad is connected (and once with NO_INPUT when it goes away). */
  setAnalog(input: AnalogInput): void;
  /** A pad was plugged in or woke up. */
  onConnect(name: string): void;
  /** True while buttons should move focus through on-screen buttons (menu, victory screen). */
  menuActive(): boolean;
  /** True while the terminal has the keyboard: Cross sends Enter, the d-pad walks the history. */
  terminalOpen(): boolean;
}

function press(key: string): void {
  const target = (document.activeElement as HTMLElement | null) ?? document.body;
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
}

/** Move keyboard focus through the visible buttons, like Tab / Shift+Tab would. */
function moveFocus(dir: 1 | -1): void {
  const all = [...document.querySelectorAll<HTMLElement>('button, a[href]')].filter((b) => b.offsetParent !== null && !(b as HTMLButtonElement).disabled);
  if (!all.length) return;
  const at = all.indexOf(document.activeElement as HTMLElement);
  all[(at + dir + all.length) % all.length]!.focus();
}

/** Start polling. Returns a function that stops it. */
export function startGamepad(host: GamepadHost): () => void {
  if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') return () => undefined;
  const down = new Set<number>();
  let active: number | null = null;
  let raf = 0;
  let stopped = false;

  const onConnect = (e: GamepadEvent): void => {
    if (active === null) active = e.gamepad.index;
    host.onConnect(e.gamepad.id.replace(/\s*\(.*\)\s*$/, ''));
  };
  const onDisconnect = (e: GamepadEvent): void => {
    if (e.gamepad.index !== active) return;
    active = null;
    down.clear();
    host.setAnalog(NO_INPUT);
  };
  window.addEventListener('gamepadconnected', onConnect);
  window.addEventListener('gamepaddisconnected', onDisconnect);

  const edge = (pad: Gamepad, i: number): boolean => {
    const now = pad.buttons[i]?.pressed === true;
    const was = down.has(i);
    if (now) down.add(i);
    else down.delete(i);
    return now && !was;
  };

  const frame = (): void => {
    if (stopped) return;
    raf = requestAnimationFrame(frame);
    const pads = navigator.getGamepads();
    const pad = (active !== null ? pads[active] : null) ?? pads.find((p) => p?.connected) ?? null;
    if (!pad) return;
    active = pad.index;
    host.setAnalog(readAnalog(pad));

    const menu = host.menuActive();
    if (edge(pad, DPAD.up) || edge(pad, DPAD.left)) menu ? moveFocus(-1) : press('ArrowUp');
    if (edge(pad, DPAD.down) || edge(pad, DPAD.right)) menu ? moveFocus(1) : press('ArrowDown');
    const typing = host.terminalOpen();
    for (const [index, mapped] of Object.entries(BUTTON_KEYS)) {
      if (!edge(pad, Number(index))) continue;
      // In the terminal letters would only be noise: Cross runs the line, Circle / Options leave.
      const key = typing ? (Number(index) === 0 ? 'Enter' : mapped === 'Escape' ? 'Escape' : null) : mapped;
      if (key === null) continue;
      const focused = document.activeElement as HTMLElement | null;
      // Cross on a focused on-screen button clicks it (menus, victory screen, cheatsheet).
      if (!typing && Number(index) === 0 && focused && focused.matches('button, a[href]') && focused.offsetParent !== null) focused.click();
      else press(key);
    }
  };
  raf = requestAnimationFrame(frame);

  return () => {
    stopped = true;
    cancelAnimationFrame(raf);
    window.removeEventListener('gamepadconnected', onConnect);
    window.removeEventListener('gamepaddisconnected', onDisconnect);
  };
}
