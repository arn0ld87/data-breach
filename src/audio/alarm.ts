import { Voice, type Kit } from './dsp';

const TONES: [number, number] = [620, 465];
const STEP = 0.6;
const LOOKAHEAD = 2.5;
const FADE = 0.3;

export interface AlarmHandle {
  stop(): void;
}

/** Two-tone looping siren. Notes are scheduled ahead on the audio clock by a light timer. */
export function startAlarm(kit: Kit, dest: AudioNode): AlarmHandle {
  const { ctx } = kit;
  const v = new Voice();
  const t0 = ctx.currentTime;

  const gate = v.n(ctx.createGain());
  gate.gain.setValueAtTime(0, t0);
  gate.gain.linearRampToValueAtTime(1, t0 + FADE);

  const bp = v.n(ctx.createBiquadFilter());
  bp.type = 'bandpass';
  bp.frequency.value = 780;
  bp.Q.value = 0.6;

  const tone = v.n(ctx.createGain());
  const osc = v.n(ctx.createOscillator());
  osc.type = 'triangle';
  osc.frequency.value = TONES[0];
  const sub = v.n(ctx.createOscillator());
  sub.type = 'square';
  sub.frequency.value = TONES[0];
  const subGain = v.n(ctx.createGain());
  subGain.gain.value = 0.12;

  osc.connect(tone);
  sub.connect(subGain).connect(tone);
  tone.connect(bp).connect(gate).connect(dest);
  v.startOpen(osc, t0);
  v.startOpen(sub, t0);

  let next = t0 + 0.02;
  let idx = 0;
  const schedule = (): void => {
    while (next < ctx.currentTime + LOOKAHEAD) {
      const f = TONES[idx++ % 2];
      osc.frequency.setTargetAtTime(f, next, 0.012);
      sub.frequency.setTargetAtTime(f, next, 0.012);
      tone.gain.setValueAtTime(0.55, next);
      tone.gain.linearRampToValueAtTime(0.8, next + 0.07);
      tone.gain.linearRampToValueAtTime(0.6, next + STEP);
      next += STEP;
    }
  };
  schedule();
  const timer = setInterval(schedule, 400);

  let stopped = false;
  return {
    stop(): void {
      if (stopped) return;
      stopped = true;
      clearInterval(timer);
      const now = ctx.currentTime;
      gate.gain.cancelScheduledValues(now);
      gate.gain.setValueAtTime(gate.gain.value, now);
      gate.gain.linearRampToValueAtTime(0, now + FADE);
      v.stopAll(now + FADE + 0.05);
    },
  };
}
