import type { SfxName } from './api';
import { Voice, burst, bell, mtof, padNote, rnd, tone, vary, type Kit } from './dsp';

type SfxFn = (v: Voice, kit: Kit, out: AudioNode, t: number) => void;

const key: SfxFn = (v, kit, out, t) => {
  burst(v, kit, out, { t, dur: 0.014, peak: 0.2, filter: 'bandpass', f0: vary(3000, 300), q: 1.2, white: true });
  tone(v, kit, out, { type: 'sine', f0: vary(1500, 200), f1: 900, t, dur: 0.018, peak: 0.07 });
};

const enter: SfxFn = (v, kit, out, t) => {
  burst(v, kit, out, { t, dur: 0.03, peak: 0.25, filter: 'bandpass', f0: 1800, q: 1, white: true });
  tone(v, kit, out, { type: 'sine', f0: 240, f1: 120, t, dur: 0.06, peak: 0.3 });
};

const error: SfxFn = (v, kit, out, t) => {
  tone(v, kit, out, { type: 'square', f0: 120, f1: 105, t, dur: 0.12, peak: 0.22, atk: 0.008, lp: 700 });
  tone(v, kit, out, { type: 'square', f0: 127, f1: 110, t, dur: 0.12, peak: 0.12, atk: 0.008, lp: 700 });
};

const success: SfxFn = (v, kit, out, t) => {
  [[880, 0], [1318.5, 0.13]].forEach(([f, d]) => {
    tone(v, kit, out, { type: 'sine', f0: f, t: t + d, dur: 0.55, peak: 0.2, atk: 0.008 });
    tone(v, kit, out, { type: 'triangle', f0: f * 2, t: t + d, dur: 0.3, peak: 0.05, atk: 0.008 });
  });
};

const unlock: SfxFn = (v, kit, out, t) => {
  [72, 76, 79, 84, 88].forEach((m, i) => {
    const tt = t + i * 0.07;
    tone(v, kit, out, { type: 'triangle', f0: mtof(m), t: tt, dur: i === 4 ? 0.55 : 0.2, peak: 0.16, atk: 0.006 });
    tone(v, kit, out, { type: 'sine', f0: mtof(m + 12), t: tt, dur: 0.15, peak: 0.04, atk: 0.006 });
  });
};

const door: SfxFn = (v, kit, out, t) => {
  // pneumatic hiss
  burst(v, kit, out, { t, dur: 1.0, peak: 0.28, atk: 0.04, filter: 'bandpass', f0: 3200, f1: 1800, q: 0.9, white: true });
  // servo sweep: falling saw through lowpass
  tone(v, kit, out, { type: 'sawtooth', f0: 260, f1: 70, t: t + 0.05, dur: 1.1, peak: 0.13, atk: 0.08, lp: 650 });
  tone(v, kit, out, { type: 'square', f0: 130, f1: 36, t: t + 0.05, dur: 1.1, peak: 0.05, atk: 0.08, lp: 300 });
  // final clunk
  tone(v, kit, out, { type: 'sine', f0: 90, f1: 38, t: t + 1.3, dur: 0.3, peak: 0.55, atk: 0.004 });
  burst(v, kit, out, { t: t + 1.3, dur: 0.12, peak: 0.3, filter: 'lowpass', f0: 600, f1: 120 });
  tone(v, kit, out, { type: 'triangle', f0: 410, f1: 380, t: t + 1.3, dur: 0.12, peak: 0.06 });
};

const powerup: SfxFn = (v, kit, out, t) => {
  const dur = 1.4;
  [[1, 0.28], [2, 0.14], [3, 0.08], [4, 0.04]].forEach(([h, p]) => {
    const { ctx } = kit;
    const o = v.n(ctx.createOscillator());
    o.type = h === 1 ? 'sawtooth' : 'triangle';
    o.frequency.setValueAtTime(60 * h, t);
    o.frequency.exponentialRampToValueAtTime(240 * h, t + dur);
    const lp = v.n(ctx.createBiquadFilter());
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(300, t);
    lp.frequency.exponentialRampToValueAtTime(3500, t + dur);
    const g = v.n(ctx.createGain());
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(p, t + dur * 0.8);
    g.gain.linearRampToValueAtTime(0, t + dur + 0.2);
    o.connect(lp).connect(g).connect(out);
    v.start(o, t, t + dur + 0.25);
  });
  // sparkle
  for (let i = 0; i < 9; i++) {
    const tt = t + 0.5 + i * 0.1 + rnd(0, 0.05);
    tone(v, kit, out, { type: 'sine', f0: rnd(2200, 6000), t: tt, dur: 0.09, peak: rnd(0.025, 0.05), atk: 0.004 });
  }
};

const spark: SfxFn = (v, kit, out, t) => {
  [0, 0.035, 0.08].forEach((d, i) => {
    burst(v, kit, out, { t: t + d, dur: 0.04 - i * 0.008, peak: 0.22, filter: 'highpass', f0: vary(3500, 400), q: 0.7, white: true });
  });
  tone(v, kit, out, { type: 'square', f0: vary(2400, 300), f1: 350, t, dur: 0.09, peak: 0.06, lp: 4000 });
};

