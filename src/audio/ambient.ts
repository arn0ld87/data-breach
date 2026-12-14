import type { AmbientMode } from './api';
import { Voice, type Kit } from './dsp';

export interface AmbientLayer {
  gain: GainNode;
  voice: Voice;
}

/** Build the (open-ended) node graph for one ambient mode. Output is a gain node at 0, to be faded in. */
export function buildAmbient(kit: Kit, mode: Exclude<AmbientMode, 'off'>, dest: AudioNode): AmbientLayer {
  const { ctx } = kit;
  const v = new Voice();
  const t = ctx.currentTime;
  const out = v.n(ctx.createGain());
  out.gain.value = 0;
  out.connect(dest);

  const osc = (type: OscillatorType, f: number, detuneCents = 0): OscillatorNode => {
    const o = v.n(ctx.createOscillator());
    o.type = type;
    o.frequency.value = f;
    o.detune.value = detuneCents;
    v.startOpen(o, t);
    return o;
  };
  const gain = (value: number, to: AudioNode): GainNode => {
    const g = v.n(ctx.createGain());
    g.gain.value = value;
    g.connect(to);
    return g;
  };
  const filter = (type: BiquadFilterType, f: number, to: AudioNode, q = 0.7): BiquadFilterNode => {
    const b = v.n(ctx.createBiquadFilter());
    b.type = type;
    b.frequency.value = f;
    b.Q.value = q;
    b.connect(to);
    return b;
  };
  /** LFO modulating an AudioParam: base value +- depth. */
  const lfo = (rate: number, depth: number, target: AudioParam): void => {
    const l = osc('sine', rate);
    const d = gain(depth, target as unknown as AudioNode);
    l.connect(d);
  };
  const noiseLoop = (): AudioBufferSourceNode => {
    const s = v.n(ctx.createBufferSource());
    s.buffer = kit.pink;
    s.loop = true;
    v.startOpen(s, t);
    return s;
  };
  const hum = (level: number): void => {
    const h = gain(level, out);
    osc('sine', 50).connect(h);
    const h2 = gain(level * 0.4, out);
    osc('sine', 100).connect(h2);
  };

  if (mode === 'tense') {
    hum(0.06);
    // dark drone: detuned low saws with minor second + tritone tension
    const lp = filter('lowpass', 320, gain(0.55, out), 1.2);
    lfo(0.07, 160, lp.frequency);
    const notes: Array<[number, number, number]> = [[55, -7, 0.07], [55, 8, 0.07], [58.27, 0, 0.05], [77.78, 3, 0.04]];
    for (const [f, d, a] of notes) osc('sawtooth', f, d).connect(gain(a, lp));
    // faint air conditioning
    const ac = filter('bandpass', 900, gain(0.05, out), 0.5);
    lfo(0.05, 250, ac.frequency);
    noiseLoop().connect(ac);
  } else if (mode === 'calm') {
    hum(0.035);
    // warm open-fifth pad
    const lp = filter('lowpass', 1300, gain(0.6, out), 0.8);
    lfo(0.1, 450, lp.frequency);
    const notes: Array<[number, OscillatorType, number, number]> = [
      [146.83, 'sawtooth', -6, 0.05],
      [146.83, 'sawtooth', 6, 0.05],
      [220, 'sawtooth', 4, 0.04],
      [293.66, 'triangle', 0, 0.06],
      [440, 'sine', 0, 0.02],
    ];
    for (const [f, ty, d, a] of notes) osc(ty, f, d).connect(gain(a, lp));
    const ac = filter('bandpass', 1000, gain(0.02, out), 0.5);
    noiseLoop().connect(ac);
  } else {
    hum(0.02);
    // bright major pad
    const lp = filter('lowpass', 2600, gain(0.6, out), 0.7);
    lfo(0.12, 600, lp.frequency);
    const notes: Array<[number, OscillatorType, number, number]> = [
      [130.81, 'sawtooth', -5, 0.04],
      [261.63, 'sawtooth', 5, 0.045],
      [329.63, 'sawtooth', -4, 0.04],
      [392, 'sawtooth', 4, 0.04],
      [523.25, 'triangle', 0, 0.05],
    ];
    for (const [f, ty, d, a] of notes) osc(ty, f, d).connect(gain(a, lp));
    // gentle shimmer: high partials with slow amplitude LFOs
    [[1046.5, 0.31], [1318.5, 0.43], [1568, 0.37]].forEach(([f, r]) => {
      const sg = gain(0.012, out);
      osc('sine', f).connect(sg);
      lfo(r, 0.011, sg.gain);
    });
  }
  return { gain: out, voice: v };
}
