import type { AmbientMode, SfxName } from './api';
import { SFX } from './sfx';
import { buildAmbient, type AmbientLayer } from './ambient';
import { startAlarm, type AlarmHandle } from './alarm';
import { Voice, makeNoise, type Kit } from './dsp';

const MASTER_LEVEL = 0.75;
const SFX_LEVEL = 0.85;
const AMBIENT_LEVEL = 0.55;
const ALARM_LEVEL = 0.16; // ~ -16 dB under the rest
const AMBIENT_FADE = 2;
const MAX_VOICES = 24;
const MIN_GAP: Partial<Record<SfxName, number>> = { key: 0.025, footstep: 0.025 };

/**
 * Audio graph + voices on any BaseAudioContext (a real AudioContext in the game,
 * an OfflineAudioContext in tests).
 * sfx / ambient / alarm bus -> master -> compressor (soft limiter) -> destination
 */
export class AudioEngine {
  readonly kit: Kit;
  readonly master: GainNode;
  readonly sfxBus: GainNode;
  readonly ambientBus: GainNode;
  readonly alarmBus: GainNode;
  private active = 0;
  private lastPlayed = new Map<SfxName, number>();
  private ambient: { mode: AmbientMode; layer: AmbientLayer | null } = { mode: 'off', layer: null };
  private alarm: AlarmHandle | null = null;

  constructor(readonly ctx: BaseAudioContext, destination: AudioNode = ctx.destination, muted = false) {
    this.kit = { ctx, white: makeNoise(ctx, 3, false), pink: makeNoise(ctx, 3, true) };
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -10;
    comp.knee.value = 20;
    comp.ratio.value = 6;
    comp.attack.value = 0.004;
    comp.release.value = 0.2;
    this.master = ctx.createGain();
    this.master.gain.value = muted ? 0 : MASTER_LEVEL;
    this.master.connect(comp).connect(destination);
    const bus = (level: number): GainNode => {
      const g = ctx.createGain();
      g.gain.value = level;
      g.connect(this.master);
      return g;
    };
    this.sfxBus = bus(SFX_LEVEL);
    this.ambientBus = bus(AMBIENT_LEVEL);
    this.alarmBus = bus(ALARM_LEVEL);
  }

  /** `at` defaults to now; the rate limit uses the audio clock. */
  play(name: SfxName, volume = 1, at?: number): boolean {
    const fn = SFX[name];
    if (!fn) return false;
    const now = this.ctx.currentTime;
    const gap = MIN_GAP[name];
    const last = this.lastPlayed.get(name);
    if (gap !== undefined && last !== undefined && now - last < gap) return false;
    if (this.active >= MAX_VOICES) return false;
    this.lastPlayed.set(name, now);

    this.active++;
    const v = new Voice(() => {
      this.active--;
    });
    const out = v.n(this.ctx.createGain());
    out.gain.value = Math.max(0, Math.min(1.5, volume));
    out.connect(this.sfxBus);
    fn(v, this.kit, out, (at ?? now) + 0.005);
    v.seal();
    return true;
  }

  setMuted(muted: boolean): void {
    const g = this.master.gain;
    const now = this.ctx.currentTime;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.setTargetAtTime(muted ? 0 : MASTER_LEVEL, now, 0.04);
  }

  setAlarm(on: boolean): void {
    if (on && !this.alarm) this.alarm = startAlarm(this.kit, this.alarmBus);
    else if (!on && this.alarm) {
      this.alarm.stop();
      this.alarm = null;
    }
  }

  setAmbient(mode: AmbientMode): void {
    if (mode === this.ambient.mode) return;
    const now = this.ctx.currentTime;
    const old = this.ambient.layer;
    if (old) {
      old.gain.gain.cancelScheduledValues(now);
      old.gain.gain.setValueAtTime(old.gain.gain.value, now);
      old.gain.gain.linearRampToValueAtTime(0, now + AMBIENT_FADE);
      old.voice.stopAll(now + AMBIENT_FADE + 0.1);
    }
    let layer: AmbientLayer | null = null;
    if (mode !== 'off') {
      layer = buildAmbient(this.kit, mode, this.ambientBus);
      layer.gain.gain.setValueAtTime(0, now);
      layer.gain.gain.linearRampToValueAtTime(1, now + AMBIENT_FADE);
    }
    this.ambient = { mode, layer };
  }

  dispose(): void {
    this.setAlarm(false);
    this.setAmbient('off');
  }
}
