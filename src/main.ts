import './styles/index.css';
import { createWorld } from './world/index.ts';
import { createAudio } from './audio/index.ts';
import { Ui } from './ui/ui.ts';
import { Game } from './game/game.ts';
import { startGamepad } from './input/gamepad.ts';

const params = new URLSearchParams(location.search);
const quality = params.get('quality') === 'low' ? 'low' : 'high';

const stage = document.getElementById('stage')!;
const uiRoot = document.getElementById('ui')!;

const audio = createAudio();

function fail(err: unknown): void {
  console.error(err);
  const box = document.createElement('div');
  box.className = 'fatal';
  box.textContent = `Data Breach konnte nicht starten: ${err instanceof Error ? err.message : String(err)}. Wird WebGL von diesem Browser unterstützt?`;
  document.body.append(box);
}

try {
  const world = createWorld(stage, {
    quality,
    onSound: (name) => audio.play(name, name === 'footstep' ? { volume: 0.6 } : undefined),
  });

  // The game is created after the Ui, but Ui callbacks need the game: late-bind through a holder.
  const ref: { game: Game | null } = { game: null };
  const ui = new Ui(uiRoot, {
    onKeySound: (k) => audio.play(k),
    onClose: () => ref.game?.closeTerminal(),
    onHint: () => ref.game?.requestHint(),
    onCheats: () => ref.game?.toggleCheats(),
    onCheatsToggle: () => ref.game?.toggleCheats(),
    onHintClick: () => ref.game?.requestHint(),
    onToggleMute: () => ref.game?.toggleMute(),
    playVoice: (id) => ref.game?.voice.play(id) ?? Promise.resolve(false),
    stopVoice: () => ref.game?.voice.stop(),
    onTuxTalking: (t) => world.setTuxTalking(t),
    onTuxBlip: () => audio.play('tux', { volume: 0.5 }),
  });
  const game = new Game(world, audio, ui);
  ref.game = game;

  // Clicking the 3D view (re)captures the mouse.
  world.canvas.addEventListener('click', () => {
    audio.init();
    const s = game.debugState();
    if (s.mode === 'play' && !s.terminalOpen) world.requestPointerLock();
  });

  game.boot();

  startGamepad({
    setAnalog: (input) => world.setAnalogInput(input),
    onConnect: (name) => {
      audio.init();
      ui.toast('Controller verbunden', `${name}: linker Stick laufen, rechter Stick umsehen, ✕ benutzen, R1 Terminal, △ Spickzettel, □ Tipp, ○ zurück.`);
    },
    menuActive: () => ui.isMenuOpen() || ui.isVictoryOpen(),
    terminalOpen: () => ui.terminal.isOpen(),
  });

  // Handle for automated QA and curious players.
  (window as unknown as Record<string, unknown>).__kb = { game, world, audio, ui };
} catch (err) {
  fail(err);
}
