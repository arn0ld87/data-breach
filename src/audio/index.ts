import type { AmbientMode, AudioApi, SfxName } from './api';
import { AudioEngine } from './engine';

export * from './api';
export { AudioEngine } from './engine';

type Ctor = typeof AudioContext;

/** Lazy, SSR/headless-safe audio facade. Nothing is created until init(). */
export function createAudio(): AudioApi {
  let ctx: AudioContext | null = null;
  let engine: AudioEngine | null = null;
  let muted = false;
  let alarm = false;
  let ambient: AmbientMode = 'off';

  const resume = (): void => {
    if (ctx && ctx.state !== 'running') ctx.resume().catch(() => {});
  };

  return {
    init(): void {
      if (typeof window === 'undefined') return;
      if (!ctx) {
        try {
          const Ctx: Ctor | undefined = window.AudioContext ?? (window as unknown as { webkitAudioContext?: Ctor }).webkitAudioContext;
          if (!Ctx) return;
          ctx = new Ctx({ latencyHint: 'interactive' });
          engine = new AudioEngine(ctx, ctx.destination, muted);
          engine.setAmbient(ambient);
          engine.setAlarm(alarm);
        } catch {
          ctx = null;
          engine = null;
          return;
        }
      }
      resume();
    },
    play(name: SfxName, opts?: { volume?: number }): void {
      if (!engine || muted) return;
      resume();
      try {
        engine.play(name, opts?.volume ?? 1);
      } catch {
        /* never let audio break the game */
      }
    },
    setAlarm(on: boolean): void {
      alarm = on;
      try {
        engine?.setAlarm(on);
      } catch {
        /* ignore */
      }
    },
    setAmbient(mode: AmbientMode): void {
      ambient = mode;
      try {
        engine?.setAmbient(mode);
      } catch {
        /* ignore */
      }
    },
    setMuted(m: boolean): void {
      muted = m;
      engine?.setMuted(m);
    },
    isMuted(): boolean {
      return muted;
    },
  };
}
