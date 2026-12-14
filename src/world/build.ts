import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { FxId, Interactable, PulseId, SectorId, WorldSound } from './api';
import type { Mats } from './materials';
import type { Particles } from './particles';
import { labelTex, mk, type G2D, type LabelOpts, type Tex } from './textures';

/* ------------------------------------------------------------------ types */

export interface AABB {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  on: boolean;
}
export interface Circle {
  x: number;
  z: number;
  r: number;
  on: boolean;
}
export interface Proxy {
  item: Interactable;
  box: THREE.Box3;
  on: boolean;
}

/** Effect progress values, 0 (broken) .. 1 (effect fully applied). */
export interface FxState {
  code: number;
  power: number;
  airlock: number;
  frag1: number;
  frag2: number;
  frag3: number;
  vault: number;
  shutters: number;
  drone: number;
  miner: number;
  backup: number;
  stable: number;
  script: number;
  tagged: number;
  disk: number;
}
export const FX_DEF: Record<FxId, { key: keyof FxState; dur: number }> = {
  S1_CODE_ACCEPTED: { key: 'code', dur: 1.5 },
  S1_POWER_ON: { key: 'power', dur: 3.6 },
  S1_AIRLOCK_OPEN: { key: 'airlock', dur: 3.0 },
  S2_FRAGMENT_1: { key: 'frag1', dur: 1.5 },
  S2_FRAGMENT_2: { key: 'frag2', dur: 1.5 },
  S2_FRAGMENT_3: { key: 'frag3', dur: 1.5 },
  S2_VAULT_OPEN: { key: 'vault', dur: 4.0 },
  S2_SCRIPT_ARMED: { key: 'script', dur: 1.2 },
  S2_SHUTTERS_OPEN: { key: 'shutters', dur: 3.8 },
  S3_DRONE_TAGGED: { key: 'tagged', dur: 1.0 },
  S3_DRONE_DOWN: { key: 'drone', dur: 3.4 },
  S3_MINER_DOWN: { key: 'miner', dur: 3.0 },
  S3_DISK_FREED: { key: 'disk', dur: 2.5 },
  S3_BACKUP_RESTORED: { key: 'backup', dur: 3.5 },
  S3_REACTOR_STABLE: { key: 'stable', dur: 4.0 },
};

/** Logical light; a small pool of real PointLights is mapped onto these each frame. */
export interface LightDef {
  pos: THREE.Vector3;
  color: THREE.Color;
  intensity: number;
  distance: number;
}
export function lightDef(x: number, y: number, z: number, color: number, intensity: number, distance = 18): LightDef {
  return { pos: new THREE.Vector3(x, y, z), color: new THREE.Color(color), intensity, distance };
}

export interface Sector {
  id: SectorId;
  group: THREE.Group;
  /** up to 4 primary + 4 secondary lights */
  prim: LightDef[];
  sec: LightDef[];
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiI: number;
  fog: THREE.Color;
  update(dt: number, t: number, st: FxState): void;
  /** Called every frame while an effect animates (prev -> p), for particles / sounds. */
  onFx(id: FxId, prev: number, p: number, dt: number, st: FxState): void;
  /** Start/restart a short pulse of this sector (no persistent state; timers run in update()). */
  pulse?(id: PulseId): void;
  /** Live position of the rogue drone (sector 3 only), for camera helpers. */
  dronePos?: THREE.Vector3;
  reset(): void;
}

export interface Ctx {
  root: THREE.Group;
  b: Batch;
  M: Mats;
  T: Tex;
  low: boolean;
  colliders: AABB[];
  circles: Circle[];
  proxies: Proxy[];
  sparks: Particles;
  smoke: Particles;
  sound: (n: WorldSound) => void;
  screens: Screen[];
  player: () => THREE.Vector3;
}

/* ---------------------------------------------------------------- helpers */

export const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
/** smoothstep of v between a and b */
export function ss(v: number, a: number, b: number): number {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
}
export const crossed = (prev: number, p: number, at: number): boolean => prev < at && p >= at;

const _e = new THREE.Euler();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3(1, 1, 1);
const _m = new THREE.Matrix4();
const UP = new THREE.Vector3(0, 1, 0);

