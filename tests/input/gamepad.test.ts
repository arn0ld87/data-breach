import { describe, expect, it } from 'vitest';
import { BUTTON_KEYS, readAnalog, stick } from '../../src/input/gamepad';

const pad = (axes: number[], pressed: number[] = []) => ({
  axes,
  buttons: Array.from({ length: 18 }, (_, i) => ({ pressed: pressed.includes(i), touched: false, value: pressed.includes(i) ? 1 : 0 })),
});

describe('stick dead zone', () => {
  it('ignores drift near the centre', () => {
    expect(stick(0.1, -0.1)).toEqual([0, 0]);
  });
  it('reaches full deflection and never exceeds it', () => {
    expect(stick(1, 0)[0]).toBeCloseTo(1);
    expect(Math.hypot(...stick(1, 1))).toBeCloseTo(1);
  });
  it('starts from zero right after the dead zone (no jump)', () => {
    expect(stick(0.17, 0)[0]).toBeLessThan(0.05);
  });
});

describe('controller to game input', () => {
  it('left stick up walks forward, right strafes right', () => {
    const a = readAnalog(pad([0, -1, 0, 0]));
    expect(a.moveY).toBeCloseTo(1);
    expect(readAnalog(pad([1, 0, 0, 0])).moveX).toBeCloseTo(1);
  });
  it('right stick turns and looks, with up as positive', () => {
    const a = readAnalog(pad([0, 0, 1, -1].map((v) => v * 0.7071)));
    expect(a.lookX).toBeGreaterThan(0);
    expect(a.lookY).toBeGreaterThan(0);
  });
  it('small look tilts are damped for aiming', () => {
    expect(readAnalog(pad([0, 0, 0.5, 0])).lookX).toBeLessThan(0.3);
  });
  it('L3, R2 or L1 run', () => {
    for (const b of [10, 7, 4]) expect(readAnalog(pad([0, 0, 0, 0], [b])).run).toBe(true);
    expect(readAnalog(pad([0, 0, 0, 0])).run).toBe(false);
  });
  it('a resting pad gives no input', () => {
    expect(readAnalog(pad([0.02, -0.03, 0.01, 0]))).toEqual({ moveX: 0, moveY: 0, lookX: 0, lookY: 0, run: false });
  });
  it('face buttons map to the keys the game handles', () => {
    expect(BUTTON_KEYS[0]).toBe('e');
    expect(BUTTON_KEYS[1]).toBe('Escape');
    expect(BUTTON_KEYS[5]).toBe('Tab');
  });
});
