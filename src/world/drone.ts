import * as THREE from 'three';
import { Batch, glow, ss, type Ctx, type LightDef } from './build';
import { DRONE_CRASH, REACTOR } from './layout';

const TRAIL_N = 40;
/** Progress at which the falling drone hits the floor. */
export const DRONE_IMPACT = 0.8;

/** Hostile quad drone circling the reactor at 3-5 m. Purely visual (never collides with the player). */
export class RogueDrone {
  readonly group = new THREE.Group();
  readonly pos = new THREE.Vector3();
  private eye: THREE.MeshBasicMaterial;
  private halo: THREE.Sprite;
  private rotors: THREE.Mesh[] = [];
  private trail: THREE.Mesh;
  private trailPos: Float32Array;
  private hist: THREE.Vector3[] = [];
  private histT = 0;
  private ang = 0.6;
  private fallStart = new THREE.Vector3();
  private fallSet = false;
  private look = new THREE.Vector3();
  private lastP = 0;
  /** 0..1 agitation envelope set by the sector (flare, jerks, faster orbit). */
  agit = 0;

  constructor(
    private ctx: Ctx,
    private light: LightDef,
  ) {
    const { M } = ctx;
    const g = this.group;
    const db = new Batch();
    db.sphere(M.gun, 0.3, 0, 0, 0, 1, 0.8, 1);
    db.box(M.dark, 1.05, 0.07, 0.14, 0, 0.03, 0, Math.PI / 4);
    db.box(M.dark, 1.05, 0.07, 0.14, 0, 0.03, 0, -Math.PI / 4);
    db.box(M.trim, 0.36, 0.1, 0.5, 0, 0.2, -0.02);
    db.box(M.neonRed, 0.3, 0.02, 0.02, 0, -0.2, 0.12);
    db.box(M.steel, 0.02, 0.22, 0.02, 0.1, 0.34, -0.12);
    db.box(M.steel, 0.02, 0.16, 0.02, -0.1, 0.31, -0.12);
    for (const [x, z] of [
      [0.37, 0.37],
      [-0.37, 0.37],
      [0.37, -0.37],
      [-0.37, -0.37],
    ] as const) {
      db.cyl(M.dark, 0.06, 0.07, 0.12, x, 0.05, z, 8);
    }
    db.build(g);
    const rotorMat = new THREE.MeshBasicMaterial({ color: 0x9aa4b0, transparent: true, opacity: 0.32, depthWrite: false, side: THREE.DoubleSide });
    const rg = new THREE.CircleGeometry(0.21, 6);
    rg.rotateX(-Math.PI / 2);
    for (const [x, z] of [
      [0.37, 0.37],
      [-0.37, 0.37],
      [0.37, -0.37],
      [-0.37, -0.37],
    ] as const) {
      const r = new THREE.Mesh(rg, rotorMat);
      r.position.set(x, 0.12, z);
      g.add(r);
      this.rotors.push(r);
    }
    this.eye = new THREE.MeshBasicMaterial({ color: 0xff2010 });
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 8), this.eye);
    eye.position.set(0, -0.02, 0.24);
    g.add(eye);
    this.halo = glow(g, ctx.T, 0xff2a10, 1.5, 0, -0.02, 0.3, 0.9);
    ctx.root.add(g);

    // light trail ribbon (additive, fades to black)
    const geo = new THREE.BufferGeometry();
    this.trailPos = new Float32Array(TRAIL_N * 2 * 3);
    const col = new Float32Array(TRAIL_N * 2 * 3);
    const idx: number[] = [];
    for (let i = 0; i < TRAIL_N; i++) {
      const k = Math.pow(1 - i / (TRAIL_N - 1), 1.6);
      for (let j = 0; j < 2; j++) {
        col[(i * 2 + j) * 3] = 1.6 * k;
        col[(i * 2 + j) * 3 + 1] = 0.22 * k;
        col[(i * 2 + j) * 3 + 2] = 0.08 * k;
      }
      if (i < TRAIL_N - 1) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    geo.setAttribute('position', new THREE.BufferAttribute(this.trailPos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setIndex(idx);
    const tm = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
    this.trail = new THREE.Mesh(geo, tm);
    this.trail.frustumCulled = false;
    this.trail.renderOrder = 6;
    ctx.root.add(this.trail);
    for (let i = 0; i < TRAIL_N; i++) this.hist.push(new THREE.Vector3());
    this.reset();
  }

  reset(): void {
    this.fallSet = false;
    this.lastP = 0;
    this.ang = 0.6;
    this.orbit(0, 0);
    for (const h of this.hist) h.copy(this.pos);
  }

  private orbit(dt: number, t: number): void {
    this.ang += dt * (0.75 + 0.45 * Math.sin(t * 0.9) + 0.25 * Math.sin(t * 2.3)) * (1 + 1.3 * this.agit);
    const R = 6.3 + 0.9 * Math.sin(t * 0.63 + 1) + 0.3 * Math.sin(t * 2.9);
    const y = Math.max(3, Math.min(5, 4 + 0.78 * Math.sin(t * 0.8) + 0.2 * Math.sin(t * 3.7)));
    this.pos.set(REACTOR.x + Math.cos(this.ang) * R + Math.sin(t * 7.1) * 0.07, y, REACTOR.z + Math.sin(this.ang) * R + Math.cos(t * 6.3) * 0.07);
  }

  /** p = S3_DRONE_DOWN progress (0 alive .. 1 wreck). */
  update(dt: number, t: number, p: number, player: THREE.Vector3): void {
    const g = this.group;
    const dead = p >= DRONE_IMPACT;
    if (p <= 0) {
      this.fallSet = false;
      this.orbit(dt, t);
      g.position.copy(this.pos);
      // face the direction of travel, glance at the player when close
      const a = this.ang + 0.35;
      this.look.set(REACTOR.x + Math.cos(a) * 6.3, this.pos.y - 0.2, REACTOR.z + Math.sin(a) * 6.3);
      const near = 1 - ss(this.pos.distanceTo(player), 5, 10);
      this.look.lerp(player, near * 0.85);
      g.lookAt(this.look);
      g.rotateZ(Math.sin(t * 2.2) * 0.15);
      const ag = this.agit;
      if (ag > 0.001) {
        // jerks: a new random offset/tilt ~11 times per second
        const jt = Math.floor(t * 11);
        const r1 = Math.sin(jt * 12.9898) * 43758.5453;
        const r2 = Math.sin(jt * 78.233) * 12543.123;
        const r3 = Math.sin(jt * 37.719) * 9631.17;
        g.position.x += ((r1 % 1) * 0.4) * ag;
        g.position.y += ((r2 % 1) * 0.3) * ag;
        g.position.z += ((r3 % 1) * 0.4) * ag;
        g.rotateZ((r2 % 1) * 0.7 * ag);
        g.rotateX((r3 % 1) * 0.5 * ag);
      }
      this.eye.color.setRGB(1.5 + 1.2 * ag, 0.12 + 0.06 * Math.sin(t * 9) + 0.5 * ag, 0.06 + 0.35 * ag);
      this.halo.material.opacity = 0.85 + 0.15 * ag;
      this.halo.scale.setScalar(1.5 + 3.2 * ag);
      this.light.intensity = 24 + 5 * Math.sin(t * 9) + 60 * ag;
    } else if (!dead) {
      if (!this.fallSet) {
        this.fallSet = true;
        this.fallStart.copy(this.pos);
      }
      const flick = Math.random() < 0.5 ? 1 : 0.15;
      if (p < 0.22) {
        this.pos.copy(this.fallStart);
        this.pos.x += (Math.random() - 0.5) * 0.25;
        this.pos.y += (Math.random() - 0.5) * 0.25 - p * 1.2;
        this.pos.z += (Math.random() - 0.5) * 0.25;
        g.rotation.z += (Math.random() - 0.5) * 0.5;
      } else {
        const k = (p - 0.22) / (DRONE_IMPACT - 0.22);
        const rad = (1 - k) * 1.7;
        this.pos.set(
          THREE.MathUtils.lerp(this.fallStart.x, DRONE_CRASH.x, k) + Math.cos(k * 15) * rad,
          THREE.MathUtils.lerp(this.fallStart.y - 0.26, 0.26, k * k),
          THREE.MathUtils.lerp(this.fallStart.z, DRONE_CRASH.z, k) + Math.sin(k * 15) * rad,
        );
        g.rotation.set(k * 9, k * 14, k * 6);
      }
      g.position.copy(this.pos);
      this.eye.color.setRGB(1.5 * flick, 0.14 * flick, 0.06 * flick);
      this.halo.scale.setScalar(1.5);
      this.halo.material.opacity = 0.85 * flick;
      this.light.intensity = 22 * flick;
    } else {
      this.pos.set(DRONE_CRASH.x, 0.2, DRONE_CRASH.z);
      if (this.lastP < DRONE_IMPACT - 0.05) for (const h of this.hist) h.copy(this.pos); // jumped here instantly: no streak
      g.position.copy(this.pos);
      g.rotation.set(0.42, 1.1, 2.75);
      this.eye.color.setRGB(0.05, 0.02, 0.02);
      this.halo.scale.setScalar(1.5);
      this.halo.material.opacity = 0;
      this.light.intensity = 0;
    }
    this.lastP = p;
    this.light.pos.copy(this.pos);
    const spin = dead ? 0 : p > 0 ? 18 : 55;
    for (let i = 0; i < 4; i++) this.rotors[i]!.rotation.y += dt * spin * (i % 2 ? 1 : -1);

    // trail
    this.histT += dt;
    if (this.histT > 0.035) {
      this.histT = 0;
      const last = this.hist.pop()!;
      last.copy(this.pos);
      this.hist.unshift(last);
    }
    this.hist[0]!.copy(this.pos);
    const tp = this.trailPos;
    for (let i = 0; i < TRAIL_N; i++) {
      const h = this.hist[i]!;
      const w = 0.07 * (1 - i / TRAIL_N) + 0.01;
      tp[i * 6] = h.x;
      tp[i * 6 + 1] = h.y + w;
      tp[i * 6 + 2] = h.z;
      tp[i * 6 + 3] = h.x;
      tp[i * 6 + 4] = h.y - w;
      tp[i * 6 + 5] = h.z;
    }
    (this.trail.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    this.trail.visible = !dead || this.hist[TRAIL_N - 1]!.distanceToSquared(this.pos) > 0.01;
  }
}