function compose(x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.Matrix4 {
  _e.set(rx, ry, rz, 'YXZ');
  _q.setFromEuler(_e);
  _p.set(x, y, z);
  return _m.compose(_p, _q, _s);
}

/** Collects static geometry per material and merges it into one mesh each. */
export class Batch {
  private map = new Map<THREE.Material, THREE.BufferGeometry[]>();
  readonly matrix = new THREE.Matrix4();

  /** Set the prop transform for subsequent adds (local -> world). */
  at(x: number, y: number, z: number, ry = 0): this {
    this.matrix.makeRotationY(ry).setPosition(x, y, z);
    return this;
  }
  at0(): this {
    this.matrix.identity();
    return this;
  }
  /** Local point -> world point under the current prop transform. */
  world(x: number, y: number, z: number, out = new THREE.Vector3()): THREE.Vector3 {
    return out.set(x, y, z).applyMatrix4(this.matrix);
  }

  add(mat: THREE.Material, geo: THREE.BufferGeometry, local?: THREE.Matrix4): void {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (g !== geo) geo.dispose();
    for (const name of Object.keys(g.attributes)) {
      if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
    }
    if (local) g.applyMatrix4(local);
    g.applyMatrix4(this.matrix);
    let list = this.map.get(mat);
    if (!list) {
      list = [];
      this.map.set(mat, list);
    }
    list.push(g);
  }

  /** Box centred at (x,y,z). Materials with userData.tile get UVs in meters / tile. */
  box(mat: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number, ry = 0, rx = 0, rz = 0): void {
    const g = new THREE.BoxGeometry(w, h, d);
    const tile = mat.userData.tile as number | undefined;
    if (tile) {
      const uv = g.attributes.uv as THREE.BufferAttribute;
      for (let i = 0; i < 24; i++) {
        const f = i >> 2;
        const su = f < 2 ? d : w;
        const sv = f === 2 || f === 3 ? d : h;
        uv.setXY(i, (uv.getX(i) * su) / tile, (uv.getY(i) * sv) / tile);
      }
    }
    this.add(mat, g, compose(x, y, z, rx, ry, rz));
  }

  /** Cylinder (axis Y) centred at (x,y,z). */
  cyl(mat: THREE.Material, rTop: number, rBot: number, h: number, x: number, y: number, z: number, seg = 10, rx = 0, rz = 0, ry = 0): void {
    this.add(mat, new THREE.CylinderGeometry(rTop, rBot, h, seg), compose(x, y, z, rx, ry, rz));
  }

  sphere(mat: THREE.Material, r: number, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1): void {
    const g = new THREE.IcosahedronGeometry(r, 1);
    g.scale(sx, sy, sz);
    this.add(mat, g, compose(x, y, z));
  }

  /** Cylinder between two points. */
  seg(mat: THREE.Material, ax: number, ay: number, az: number, bx: number, by: number, bz: number, r: number, seg = 7): void {
    const a = new THREE.Vector3(ax, ay, az);
    const d = new THREE.Vector3(bx - ax, by - ay, bz - az);
    const len = d.length();
    if (len < 1e-4) return;
    const g = new THREE.CylinderGeometry(r, r, len, seg);
    const q = new THREE.Quaternion().setFromUnitVectors(UP, d.clone().normalize());
    const m = new THREE.Matrix4().compose(a.addScaledVector(d, 0.5), q, _s);
    this.add(mat, g, m);
  }

  /** Polyline of cylinders with sphere joints (cables, pipes). */
  tube(mat: THREE.Material, pts: number[][], r: number, seg = 7): void {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i]!;
      const c = pts[i + 1]!;
      this.seg(mat, a[0]!, a[1]!, a[2]!, c[0]!, c[1]!, c[2]!, r, seg);
      if (i > 0) this.sphere(mat, r * 1.05, a[0]!, a[1]!, a[2]!);
    }
  }

  build(parent: THREE.Object3D): void {
    for (const [mat, list] of this.map) {
      const merged = mergeGeometries(list, false);
      for (const g of list) g.dispose();
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, mat);
      mesh.matrixAutoUpdate = false;
      parent.add(mesh);
    }
    this.map.clear();
  }
}

/** Axis-aligned collider helpers. */
export function solid(ctx: Ctx, minX: number, maxX: number, minZ: number, maxZ: number, on = true): AABB {
  const c: AABB = { minX: Math.min(minX, maxX), maxX: Math.max(minX, maxX), minZ: Math.min(minZ, maxZ), maxZ: Math.max(minZ, maxZ), on };
  ctx.colliders.push(c);
  return c;
}
/** Collider for a w (local x) by d (local z) footprint centred at (x, z) rotated by a multiple of 90 degrees. */
export function solidAt(ctx: Ctx, x: number, z: number, w: number, d: number, ry = 0): AABB {
  const swap = Math.abs(Math.sin(ry)) > 0.5;
  const hw = (swap ? d : w) / 2;
  const hd = (swap ? w : d) / 2;
  return solid(ctx, x - hw, x + hw, z - hd, z + hd);
}

export function proxy(ctx: Ctx, item: Interactable, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, on = true): Proxy {
  const p: Proxy = {
    item,
    box: new THREE.Box3(
      new THREE.Vector3(Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1)),
      new THREE.Vector3(Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1)),
    ),
    on,
  };
  ctx.proxies.push(p);
  return p;
}

/** Stencil / sign plane. ry = 0 faces +Z. h = text height in meters. */
export function label(parent: THREE.Object3D, text: string, x: number, y: number, z: number, ry: number, h: number, o: LabelOpts & { opacity?: number; rx?: number } = {}): THREE.Mesh {
  const { tex, aspect } = labelTex(text, o);
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: o.opacity ?? 0.9, depthWrite: false });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(h * aspect, h), mat);
  mesh.position.set(x, y, z);
  mesh.rotation.set(o.rx ?? 0, ry, 0, 'YXZ');
  mesh.renderOrder = 2;
  parent.add(mesh);
  return mesh;
}