const explosion: SfxFn = (v, kit, out, t) => {
  burst(v, kit, out, { t, dur: 1.4, peak: 0.75, atk: 0.006, filter: 'lowpass', f0: 4500, f1: 70, q: 0.7 });
  tone(v, kit, out, { type: 'sine', f0: 60, f1: 38, t, dur: 0.9, peak: 0.7, atk: 0.006 });
  tone(v, kit, out, { type: 'sine', f0: 50, t: t + 0.02, dur: 1.0, peak: 0.4, atk: 0.01 });
};

const vault: SfxFn = (v, kit, out, t) => {
  [0, 0.21, 0.43, 0.72].forEach((d, i) => {
    const base = vary(260 + i * 55, 80);
    bell(v, kit, out, base, t + d, 0.28, 0.28, [1, 2.76, 5.4, 8.93]);
    burst(v, kit, out, { t: t + d, dur: 0.03, peak: 0.12, filter: 'bandpass', f0: 2000, q: 1.5, white: true });
    tone(v, kit, out, { type: 'sine', f0: 110, f1: 70, t: t + d, dur: 0.12, peak: 0.2 });
  });
};

const tux: SfxFn = (v, kit, out, t) => {
  const pool = [660, 784, 880, 988, 1175, 1319];
  const n = 3 + Math.floor(Math.random() * 2);
  let last = -1;
  for (let i = 0; i < n; i++) {
    let idx = Math.floor(Math.random() * pool.length);
    if (idx === last) idx = (idx + 2) % pool.length;
    last = idx;
    const f = pool[idx];
    tone(v, kit, out, { type: i % 2 ? 'triangle' : 'sine', f0: f, f1: f * rnd(1.05, 1.2), t: t + i * 0.085, dur: 0.075, peak: 0.16, atk: 0.008 });
  }
};

const footstep: SfxFn = (v, kit, out, t) => {
  burst(v, kit, out, { t, dur: 0.07, peak: 0.3, filter: 'lowpass', f0: vary(700, 300), q: 0.8 });
  tone(v, kit, out, { type: 'sine', f0: vary(130, 150), f1: 65, t, dur: 0.06, peak: 0.22 });
  tone(v, kit, out, { type: 'sine', f0: vary(1100, 300), t, dur: 0.05, peak: 0.018 });
};

const uiOpen: SfxFn = (v, kit, out, t) => {
  tone(v, kit, out, { type: 'triangle', f0: 420, f1: 1000, t, dur: 0.13, peak: 0.22, atk: 0.01 });
  tone(v, kit, out, { type: 'sine', f0: 1260, t: t + 0.07, dur: 0.1, peak: 0.05 });
};

const uiClose: SfxFn = (v, kit, out, t) => {
  tone(v, kit, out, { type: 'triangle', f0: 900, f1: 350, t, dur: 0.12, peak: 0.2, atk: 0.01 });
};

const sector: SfxFn = (v, kit, out, t) => {
  const { ctx } = kit;
  const src = v.n(ctx.createBufferSource());
  src.buffer = kit.pink;
  const bp = v.n(ctx.createBiquadFilter());
  bp.type = 'bandpass';
  bp.Q.value = 2.2;
  bp.frequency.setValueAtTime(220, t);
  bp.frequency.exponentialRampToValueAtTime(2600, t + 0.5);
  bp.frequency.exponentialRampToValueAtTime(350, t + 1.1);
  const g = v.n(ctx.createGain());
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(0.4, t + 0.5);
  g.gain.linearRampToValueAtTime(0, t + 1.15);
  src.connect(bp).connect(g).connect(out);
  v.start(src, t, t + 1.2, 0.2);
  tone(v, kit, out, { type: 'sine', f0: 80, f1: 160, t, dur: 1.0, peak: 0.12, atk: 0.4 });
};

const CHORDS = [
  [60, 64, 67], // I
  [55, 59, 62], // V
  [57, 60, 64], // vi
  [53, 57, 60], // IV
];

const victory: SfxFn = (v, kit, out, t) => {
  const step = 0.72;
  const chord = (notes: number[], at: number, dur: number, bright: boolean) => {
    notes.forEach((m) => {
      padNote(v, kit, out, 'sawtooth', mtof(m), at, dur, 0.035, 0.1, 1500);
      padNote(v, kit, out, 'triangle', mtof(m + 12), at, dur, 0.05, 0.08);
    });
    padNote(v, kit, out, 'sine', mtof(notes[0] - 12), at, dur, 0.1, 0.06);
    bell(v, kit, out, mtof(notes[notes.length - 1] + 12), at, bright ? 0.1 : 0.07, bright ? 1.4 : 0.6);
  };
  CHORDS.forEach((c, i) => chord(c, t + i * step, step + 0.18, false));
  const fin = t + CHORDS.length * step;
  chord([60, 64, 67, 72], fin, 1.7, true);
  [72, 76, 79, 84, 88, 91].forEach((m, i) => {
    bell(v, kit, out, mtof(m), fin + 0.05 + i * 0.1, 0.07, 0.9);
  });
};

export const SFX: Record<SfxName, SfxFn> = {
  key,
  enter,
  error,
  success,
  unlock,
  door,
  powerup,
  spark,
  explosion,
  vault,
  tux,
  footstep,
  'ui-open': uiOpen,
  'ui-close': uiClose,
  sector,
  victory,
};

