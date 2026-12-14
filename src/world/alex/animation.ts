import type * as THREE from 'three';
import { RUN, WALK } from './behaviour';
import { clamp, lerp } from './math';
import { HIP, LEG, type FigureJoints } from './procedural-figure';
import type { ScanBone } from './scan-rig';

/** Overrides for a fixed pose (previews and screenshots). */
export interface PoseOptions {
  gait?: number;
  run?: number;
  phase?: number;
  talk?: number;
  look?: number;
  blink?: boolean;
}

/** What the animation needs from the scanned model: joints posed in figure axes. */
export interface JointRig {
  set(name: ScanBone, x: number, y?: number, z?: number): void;
  arm(left: boolean, x: number, y: number, out: number): void;
}

/**
 * Animation state of Alex: blends between idle, walking and running, raises the right hand while he
 * explains something, blinks, and keeps the head on the player. The pose is written to the joints
 * of the stand-in figure and mirrored, joint by joint, onto the scanned model.
 */
export class Animator {
  /** Stride phase in radians. */
  private phase = 0;
  /** 0 = standing, 1 = walking or faster. */
  private gait = 0;
  /** 0 = walking, 1 = running. */
  private run = 0;
  /** 0 = arms relaxed, 1 = explain gesture. */
  private talk = 0;
  private nextBlink = 2;

  /** Advances the blend states from this frame's ground speed and whether he is speaking. */
  advance(dt: number, speed: number, talking: boolean): void {
    this.gait += (Math.min(1, speed / WALK) - this.gait) * (1 - Math.exp(-10 * dt));
    this.run += (clamp((speed - WALK) / (RUN - WALK), 0, 1) - this.run) * (1 - Math.exp(-8 * dt));
    this.phase += (speed * dt * 4.3) / (1 + 0.55 * this.run);
    this.talk += ((talking ? 1 : 0) - this.talk) * (1 - Math.exp(-8 * dt));
  }

  /** Sets the blend states directly; returns the head direction to pose with. */
  fix(t: number, o: PoseOptions): number {
    this.gait = o.gait ?? 0;
    this.run = o.run ?? 0;
    this.phase = o.phase ?? 0;
    this.talk = o.talk ?? 0;
    this.nextBlink = o.blink ? t : t + 9;
    return o.look ?? 0;
  }

  /**
   * Poses the figure for time `t`. `root` is the object that carries the whole character (it bobs
   * with the stride), `lookYaw` the direction to the player relative to the body.
   */
  apply(dt: number, t: number, lookYaw: number, root: THREE.Object3D, f: FigureJoints, rig: JointRig | null): void {
    const gait = this.gait;
    const talk = this.talk;
    const amp = (0.42 + 0.2 * this.run) * gait;
    const s = Math.sin(this.phase);
    const c = Math.cos(this.phase);
    const idle = 1 - gait;

    // legs: the thigh swings, the knee folds while that leg travels forward, the foot stays roughly level
    const bend = (0.95 + 0.5 * this.run) * gait;
    const kL = Math.max(0, c) * bend;
    const kR = Math.max(0, -c) * bend;
    f.legL.rotation.x = -s * amp - kL * 0.32;
    f.legR.rotation.x = s * amp - kR * 0.32;
    f.kneeL.rotation.x = kL + 0.03;
    f.kneeR.rotation.x = kR + 0.03;
    f.footL.rotation.x = -(f.legL.rotation.x + f.kneeL.rotation.x) * 0.55;
    f.footR.rotation.x = -(f.legR.rotation.x + f.kneeR.rotation.x) * 0.55;
    // the straight leg carries him, so the hips sink as the stride opens
    root.position.y = -LEG * (1 - Math.cos(s * amp));

    const breathe = Math.sin(t * 1.5) * 0.004;
    f.upper.position.y = HIP + breathe;
    f.upper.rotation.set(gait * (0.045 + 0.12 * this.run), -s * 0.09 * gait, Math.sin(t * 0.55) * 0.012 * idle);

    // arms counter the legs; the right hand comes up and moves while he explains something
    const sw = amp * 0.85;
    f.armL.rotation.set(s * sw + 0.03 * idle, 0, 0.1);
    f.elbowL.rotation.x = -(0.16 + 0.32 * gait + 0.3 * gait * Math.max(0, -s) + 0.25 * this.run);
    const beat = Math.sin(t * 5.2) * 0.2 + Math.sin(t * 2.3) * 0.12;
    f.armR.rotation.set(lerp(-s * sw + 0.03 * idle, -0.5 + beat * 0.25, talk), talk * 0.3, -0.1 - talk * 0.04);
    f.elbowR.rotation.set(lerp(-(0.16 + 0.32 * gait + 0.3 * gait * Math.max(0, s) + 0.25 * this.run), -1.3 - beat, talk), 0, 0);

    // head keeps looking at the player, nods a little while talking
    f.head.rotation.y = clamp(lookYaw - f.upper.rotation.y, -1.1, 1.1);
    f.head.rotation.x = talk * Math.sin(t * 6.4) * 0.05 + Math.sin(t * 0.9) * 0.015 - f.upper.rotation.x * 0.8;

    if (t >= this.nextBlink + 0.13) this.nextBlink = t + 2.2 + ((t * 7.31) % 1) * 3.4;
    const closed = t >= this.nextBlink && dt >= 0;
    for (const lid of f.lids) lid.visible = closed;

    // the scanned model takes the same pose, joint by joint
    if (!rig) return;
    const up = f.upper.rotation;
    rig.set('Spine', up.x * 0.6, up.y * 0.5, up.z);
    rig.set('Spine1', up.x * 0.4, up.y * 0.5, 0);
    rig.set('LeftUpLeg', f.legL.rotation.x);
    rig.set('RightUpLeg', f.legR.rotation.x);
    rig.set('LeftLeg', f.kneeL.rotation.x);
    rig.set('RightLeg', f.kneeR.rotation.x);
    rig.set('LeftFoot', f.footL.rotation.x);
    rig.set('RightFoot', f.footR.rotation.x);
    rig.arm(true, f.armL.rotation.x, 0, 0);
    rig.arm(false, f.armR.rotation.x, f.armR.rotation.y, talk * 0.06);
    rig.set('LeftForeArm', f.elbowL.rotation.x);
    rig.set('RightForeArm', f.elbowR.rotation.x);
    // the scan holds its chin up a little: level the gaze
    rig.set('Neck', f.head.rotation.x * 0.4 + 0.04, f.head.rotation.y * 0.4);
    rig.set('Head', f.head.rotation.x * 0.6 + 0.09, f.head.rotation.y * 0.6);
  }
}