/** Additive soft glow sprite. */
export function glow(parent: THREE.Object3D, T: Tex, color: number, size: number, x: number, y: number, z: number, opacity = 1): THREE.Sprite {
  const m = new THREE.SpriteMaterial({ map: T.glow, color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity });
  const s = new THREE.Sprite(m);
  s.scale.setScalar(size);
  s.position.set(x, y, z);
  s.renderOrder = 5;
  parent.add(s);
  return s;
}

/** Fake light shaft: open cone, bright at the top fading to nothing (additive). Hangs down from (x,y,z). */
export function shaft(parent: THREE.Object3D, color: number, rTop: number, rBot: number, h: number, x: number, y: number, z: number, opacity = 0.1): THREE.Mesh {
  const g = new THREE.CylinderGeometry(rTop, rBot, h, 14, 1, true);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const k = clamp01(pos.getY(i) / h + 0.5);
    col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = k * k;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const m = new THREE.MeshBasicMaterial({ color, vertexColors: true, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
  const mesh = new THREE.Mesh(g, m);
  mesh.position.set(x, y - h / 2, z);
  mesh.renderOrder = 4;
  parent.add(mesh);
  return mesh;
}

/* ------------------------------------------------------------------- LEDs */

/** Instanced status LEDs. Each LED belongs to a group whose "health" (0 bad .. 1 good) drives its colour. */
export class LedField {
  readonly mesh: THREE.InstancedMesh;
  private n = 0;
  private phase: Float32Array;
  private speed: Float32Array;
  private group: Uint8Array;
  readonly health: number[] = [1, 1, 1, 1, 1, 1];
  private acc = 0;
  private c = new THREE.Color();

  constructor(parent: THREE.Object3D, max: number) {
    const geo = new THREE.BoxGeometry(0.045, 0.028, 0.02);
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.phase = new Float32Array(max);
    this.speed = new Float32Array(max);
    this.group = new Uint8Array(max);
    this.mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    parent.add(this.mesh);
  }

  add(m: THREE.Matrix4, group: number, seed: number): void {
    if (this.n >= this.phase.length) return;
    const i = this.n++;
    this.mesh.setMatrixAt(i, m);
    this.mesh.setColorAt(i, this.c.setRGB(0, 1, 0));
    this.phase[i] = (Math.sin(seed * 12.9898) * 43758.5453) % 1;
    this.speed[i] = 0.6 + Math.abs((Math.sin(seed * 78.233) * 12543.123) % 1) * 3.5;
    this.group[i] = group;
    this.mesh.count = this.n;
  }

  update(dt: number, t: number): void {
    this.acc += dt;
    if (this.acc < 0.07) return;
    this.acc = 0;
    const c = this.c;
    for (let i = 0; i < this.n; i++) {
      const h = this.health[this.group[i]!] ?? 1;
      const ph = Math.abs(this.phase[i]!);
      const sp = this.speed[i]!;
      const blink = Math.sin(t * sp * 2 + ph * 40) > -0.2 ? 1 : 0.12;
      const good = ph < h; // per-LED threshold => LEDs flip one by one as health rises
      if (good) {
        if (ph * 7 % 1 < 0.12) c.setRGB(1.6 * blink, 1.0 * blink, 0.1);
        else c.setRGB(0.15 * blink, 1.7 * blink, 0.35 * blink);
      } else {
        const glitch = Math.random() < 0.35 ? 0.1 : 1;
        if (ph * 5 % 1 < 0.3) c.setRGB(1.9 * glitch, 0.55 * glitch, 0.05);
        else c.setRGB(2.0 * glitch * blink, 0.08, 0.05);
      }
      this.mesh.setColorAt(i, c);
    }
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}

/* ---------------------------------------------------------------- screens */

/** Animated canvas screen with its own unlit material. */
export class Screen {
  readonly canvas: HTMLCanvasElement;
  readonly g: G2D;
  readonly tex: THREE.CanvasTexture;
  readonly mat: THREE.MeshBasicMaterial;
  private next = 0;
  frame = 0;
  constructor(
    readonly w: number,
    readonly h: number,
    private hz: number,
    private draw: (g: G2D, w: number, h: number, t: number, frame: number) => void,
  ) {
    const [c, g] = mk(w, h);
    this.canvas = c;
    this.g = g;
    this.tex = new THREE.CanvasTexture(c);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.mat = new THREE.MeshBasicMaterial({ map: this.tex });
    this.mat.color.setScalar(1.1);
    this.redraw(0);
  }
  redraw(t: number): void {
    this.draw(this.g, this.w, this.h, t, this.frame++);
    this.tex.needsUpdate = true;
  }
  tick(t: number): void {
    if (t < this.next) return;
    this.next = t + 1 / this.hz;
    this.redraw(t);
  }
}

export function scanlines(g: G2D, w: number, h: number, a = 0.18): void {
  g.fillStyle = `rgba(0,0,0,${a})`;
  for (let y = 0; y < h; y += 3) g.fillRect(0, y, w, 1);
}
