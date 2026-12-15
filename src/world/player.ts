import * as THREE from 'three';
import type { PlayerPose } from './api';
import type { AABB, Circle } from './build';
import { EYE, RADIUS, WALKABLE } from './layout';

const WALK = 4.3;
/** Turn rate at full stick tilt, rad/s. */
const PAD_TURN = 2.6;
const RUN = 7.2;
const MAX_STEP = 0.1; // meters per collision substep
const STEP_LEN = 1.9; // meters between footsteps

const MOVE_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight']);

function isTextTarget(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  const tag = t.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable;
}

/** First-person controller: WASD/arrows, pointer-lock mouse look, circle-vs-AABB sliding collision in XZ. */
export class Player {
  x = 0;
  z = 0;
  yaw = 0;
  pitch = 0;
  private vx = 0;
  private vz = 0;
  private keys = new Set<string>();
  private enabled = true;
  /** Controller sticks (see src/input/gamepad.ts); zero when no pad is used. */
  private analog = { moveX: 0, moveY: 0, lookX: 0, lookY: 0, run: false };
  private bob = 0;
  private bobAmp = 0;
  private walked = 0;
  private lockCbs: ((locked: boolean) => void)[] = [];
  private off: (() => void)[] = [];

  constructor(
    private camera: THREE.PerspectiveCamera,
    private dom: HTMLCanvasElement,
    private colliders: AABB[],
    private circles: Circle[],
    private onStep: () => void,
  ) {
    const on = <K extends keyof DocumentEventMap>(target: Document | Window | HTMLElement, type: K | string, fn: (e: never) => void): void => {
      target.addEventListener(type, fn as EventListener);
      this.off.push(() => target.removeEventListener(type, fn as EventListener));
    };
    on(window, 'keydown', (e: KeyboardEvent) => {
      if (!this.enabled || !MOVE_KEYS.has(e.code) || isTextTarget(e.target)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      this.keys.add(e.code);
      if (e.code.startsWith('Arrow')) e.preventDefault();
    });
    on(window, 'keyup', (e: KeyboardEvent) => {
      this.keys.delete(e.code);
    });
    on(window, 'blur', () => this.keys.clear());
    on(document, 'mousemove', (e: MouseEvent) => {
      if (!this.enabled || document.pointerLockElement !== this.dom) return;
      const mx = Math.max(-200, Math.min(200, e.movementX || 0));
      const my = Math.max(-200, Math.min(200, e.movementY || 0));
      this.yaw -= mx * 0.0022;
      this.pitch = Math.max(-1.45, Math.min(1.45, this.pitch - my * 0.0022));
    });
    on(document, 'pointerlockchange', () => {
      const locked = document.pointerLockElement === this.dom;
      if (!locked) this.keys.clear();
      for (const cb of this.lockCbs) cb(locked);
    });
    on(document, 'pointerlockerror', () => {
      for (const cb of this.lockCbs) cb(false);
    });
    on(this.dom, 'click', () => {
      if (this.enabled && document.pointerLockElement !== this.dom) this.requestLock();
    });
  }

  requestLock(): void {
    try {
      const r = this.dom.requestPointerLock() as unknown;
      if (r && typeof (r as Promise<void>).catch === 'function') (r as Promise<void>).catch(() => undefined);
    } catch {
      /* not allowed outside a user gesture */
    }
  }
  isLocked(): boolean {
    return document.pointerLockElement === this.dom;
  }
  onLockChange(cb: (locked: boolean) => void): void {
    this.lockCbs.push(cb);
  }

  setEnabled(v: boolean): void {
    this.enabled = v;
    if (!v) {
      this.keys.clear();
      if (document.pointerLockElement === this.dom) document.exitPointerLock();
    }
  }

  getPose(): PlayerPose {
    return { x: this.x, y: EYE, z: this.z, yaw: this.yaw, pitch: this.pitch };
  }
  setPose(p: Partial<PlayerPose>): void {
    if (p.x !== undefined) this.x = p.x;
    if (p.z !== undefined) this.z = p.z;
    if (p.yaw !== undefined) this.yaw = p.yaw;
    if (p.pitch !== undefined) this.pitch = Math.max(-1.45, Math.min(1.45, p.pitch));
    this.vx = 0;
    this.vz = 0;
    this.bobAmp = 0;
    this.apply();
  }

  setAnalog(input: { moveX: number; moveY: number; lookX: number; lookY: number; run: boolean }): void {
    this.analog = input;
  }

  private key(a: string, b: string): number {
    return this.keys.has(a) || this.keys.has(b) ? 1 : 0;
  }

  update(dt: number): void {
    const pad = this.enabled ? this.analog : null;
    const f = this.key('KeyW', 'ArrowUp') - this.key('KeyS', 'ArrowDown') + (pad?.moveY ?? 0);
    const s = this.key('KeyD', 'ArrowRight') - this.key('KeyA', 'ArrowLeft') + (pad?.moveX ?? 0);
    const run = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || pad?.run === true;
    if (pad && (pad.lookX !== 0 || pad.lookY !== 0)) {
      this.yaw -= pad.lookX * PAD_TURN * dt;
      this.pitch = Math.max(-1.45, Math.min(1.45, this.pitch + pad.lookY * PAD_TURN * 0.7 * dt));
    }
    let tx = 0;
    let tz = 0;
    if (this.enabled && (f !== 0 || s !== 0)) {
      const sin = Math.sin(this.yaw);
      const cos = Math.cos(this.yaw);
      // forward = (-sin, -cos), right = (cos, -sin)
      tx = -sin * f + cos * s;
      tz = -cos * f - sin * s;
      const len = Math.hypot(tx, tz);
      // keys always give full speed; a half-tilted stick walks slower
      const sp = (run ? RUN : WALK) * Math.min(1, Math.hypot(f, s));
      tx = (tx / len) * sp;
      tz = (tz / len) * sp;
    }
    const k = 1 - Math.exp(-(tx !== 0 || tz !== 0 ? 11 : 14) * dt);
    this.vx += (tx - this.vx) * k;
    this.vz += (tz - this.vz) * k;
    if (Math.abs(this.vx) < 1e-3) this.vx = 0;
    if (Math.abs(this.vz) < 1e-3) this.vz = 0;

    const px = this.x;
    const pz = this.z;
    const dist = Math.hypot(this.vx, this.vz) * dt;
    if (dist > 0) {
      const steps = Math.max(1, Math.ceil(dist / MAX_STEP));
      const sx = (this.vx * dt) / steps;
      const sz = (this.vz * dt) / steps;
      for (let i = 0; i < steps; i++) {
        this.x += sx;
        this.z += sz;
        this.resolve();
      }
      if (!this.walkable(this.x, this.z)) {
        this.x = px;
        this.z = pz;
        this.vx = 0;
        this.vz = 0;
      }
    }
    const moved = Math.hypot(this.x - px, this.z - pz);
    const speed = dt > 0 ? moved / dt : 0;
    this.walked += moved;
    if (this.walked >= STEP_LEN) {
      this.walked = 0;
      this.onStep();
    }
    this.bob += moved * 3.3;
    const targetAmp = Math.min(1, speed / WALK);
    this.bobAmp += (targetAmp - this.bobAmp) * (1 - Math.exp(-8 * dt));
    this.apply();
  }

  /** Push the player circle out of every active collider (two passes for corners). */
  private resolve(): void {
    const r = RADIUS;
    for (let pass = 0; pass < 2; pass++) {
      for (const c of this.colliders) {
        if (!c.on) continue;
        const cx = Math.max(c.minX, Math.min(c.maxX, this.x));
        const cz = Math.max(c.minZ, Math.min(c.maxZ, this.z));
        const dx = this.x - cx;
        const dz = this.z - cz;
        const d2 = dx * dx + dz * dz;
        if (d2 >= r * r) continue;
        if (d2 > 1e-10) {
          const d = Math.sqrt(d2);
          this.x = cx + (dx / d) * r;
          this.z = cz + (dz / d) * r;
        } else {
          // centre inside the box: leave through the nearest face
          const l = this.x - c.minX;
          const rr = c.maxX - this.x;
          const n = this.z - c.minZ;
          const f = c.maxZ - this.z;
          const m = Math.min(l, rr, n, f);
          if (m === l) this.x = c.minX - r;
          else if (m === rr) this.x = c.maxX + r;
          else if (m === n) this.z = c.minZ - r;
          else this.z = c.maxZ + r;
        }
      }
      for (const c of this.circles) {
        if (!c.on) continue;
        const dx = this.x - c.x;
        const dz = this.z - c.z;
        const rr = c.r + r;
        const d2 = dx * dx + dz * dz;
        if (d2 >= rr * rr) continue;
        const d = Math.sqrt(d2);
        if (d > 1e-5) {
          this.x = c.x + (dx / d) * rr;
          this.z = c.z + (dz / d) * rr;
        } else {
          this.z = c.z + rr;
        }
      }
    }
  }

  private walkable(x: number, z: number): boolean {
    for (const w of WALKABLE) {
      if (x >= w.minX && x <= w.maxX && z >= w.minZ && z <= w.maxZ) return true;
    }
    return false;
  }

  private apply(): void {
    const bobY = Math.sin(this.bob * 2) * 0.03 * this.bobAmp;
    const bobX = Math.cos(this.bob) * 0.016 * this.bobAmp;
    const cos = Math.cos(this.yaw);
    const sin = Math.sin(this.yaw);
    this.camera.position.set(this.x + cos * bobX, EYE + bobY, this.z - sin * bobX);
    this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
  }

  dispose(): void {
    for (const f of this.off) f();
    this.off.length = 0;
    this.keys.clear();
  }
}
