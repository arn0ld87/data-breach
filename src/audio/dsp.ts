/** Low-level synthesis helpers shared by sfx, ambient and alarm. Works with any BaseAudioContext. */

export const TINY = 0.0001;

export interface Kit {
  ctx: BaseAudioContext;
  white: AudioBuffer;
  pink: AudioBuffer;
}

export const rnd = (a: number, b: number): number => a + Math.random() * (b - a);
export const mtof = (m: number): number => 440 * Math.pow(2, (m - 69) / 12);
/** Random detune of +-cents around f. */
export const vary = (f: number, cents = 40): number => f * Math.pow(2, rnd(-cents, cents) / 1200);

/** Render a loop-safe noise buffer (tail is cross-faded into the head so looping does not tick). */
export function makeNoise(ctx: BaseAudioContext, seconds: number, pink: boolean): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds);
  const xf = 2048;
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const raw = new Float32Array(len + xf);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (let i = 0; i < raw.length; i++) {
    const w = Math.random() * 2 - 1;
    if (pink) {
      b0 = 0.99886 * b0 + w * 0.0555179;
      b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.969 * b2 + w * 0.153852;
      b3 = 0.8665 * b3 + w * 0.3104856;
      b4 = 0.55 * b4 + w * 0.5329522;
      b5 = -0.7616 * b5 - w * 0.016898;
      raw[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
      b6 = w * 0.115926;
    } else {
      raw[i] = w * 0.7;
    }
  }
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) {
    d[i] = i < xf ? raw[i] * (i / xf) + raw[len + i] * (1 - i / xf) : raw[i];
  }
  return buf;
}

/** Tracks the nodes of one voice so they can all be disconnected once its sources end. */
export class Voice {
  private nodes: AudioNode[] = [];
  private srcs: AudioScheduledSourceNode[] = [];
  private sealed = false;
  constructor(private onDone: () => void = () => {}) {}

  n<T extends AudioNode>(node: T): T {
    this.nodes.push(node);
    return node;
  }
  /** Start a source with a fixed lifetime. */
  start(src: AudioScheduledSourceNode, t0: number, t1: number, offset?: number): void {
    if (src instanceof AudioBufferSourceNode && offset !== undefined) src.start(t0, offset);
    else src.start(t0);
    src.stop(t1);
    this.srcs.push(src);
  }
  /** Start a source that runs until stopAll(). */
  startOpen(src: AudioScheduledSourceNode, t0: number): void {
    src.start(t0);
    this.srcs.push(src);
  }
  stopAll(when: number): void {
    for (const s of this.srcs) s.stop(when);
    this.seal();
  }
  /** Call once all sources have been started; disconnects everything after the last one ends. */
  seal(): void {
    if (this.sealed) return;
    this.sealed = true;
    let pending = this.srcs.length;
    if (pending === 0) return this.cleanup();
    for (const s of this.srcs) {
      s.onended = () => {
        if (--pending === 0) this.cleanup();
      };
    }
  }
  private cleanup(): void {
    for (const n of this.nodes) {
      try {
        n.disconnect();
      } catch {
        /* already disconnected */
      }
    }
    this.nodes = [];
    this.srcs = [];
    this.onDone();
  }
}

/** Percussive envelope: 0 -> peak (linear) -> ~0 (exponential), ends at exactly 0. */
export function env(g: AudioParam, t: number, peak: number, atk: number, dur: number): void {
  g.setValueAtTime(0, t);
  g.linearRampToValueAtTime(peak, t + atk);
  g.exponentialRampToValueAtTime(TINY, t + dur);
  g.linearRampToValueAtTime(0, t + dur + 0.01);
}

export interface ToneOpts {
  type: OscillatorType;
  f0: number;
  f1?: number;
  t: number;
  dur: number;
  peak: number;
  atk?: number;
  /** optional lowpass cutoff */
  lp?: number;
  detune?: number;
}

export function tone(v: Voice, kit: Kit, out: AudioNode, o: ToneOpts): void {
  const { ctx } = kit;
  const osc = v.n(ctx.createOscillator());
  osc.type = o.type;
  osc.frequency.setValueAtTime(o.f0, o.t);
  if (o.f1 !== undefined) osc.frequency.exponentialRampToValueAtTime(o.f1, o.t + o.dur);
  if (o.detune) osc.detune.value = o.detune;
  const g = v.n(ctx.createGain());
  env(g.gain, o.t, o.peak, o.atk ?? 0.005, o.dur);
  let node: AudioNode = osc;
  if (o.lp) {
    const f = v.n(ctx.createBiquadFilter());
    f.type = 'lowpass';
    f.frequency.value = o.lp;
    osc.connect(f);
    node = f;
  }
  node.connect(g).connect(out);
  v.start(osc, o.t, o.t + o.dur + 0.03);
}

/** Sustained pad note with linear attack and release (no exponential, no clicks). */
export function padNote(v: Voice, kit: Kit, out: AudioNode, type: OscillatorType, f: number, t: number, dur: number, peak: number, atk: number, lp?: number): void {
  const { ctx } = kit;
  const osc = v.n(ctx.createOscillator());
  osc.type = type;
  osc.frequency.value = f;
  const g = v.n(ctx.createGain());
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(peak, t + atk);
  g.gain.setValueAtTime(peak, t + dur * 0.55);
  g.gain.linearRampToValueAtTime(0, t + dur);
  let node: AudioNode = osc;
  if (lp) {
    const f2 = v.n(ctx.createBiquadFilter());
    f2.type = 'lowpass';
    f2.frequency.value = lp;
    osc.connect(f2);
    node = f2;
  }
  node.connect(g).connect(out);
  v.start(osc, t, t + dur + 0.02);
}

/** Inharmonic bell/metal partial stack. */
export function bell(v: Voice, kit: Kit, out: AudioNode, f: number, t: number, peak: number, dur: number, ratios: number[] = [1, 2.76, 5.4]): void {
  ratios.forEach((r, i) => {
    tone(v, kit, out, { type: 'sine', f0: f * r, t, dur: dur / (1 + i * 0.6), peak: peak / (1 + i * 1.2) });
  });
}

export interface BurstOpts {
  t: number;
  dur: number;
  peak: number;
  atk?: number;
  filter: BiquadFilterType;
  f0: number;
  f1?: number;
  q?: number;
  white?: boolean;
}

export function burst(v: Voice, kit: Kit, out: AudioNode, o: BurstOpts): void {
  const { ctx } = kit;
  const src = v.n(ctx.createBufferSource());
  src.buffer = o.white ? kit.white : kit.pink;
  const f = v.n(ctx.createBiquadFilter());
  f.type = o.filter;
  f.frequency.setValueAtTime(o.f0, o.t);
  if (o.f1 !== undefined) f.frequency.exponentialRampToValueAtTime(o.f1, o.t + o.dur);
  f.Q.value = o.q ?? 0.8;
  const g = v.n(ctx.createGain());
  env(g.gain, o.t, o.peak, o.atk ?? 0.003, o.dur);
  src.connect(f).connect(g).connect(out);
  const buf = src.buffer;
  const offset = Math.random() * Math.max(0, buf.duration - o.dur - 0.1);
  v.start(src, o.t, o.t + o.dur + 0.03, offset);
}
