import * as THREE from 'three';
import type { PlayerPose } from './api';
import { ScanRig } from './alex-scan';
import { brandTex } from './brand';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { AABB, Circle } from './build';
import { WALKABLE } from './layout';
import { mk, rng, type Tex } from './textures';

/** Where Alex may stand relative to the player: [forward, right] in meters, best first. */
const SPOTS: [number, number][] = [
  [2.5, 1.15],
  [2.5, -1.15],
  [1.8, 1.0],
  [1.8, -1.0],
  [1.2, 0.9],
  [1.2, -0.9],
  [0.3, 1.15],
  [0.3, -1.15],
  [-1.1, 0.8],
  [-1.1, -0.8],
];
const BODY_R = 0.3;
const WALK = 3.4;
const RUN = 7.5;


function angDiff(a: number, b: number): number {
  let d = (a - b) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}
const clamp = (x: number, a: number, b: number): number => Math.max(a, Math.min(b, x));
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const ss = (a: number, b: number, x: number): number => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const bell = (v: number, c: number, s: number): number => Math.exp(-(((v - c) / s) ** 2));

// ---------------------------------------------------------------- geometry helpers

/** Smooth normals across duplicated vertices (UV seams, poles). */
function weld(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  geo.computeVertexNormals();
  const p = geo.attributes.position;
  const n = geo.attributes.normal;
  const acc = new Map<string, [number, number, number]>();
  const key = (i: number): string => `${Math.round(p.getX(i) * 2e4)},${Math.round(p.getY(i) * 2e4)},${Math.round(p.getZ(i) * 2e4)}`;
  for (let i = 0; i < p.count; i++) {
    const k = key(i);
    const a = acc.get(k) ?? [0, 0, 0];
    a[0] += n.getX(i);
    a[1] += n.getY(i);
    a[2] += n.getZ(i);
    acc.set(k, a);
  }
  for (let i = 0; i < p.count; i++) {
    const a = acc.get(key(i))!;
    const l = Math.hypot(a[0], a[1], a[2]) || 1;
    n.setXYZ(i, a[0] / l, a[1] / l, a[2] / l);
  }
  return geo;
}

interface Ring {
  y: number;
  rx: number;
  rz?: number;
  x?: number;
  z?: number;
}

/** Tube through elliptical cross-sections, rings sorted by ascending y. u runs so textures read unmirrored from outside; front (+Z) is u = 0.75. */
function loft(rings: Ring[], seg = 20, capTop = false, capBottom = false, capDepth = 0.25): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const n = rings.length;
  const y0 = rings[0].y;
  const y1 = rings[n - 1].y;
  for (const r of rings) {
    for (let j = 0; j <= seg; j++) {
      const a = (j / seg) * Math.PI * 2;
      pos.push((r.x ?? 0) + r.rx * Math.cos(a), r.y, (r.z ?? 0) + (r.rz ?? r.rx) * Math.sin(a));
      uv.push(1 - j / seg, (r.y - y0) / (y1 - y0));
    }
  }
  const w = seg + 1;
  for (let i = 0; i < n - 1; i++) {
    for (let j = 0; j < seg; j++) {
      const a = i * w + j;
      const b = a + 1;
      const d = a + w;
      const c = d + 1;
      idx.push(a, d, b, b, d, c);
    }
  }
  const cap = (ri: number, top: boolean): void => {
    const r = rings[ri];
    const ci = pos.length / 3;
    pos.push(r.x ?? 0, r.y + (top ? 1 : -1) * r.rx * capDepth, r.z ?? 0);
    uv.push(0.5, top ? 1 : 0);
    for (let j = 0; j < seg; j++) {
      const a = ri * w + j;
      if (top) idx.push(ci, a + 1, a);
      else idx.push(ci, a, a + 1);
    }
  };
  if (capTop) cap(n - 1, true);
  if (capBottom) cap(0, false);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  return weld(geo);
}

/** Ellipsoid, optionally reshaped per vertex (callback gets the unit direction and may edit it before scaling). */
function blob(sx: number, sy: number, sz: number, ws = 14, hs = 10, fn?: (v: THREE.Vector3) => void): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, ws, hs);
  const p = geo.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    if (fn) fn(v);
    p.setXYZ(i, v.x * sx, v.y * sy, v.z * sz);
  }
  return weld(geo);
}

/** Capsule from a to b. */
function limb(ax: number, ay: number, az: number, bx: number, by: number, bz: number, r: number, seg = 8): THREE.BufferGeometry {
  const a = new THREE.Vector3(ax, ay, az);
  const b = new THREE.Vector3(bx, by, bz);
  const d = b.clone().sub(a);
  const geo = new THREE.CapsuleGeometry(r, d.length(), 3, seg);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize());
  geo.applyMatrix4(new THREE.Matrix4().compose(a.add(b).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1)));
  return geo;
}

/** Collects geometry per material and emits one mesh each. */
class Part {
  private m = new Map<THREE.Material, THREE.BufferGeometry[]>();
  add(mat: THREE.Material, geo: THREE.BufferGeometry, x = 0, y = 0, z = 0): void {
    if (x || y || z) geo.translate(x, y, z);
    const l = this.m.get(mat);
    if (l) l.push(geo);
    else this.m.set(mat, [geo]);
  }
  build(g: THREE.Object3D): void {
    for (const [mat, geos] of this.m) {
      const merged = geos.length === 1 ? geos[0] : mergeGeometries(geos);
      if (merged) g.add(new THREE.Mesh(merged, mat));
      else for (const geo of geos) g.add(new THREE.Mesh(geo, mat));
    }
  }
}

// ---------------------------------------------------------------- head shape

const RX = 0.074;
const RY = 0.112;
const RZ = 0.094;
/** Face-texture scale: radians of head longitude / latitude per "face meter". */
const KX = 11.76;
const KY = 8.93;
const FACE = 1024;
const FPX = (KX / (Math.PI * 2)) * FACE;
const FPY = (KY / Math.PI) * FACE;
const EYE_X = 0.036;

/** Skull surface for a unit direction (y up, z towards the face), pushed out by `lift` meters. */
function headPoint(x: number, y: number, z: number, lift: number, out: THREE.Vector3): THREE.Vector3 {
  const t = Math.max(0, -y);
  const front = ss(0.25, 0.75, z);
  const ax = Math.abs(x);
  let px = x * RX * (1 - 0.3 * Math.pow(t, 1.4));
  const py = y * RY * (y < 0 ? 0.97 : 1);
  let pz = z * RZ;
  if (z > 0) pz += 0.013 * t * z;
  else pz *= 1 - 0.26 * t;
  pz += 0.004 * bell(y, 0.17, 0.09) * bell(x, 0, 0.6) * front; // brow ridge
  pz -= 0.0065 * bell(ax, 0.4, 0.15) * bell(y, 0.02, 0.09) * front; // eye sockets
  const cheek = 0.0035 * bell(ax, 0.6, 0.2) * bell(y, -0.14, 0.15) * front;
  px += Math.sign(x) * cheek;
  pz += cheek;
  pz += 0.0075 * bell(x, 0, 0.13) * bell(y, -0.14, 0.2) * front; // nose root
  pz += 0.003 * bell(x, 0, 0.3) * bell(y, -0.5, 0.12) * front; // mouth
  if (lift) {
    const nx = x / RX;
    const ny = y / RY;
    const nz = z / RZ;
    const l = lift / Math.hypot(nx, ny, nz);
    px += nx * l;
    pz += nz * l;
    return out.set(px, py + ny * l, pz);
  }
  return out.set(px, py, pz);
}

/** Unit direction for a point given in face meters (origin between the eyes). */
function faceDir(xm: number, ym: number, out: THREE.Vector3): THREE.Vector3 {
  const phi = xm * KX;
  const y = Math.sin(ym * KY);
  const s = Math.sqrt(1 - y * y);
  return out.set(Math.sin(phi) * s, y, Math.cos(phi) * s);
}

/** Lower edge of the hair and the height of the fade above it, by distance from the face centre line. */
function hairline(ax: number): [number, number] {
  if (ax < 0.07) return [0.064 - 0.01 * (ax / 0.07) ** 2, 0.006];
  if (ax < 0.1) {
    const k = (ax - 0.07) / 0.03;
    return [lerp(0.054, -0.012, ss(0, 1, k)), lerp(0.006, 0.03, k)];
  }
  if (ax < 0.135) return [lerp(-0.012, 0.018, ss(0.104, 0.12, ax)), lerp(0.03, 0.024, ss(0.1, 0.12, ax))];
  const k = ss(0.135, 0.215, ax);
  return [lerp(0.018, -0.046, k), lerp(0.024, 0.042, k)];
}

function headGeo(lift: (xm: number, ym: number, d: THREE.Vector3) => number): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, 56, 40);
  geo.rotateY(-Math.PI / 2); // UV seam to the back, face centre at u = 0.5
  const p = geo.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    const xm = Math.atan2(v.x, v.z) / KX;
    const ym = Math.asin(clamp(v.y, -1, 1)) / KY;
    headPoint(v.x, v.y, v.z, lift(xm, ym, v), v);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  return weld(geo);
}

// ---------------------------------------------------------------- textures

const SKIN = [203, 148, 116] as const;
const HAIR = [44, 33, 26] as const;
const HOODIE = [82, 79, 77] as const;
const DENIM = [70, 99, 142] as const;

function finish(c: HTMLCanvasElement, repeat = false): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  if (repeat) tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/** Adds per-pixel grain; `fn` may return an extra brightness offset for a pixel. */
function grain(g: CanvasRenderingContext2D, w: number, h: number, amp: number, seed: number, fn?: (x: number, y: number) => number): void {
  const img = g.getImageData(0, 0, w, h);
  const d = img.data;
  const r = rng(seed);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const o = (r() - 0.5) * amp + (fn ? fn(x, y) : 0);
      d[i] = clamp(d[i] + o, 0, 255);
      d[i + 1] = clamp(d[i + 1] + o, 0, 255);
      d[i + 2] = clamp(d[i + 2] + o, 0, 255);
    }
  }
  g.putImageData(img, 0, 0);
}

function faceTex(): THREE.CanvasTexture {
  const [c, g] = mk(FACE, FACE);
  const r = rng(907);
  g.fillStyle = `rgb(${SKIN.join(',')})`;
  g.fillRect(0, 0, FACE, FACE);
  grain(g, FACE, FACE, 9, 11);
  g.setTransform(FPX, 0, 0, -FPY, FACE / 2, FACE / 2); // draw in face meters, y up

  const glow = (x: number, y: number, rad: number, col: string, a: number): void => {
    const gr = g.createRadialGradient(x, y, 0, x, y, rad);
    gr.addColorStop(0, `rgba(${col},${a})`);
    gr.addColorStop(1, `rgba(${col},0)`);
    g.fillStyle = gr;
    g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  };
  // jaw and neck fall into shade, forehead and nose bridge catch light
  const jaw = g.createLinearGradient(0, -0.07, 0, -0.125);
  jaw.addColorStop(0, 'rgba(72,50,42,0)');
  jaw.addColorStop(1, 'rgba(72,50,42,0.42)');
  g.fillStyle = jaw;
  g.fillRect(-0.3, -0.2, 0.6, 0.13);
  glow(0, 0.04, 0.045, '238,190,160', 0.22);
  for (const s of [-1, 1]) {
    glow(s * 0.046, -0.03, 0.03, '196,104,84', 0.2); // cheeks
    glow(s * EYE_X, 0.003, 0.024, '110,64,48', 0.3); // sockets
    glow(s * 0.016, -0.03, 0.01, '120,70,52', 0.12); // beside the nose
    glow(s * 0.118, -0.004, 0.03, '120,72,54', 0.25); // around the ears
  }
  glow(0, -0.0405, 0.012, '92,54,42', 0.42); // under the nose
  glow(0, -0.071, 0.014, '110,66,50', 0.22); // under the lower lip

  // stubble: soft shadow, then individual hairs
  const beardTop = (ax: number): number => {
    if (ax < 0.03) return -0.0385;
    if (ax < 0.075) return lerp(-0.046, -0.03, (ax - 0.03) / 0.045);
    return lerp(-0.03, -0.006, clamp((ax - 0.075) / 0.036, 0, 1));
  };
  const beard = (x: number, y: number): number => {
    const ax = Math.abs(x);
    if (ax > 0.118) return 0;
    if (ax < 0.027 && y > -0.066 && y < -0.047) return 0; // lips
    if (ax < 0.006 && y > -0.047) return y < -0.04 ? 0.3 : 0; // philtrum
    const edge = ss(beardTop(ax), beardTop(ax) - 0.016, y);
    return edge * (1 - 0.55 * ss(-0.1, -0.13, y)) * (1 - 0.4 * ss(0.085, 0.118, ax));
  };
  for (let i = 0; i < 2600; i++) {
    const x = (r() - 0.5) * 0.24;
    const y = -0.135 + r() * 0.15;
    const b = beard(x, y);
    if (b > 0.05) glow(x, y, 0.0055, '58,46,40', 0.028 * b);
  }
  for (let i = 0; i < 52000; i++) {
    const x = (r() - 0.5) * 0.24;
    const y = -0.135 + r() * 0.15;
    const b = beard(x, y);
    if (r() > b * 0.5) continue;
    g.fillStyle = `rgba(${36 + r() * 18},${29 + r() * 12},${24 + r() * 10},${0.25 + r() * 0.35})`;
    g.fillRect(x, y, 0.00055 + r() * 0.0004, 0.0005 + r() * 0.0006);
  }

  // mouth: closed, with a slight smile
  g.beginPath();
  g.moveTo(-0.0255, -0.0548);
  g.bezierCurveTo(-0.014, -0.0515, -0.007, -0.0492, -0.0035, -0.0496);
  g.quadraticCurveTo(0, -0.0512, 0.0035, -0.0496);
  g.bezierCurveTo(0.007, -0.0492, 0.014, -0.0515, 0.0255, -0.0548);
  g.bezierCurveTo(0.012, -0.0572, -0.012, -0.0572, -0.0255, -0.0548);
  g.fillStyle = 'rgba(150,84,72,0.8)';
  g.fill();
  g.beginPath();
  g.moveTo(-0.0255, -0.0548);
  g.bezierCurveTo(-0.012, -0.0572, 0.012, -0.0572, 0.0255, -0.0548);
  g.bezierCurveTo(0.014, -0.0668, -0.014, -0.0668, -0.0255, -0.0548);
  g.fillStyle = 'rgba(172,100,86,0.7)';
  g.fill();
  glow(0, -0.0615, 0.008, '226,160,140', 0.3);
  g.beginPath();
  g.moveTo(-0.0275, -0.0538);
  g.bezierCurveTo(-0.013, -0.0576, 0.013, -0.0576, 0.0275, -0.0538);
  g.strokeStyle = 'rgba(66,32,28,0.9)';
  g.lineWidth = 0.0011;
  g.lineCap = 'round';
  g.stroke();

  for (const s of [-1, 1]) {
    const cx = s * EYE_X;
    const inner = cx - s * 0.0148;
    const outer = cx + s * 0.0148;
    const lidTop = (): void => {
      g.moveTo(inner, -0.0012);
      g.bezierCurveTo(inner + s * 0.006, 0.0072, outer - s * 0.009, 0.0078, outer, 0.0006);
    };
    g.save();
    g.beginPath();
    lidTop();
    g.bezierCurveTo(outer - s * 0.008, -0.0058, inner + s * 0.007, -0.0056, inner, -0.0012);
    g.fillStyle = '#e7e0d6';
    g.fill();
    g.clip();
    const iris = g.createRadialGradient(cx, 0.001, 0.001, cx, 0.001, 0.0058);
    iris.addColorStop(0, '#6f5a42');
    iris.addColorStop(0.75, '#4d3c2b');
    iris.addColorStop(1, '#231a12');
    g.fillStyle = iris;
    g.beginPath();
    g.arc(cx, 0.001, 0.0058, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#0b0807';
    g.beginPath();
    g.arc(cx, 0.001, 0.0024, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.9)';
    g.beginPath();
    g.arc(cx + 0.002, 0.003, 0.001, 0, Math.PI * 2);
    g.fill();
    const lidShade = g.createLinearGradient(0, 0.008, 0, 0.001);
    lidShade.addColorStop(0, 'rgba(40,24,18,0.55)');
    lidShade.addColorStop(1, 'rgba(40,24,18,0)');
    g.fillStyle = lidShade;
    g.fillRect(cx - 0.02, -0.01, 0.04, 0.02);
    g.restore();
    g.beginPath();
    lidTop();
    g.strokeStyle = 'rgba(30,19,14,0.95)';
    g.lineWidth = 0.0015;
    g.stroke();
    g.beginPath();
    g.moveTo(outer, 0.0006);
    g.bezierCurveTo(outer - s * 0.008, -0.0058, inner + s * 0.007, -0.0056, inner, -0.0012);
    g.strokeStyle = 'rgba(90,52,40,0.55)';
    g.lineWidth = 0.0007;
    g.stroke();
    g.beginPath(); // lid crease
    g.moveTo(inner + s * 0.002, 0.004);
    g.bezierCurveTo(inner + s * 0.008, 0.0112, outer - s * 0.008, 0.0112, outer + s * 0.001, 0.0048);
    g.strokeStyle = 'rgba(96,56,42,0.5)';
    g.lineWidth = 0.0008;
    g.stroke();
    // brow: many short hairs along an arch that thins towards the temple
    for (let i = 0; i < 260; i++) {
      const k = r();
      const x = s * (0.013 + k * 0.045);
      const y = 0.0165 + 0.0058 * Math.sin(k * 2.3) - 0.0035 * k * k * k + (r() - 0.5) * lerp(0.005, 0.0018, k);
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + s * (0.0035 + r() * 0.002), y + lerp(0.0022, -0.0012, k) + (r() - 0.5) * 0.001);
      g.strokeStyle = `rgba(${36 + r() * 14},${26 + r() * 10},${20 + r() * 8},${0.45 + r() * 0.4})`;
      g.lineWidth = 0.0006;
      g.stroke();
    }
  }

  // hair: crisp at the forehead, fading into the skin on the sides and the nape
  g.setTransform(1, 0, 0, 1, 0, 0);
  const img = g.getImageData(0, 0, FACE, FACE);
  const d = img.data;
  for (let py = 0; py < FACE; py++) {
    const ym = (FACE / 2 - py) / FPY;
    for (let px = 0; px < FACE; px++) {
      const [h, f] = hairline(Math.abs((px - FACE / 2) / FPX));
      if (ym < h) continue;
      const a = ss(h, h + f, ym) * (0.92 + r() * 0.08);
      const n = (r() - 0.5) * 14;
      const i = (py * FACE + px) * 4;
      d[i] = lerp(d[i], HAIR[0] + n, a);
      d[i + 1] = lerp(d[i + 1], HAIR[1] + n, a);
      d[i + 2] = lerp(d[i + 2], HAIR[2] + n, a);
    }
  }
  g.putImageData(img, 0, 0);
  return finish(c);
}

/** Hair volume: strands on top, alpha fading out along the same hairline that is painted on the skin. */
function hairTex(): THREE.CanvasTexture {
  const S = 512;
  const [c, g] = mk(S, S);
  const r = rng(77);
  const img = g.createImageData(S, S);
  const d = img.data;
  const streak = new Float32Array(S);
  for (let x = 0; x < S; x++) streak[x] = (r() - 0.5) * 22;
  for (let py = 0; py < S; py++) {
    const ym = (S / 2 - py) / (FPY / 2);
    for (let px = 0; px < S; px++) {
      const ax = Math.abs((px - S / 2) / (FPX / 2));
      const [h, f] = hairline(ax);
      const a = ax < 0.07 ? ss(h, h + 0.01, ym) : ss(h + f * 0.55, h + f * 1.5, ym);
      const n = streak[(px + ((py * 3) >> 3)) % S] + (r() - 0.5) * 12;
      const i = (py * S + px) * 4;
      d[i] = HAIR[0] + n;
      d[i + 1] = HAIR[1] + n * 0.9;
      d[i + 2] = HAIR[2] + n * 0.8;
      d[i + 3] = a * 255;
    }
  }
  g.putImageData(img, 0, 0);
  return finish(c);
}

/** Small tiling cloth swatch. */
function clothTex(rgb: readonly number[], amp: number, seed: number): THREE.CanvasTexture {
  const [c, g] = mk(256, 256);
  g.fillStyle = `rgb(${rgb.join(',')})`;
  g.fillRect(0, 0, 256, 256);
  grain(g, 256, 256, amp, seed);
  const tex = finish(c, true);
  tex.repeat.set(3, 3);
  return tex;
}

const TORSO_Y0 = 0.885;
const TORSO_Y1 = 1.555;

/** Hoodie body: heather knit, ribbed hem, kangaroo pocket, printed brand mark on chest and back. */
function torsoTex(): THREE.CanvasTexture {
  const S = 1024;
  const [c, g] = mk(S, S);
  const py = (worldY: number): number => S * (1 - (worldY - TORSO_Y0) / (TORSO_Y1 - TORSO_Y0));
  const mx = 1045; // px per meter around the chest
  g.fillStyle = `rgb(${HOODIE.join(',')})`;
  g.fillRect(0, 0, S, S);
  const hem = py(0.945);
  grain(g, S, S, 15, 23, (x, y) => (y > hem && x % 7 < 2 ? -13 : 0) + (y > hem ? -5 : 0));
  // shade under the arms and at the side seams
  for (const x of [0, 512, 1024]) {
    const gr = g.createLinearGradient(x - 90, 0, x + 90, 0);
    gr.addColorStop(0, 'rgba(0,0,0,0)');
    gr.addColorStop(0.5, 'rgba(0,0,0,0.3)');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.fillRect(x - 90, 0, 180, S);
  }
  g.fillStyle = 'rgba(0,0,0,0.35)';
  g.fillRect(0, hem - 2, S, 3);
  // pocket
  const fx = 768;
  const top = py(1.125);
  const mid = py(1.04);
  const bot = py(0.965);
  g.beginPath();
  g.moveTo(fx - 100, top);
  g.lineTo(fx + 100, top);
  g.lineTo(fx + 158, mid);
  g.lineTo(fx + 158, bot);
  g.lineTo(fx - 158, bot);
  g.lineTo(fx - 158, mid);
  g.closePath();
  g.fillStyle = 'rgba(255,255,255,0.035)';
  g.fill();
  g.strokeStyle = 'rgba(0,0,0,0.5)';
  g.lineWidth = 3;
  g.stroke();
  g.lineWidth = 9;
  g.strokeStyle = 'rgba(0,0,0,0.42)';
  for (const s of [-1, 1]) {
    g.beginPath();
    g.moveTo(fx + s * 104, top + 4);
    g.lineTo(fx + s * 156, mid);
    g.stroke();
  }
  // folds
  g.strokeStyle = 'rgba(0,0,0,0.16)';
  g.lineWidth = 14;
  for (const [x0, y0, x1, y1] of [
    [fx - 170, py(1.2), fx - 60, py(1.16)],
    [fx + 175, py(1.22), fx + 70, py(1.17)],
    [256 - 120, py(1.02), 256 + 110, py(1.0)],
  ]) {
    g.beginPath();
    g.moveTo(x0, y0);
    g.quadraticCurveTo((x0 + x1) / 2, y0 + 14, x1, y1);
    g.stroke();
  }
  // brand mark: small on the chest, large on the back
  const mark = brandTex('mark').tex.image as CanvasImageSource;
  const stamp = (cx: number, worldY: number, size: number, alpha: number): void => {
    const w = size * mx;
    const h = (size / (TORSO_Y1 - TORSO_Y0)) * S;
    g.globalAlpha = alpha;
    g.drawImage(mark, cx - w / 2, py(worldY) - h / 2, w, h);
    g.globalAlpha = 1;
  };
  stamp(fx + 0.092 * mx, 1.335, 0.08, 0.95);
  stamp(256, 1.22, 0.23, 0.95);
  return finish(c);
}

/** Denim for one leg section: twill grain, washed-out front, darker side seams. */
function denimTex(): THREE.CanvasTexture {
  const [c, g] = mk(256, 256);
  g.fillStyle = `rgb(${DENIM.join(',')})`;
  g.fillRect(0, 0, 256, 256);
  grain(g, 256, 256, 16, 31, (x, y) => {
    const front = 34 * bell(x, 192, 46) + 12 * bell(x, 64, 50);
    const seam = -26 * (bell(x, 0, 3) + bell(x, 256, 3) + bell(x, 128, 3));
    return front + seam + ((x + y) % 4 === 0 ? -7 : 0);
  });
  return finish(c, true);
}

const HIP = 0.93;
const LEG = 0.86;

/**
 * Alex, the colleague who walks the facility with the player: charcoal hoodie, washed jeans, light
 * sneakers, short dark hair and stubble. Built procedurally: lofted body, sculpted head with a painted
 * face, elbows and knees that bend. Front faces +Z. Stands on the floor, keeps to a spot ahead of the
 * player and only relocates when that spot leaves the view or gets blocked.
 */
export class Alex {
  readonly group = new THREE.Group();
  private upper = new THREE.Group();
  private head = new THREE.Group();
  private armL = new THREE.Group();
  private armR = new THREE.Group();
  private elbowL = new THREE.Group();
  private elbowR = new THREE.Group();
  private legL = new THREE.Group();
  private legR = new THREE.Group();
  private kneeL = new THREE.Group();
  private kneeR = new THREE.Group();
  private footL = new THREE.Group();
  private footR = new THREE.Group();
  private lids: THREE.Mesh[] = [];
  /** Procedural stand-in, shown until (or unless) the scanned model has loaded. */
  private proc = new THREE.Group();
  private rig: ScanRig | null = null;
  /** Resolves once it is clear which figure is shown: true = scanned model, false = stand-in. */
  readonly ready: Promise<boolean>;
  private pos = new THREE.Vector3();
  private goal = new THREE.Vector3();
  private init = false;
  private yaw = 0;
  private phase = 0;
  private gait = 0;
  private run = 0;
  private talk = 0;
  private nextBlink = 2;
  talking = false;

  constructor(
    parent: THREE.Object3D,
    T: Tex,
    private colliders: AABB[],
    private circles: Circle[],
  ) {
    const lit = 0.17; // the halls are dim: lift him a little so he stays readable
    const mapped = (map: THREE.Texture, rough: number): THREE.MeshStandardMaterial =>
      new THREE.MeshStandardMaterial({ map, roughness: rough, metalness: 0, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: lit });
    const plain = (rgb: readonly number[], rough: number, k = 1): THREE.MeshStandardMaterial => {
      const color = new THREE.Color().setRGB((rgb[0] * k) / 255, (rgb[1] * k) / 255, (rgb[2] * k) / 255, THREE.SRGBColorSpace);
      return new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0, emissive: color, emissiveIntensity: lit });
    };
    const knit = clothTex(HOODIE, 15, 41);
    const hoodie = mapped(knit, 0.95);
    const hoodieBody = mapped(torsoTex(), 0.95);
    const rib = plain(HOODIE, 0.98, 0.8);
    const jeans = mapped(denimTex(), 0.86);
    const jeansFlat = plain(DENIM, 0.88, 0.92);
    const skin = plain(SKIN, 0.62);
    const skinDark = plain(SKIN, 0.7, 0.74);
    const face = mapped(faceTex(), 0.6);
    const hair = mapped(hairTex(), 0.8);
    hair.transparent = true;
    hair.depthWrite = false;
    const shoe = plain([196, 193, 187], 0.8);
    const sole = plain([232, 229, 222], 0.75);
    const lace = plain([240, 238, 232], 0.8);
    const tip = plain([150, 150, 152], 0.4);
    const v = new THREE.Vector3();
    const Y = (worldY: number): number => worldY - HIP;

    // --- upper body (pivot at the hips)
    {
      const p = new Part();
      p.add(
        hoodieBody,
        loft(
          [
            { y: Y(TORSO_Y0), rx: 0.176, rz: 0.124 },
            { y: Y(0.9), rx: 0.181, rz: 0.128 },
            { y: Y(0.96), rx: 0.183, rz: 0.129 },
            { y: Y(1.08), rx: 0.177, rz: 0.125, z: 0.002 },
            { y: Y(1.2), rx: 0.183, rz: 0.129, z: 0.005 },
            { y: Y(1.32), rx: 0.191, rz: 0.135, z: 0.008 },
            { y: Y(1.4), rx: 0.193, rz: 0.129, z: 0.006 },
            { y: Y(1.45), rx: 0.192, rz: 0.118, z: 0.003 },
            { y: Y(1.478), rx: 0.172, rz: 0.108, z: 0 },
            { y: Y(1.507), rx: 0.128, rz: 0.098, z: -0.003 },
            { y: Y(1.535), rx: 0.086, rz: 0.083, z: -0.006 },
            { y: Y(TORSO_Y1), rx: 0.066, rz: 0.07, z: -0.008 },
          ],
          28,
          false,
          true,
          0.02,
        ),
      );
      // hood: a thick collar that bulks up behind the neck, and the bag hanging down the back
      const collar = new THREE.TorusGeometry(0.088, 0.033, 10, 26);
      collar.rotateX(Math.PI / 2);
      const cp = collar.attributes.position;
      for (let i = 0; i < cp.count; i++) {
        v.fromBufferAttribute(cp, i);
        const back = ss(0.02, -0.09, v.z);
        const fwd = ss(0, 0.11, v.z);
        v.y = v.y * (1 + 0.7 * back) + 0.022 * back - 0.05 * fwd;
        v.z *= 1 + 0.3 * back;
        v.x *= 1 - 0.3 * fwd;
        cp.setXYZ(i, v.x, v.y, v.z);
      }
      p.add(hoodie, weld(collar), 0, Y(1.51), -0.012);
      p.add(hoodie, blob(0.105, 0.085, 0.04, 16, 12, (d) => (d.y > 0 ? (d.x *= 1 - 0.3 * d.y) : 0)), 0, Y(1.43), -0.116);
      for (const s of [-1, 1]) {
        p.add(rib, limb(s * 0.027, Y(1.478), 0.106, s * 0.037, Y(1.3), 0.147, 0.0042, 6));
        p.add(tip, limb(s * 0.037, Y(1.3), 0.147, s * 0.0375, Y(1.282), 0.1475, 0.0048, 6));
      }
      p.add(
        skin,
        loft(
          [
            { y: Y(1.48), rx: 0.051, rz: 0.056, z: -0.012 },
            { y: Y(1.55), rx: 0.046, rz: 0.051, z: -0.008 },
            { y: Y(1.61), rx: 0.046, rz: 0.052, z: -0.002 },
          ],
          16,
        ),
      );
      p.build(this.upper);
      this.upper.position.y = HIP;
    }

    // --- head (pivot where the skull sits on the neck)
    {
      const HC = 0.108;
      const p = new Part();
      p.add(face, headGeo(() => 0), 0, HC, 0);
      const top = headGeo((xm, ym, d) => {
        const ax = Math.abs(xm);
        const [h, f] = hairline(ax);
        const mask = ax < 0.07 ? ss(h + 0.001, h + 0.018, ym) : ss(h + f * 0.5, h + f * 0.5 + 0.05, ym);
        const quiff = ss(0.2, 0.8, d.y) * (0.55 + 0.45 * Math.max(0, d.z));
        const tuft = Math.sin(d.x * 61 + d.z * 17) * Math.sin(d.y * 47 + d.z * 53) * 0.0013;
        return 0.0012 + mask * (0.0075 + 0.0075 * quiff + tuft);
      });
      p.add(hair, top, 0, HC, 0);
      // nose
      const at = (xm: number, ym: number, lift = 0): THREE.Vector3 => headPoint(...faceDir(xm, ym, v).toArray(), lift, new THREE.Vector3()).add(new THREE.Vector3(0, HC, 0));
      const n = at(0, -0.02);
      p.add(
        skin,
        blob(0.0098, 0.024, 0.0158, 16, 12, (d) => {
          const up = Math.max(0, d.y);
          d.x *= 1 - 0.38 * up;
          d.z *= d.z < 0 ? 0.3 : d.y > 0 ? 1 - 0.78 * up : 1 - 0.45 * (d.y + 0.5) ** 2;
        }),
        0,
        n.y,
        n.z - 0.0055,
      );
      for (const s of [-1, 1]) {
        p.add(skin, blob(0.0052, 0.0046, 0.0068, 10, 8), s * 0.0074, n.y - 0.0172, n.z - 0.0022);
        // ears
        const e = at(s * 0.1336, -0.008);
        const ear = blob(0.0058, 0.026, 0.0145, 12, 10, (d) => (d.y < 0 ? (d.z *= 1 - 0.35 * -d.y) : 0));
        ear.rotateY(s * 0.22);
        p.add(skin, ear, e.x + s * 0.0005, e.y, e.z - 0.006);
        const inner = blob(0.003, 0.015, 0.0075, 8, 8);
        inner.rotateY(s * 0.22);
        p.add(skinDark, inner, e.x + s * 0.0042, e.y + 0.003, e.z - 0.004);
      }
      p.build(this.head);
      // eyelids, only visible during a blink
      for (const s of [-1, 1]) {
        const lid = new THREE.Mesh(blob(0.0172, 0.0086, 0.003, 12, 8), skin);
        lid.position.copy(at(s * EYE_X, 0.0012, 0.0012));
        lid.rotation.y = s * EYE_X * KX;
        lid.visible = false;
        this.lids.push(lid);
        this.head.add(lid);
      }
      this.head.position.set(0, Y(1.565), 0.008);
      this.upper.add(this.head);
    }

    // --- arms (shoulder -> elbow -> hand)
    const arm = (g: THREE.Group, elbow: THREE.Group, side: number): void => {
      const p = new Part();
      p.add(hoodie, blob(0.058, 0.05, 0.066, 14, 10), 0, -0.006, 0);
      p.add(
        hoodie,
        loft(
          [
            { y: -0.31, rx: 0.047, rz: 0.051 },
            { y: -0.16, rx: 0.051, rz: 0.056 },
            { y: -0.05, rx: 0.056, rz: 0.062 },
            { y: 0.0, rx: 0.05, rz: 0.056 },
          ],
          14,
        ),
      );
      p.build(g);
      const q = new Part();
      q.add(
        hoodie,
        loft(
          [
            { y: -0.222, rx: 0.04, rz: 0.043 },
            { y: -0.12, rx: 0.043, rz: 0.047 },
            { y: 0, rx: 0.0435, rz: 0.0475 },
            { y: 0.022, rx: 0.036, rz: 0.04 },
          ],
          14,
          true,
          false,
          0.5,
        ),
      );
      q.add(
        rib,
        loft(
          [
            { y: -0.262, rx: 0.033, rz: 0.037 },
            { y: -0.25, rx: 0.036, rz: 0.04 },
            { y: -0.218, rx: 0.0385, rz: 0.0415 },
          ],
          14,
          false,
          true,
        ),
      );
      // hand: palm towards the thigh, fingers loosely curled, thumb in front
      const c = -side;
      q.add(skin, blob(0.0155, 0.046, 0.04, 12, 10), 0, -0.305, 0.002);
      [-0.027, -0.009, 0.009, 0.027].forEach((z, i) => {
        const len = [0.9, 1, 1.04, 0.94][i];
        q.add(skin, limb(c * 0.002, -0.338, z, c * 0.01, -0.338 - 0.036 * len, z, 0.0086, 6));
        q.add(skin, limb(c * 0.01, -0.338 - 0.036 * len, z, c * 0.027, -0.338 - 0.064 * len, z, 0.0078, 6));
      });
      q.add(skin, limb(c * 0.004, -0.285, 0.034, c * 0.012, -0.318, 0.053, 0.0108, 6));
      q.add(skin, limb(c * 0.012, -0.318, 0.053, c * 0.02, -0.345, 0.056, 0.0092, 6));
      q.build(elbow);
      elbow.position.y = -0.3;
      g.add(elbow);
      g.position.set(side * 0.194, Y(1.412), 0);
      this.upper.add(g);
    };
    arm(this.armL, this.elbowL, 1);
    arm(this.armR, this.elbowR, -1);

    // --- legs (hip -> knee -> ankle)
    const leg = (g: THREE.Group, knee: THREE.Group, foot: THREE.Group, side: number): void => {
      const p = new Part();
      p.add(
        jeans,
        loft(
          [
            { y: -0.445, rx: 0.0625, rz: 0.067 },
            { y: -0.27, rx: 0.072, rz: 0.078 },
            { y: -0.09, rx: 0.082, rz: 0.092 },
            { y: 0.05, rx: 0.076, rz: 0.09 },
          ],
          16,
        ),
      );
      p.build(g);
      const q = new Part();
      q.add(
        jeans,
        loft(
          [
            { y: -0.4, rx: 0.059, rz: 0.066, z: 0.004 },
            { y: -0.3, rx: 0.058, rz: 0.062 },
            { y: -0.15, rx: 0.063, rz: 0.068, z: -0.005 },
            { y: 0, rx: 0.0595, rz: 0.064 },
            { y: 0.03, rx: 0.05, rz: 0.054 },
          ],
          16,
          true,
          true,
          0.5,
        ),
      );
      q.build(knee);
      // sneaker (pivot at the ankle, sole 8 cm below)
      const f = new Part();
      const slab = new THREE.CapsuleGeometry(0.054, 0.165, 4, 14);
      slab.rotateX(Math.PI / 2);
      slab.scale(1, 0.27, 1);
      f.add(sole, slab, 0, -0.0655, 0.05);
      f.add(
        shoe,
        blob(0.05, 0.05, 0.135, 16, 12, (d) => {
          d.x *= 1 - 0.12 * ss(0.3, 1, d.z);
          if (d.y > 0) d.y *= (1 - 0.56 * ss(-0.1, 0.9, d.z)) * (1 + 0.5 * ss(-0.2, -0.8, d.z));
          d.y = Math.max(d.y, -0.44);
        }),
        0,
        -0.038,
        0.05,
      );
      f.add(shoe, loft([{ y: -0.03, rx: 0.046, rz: 0.052 }, { y: 0.02, rx: 0.044, rz: 0.048 }], 12), 0, 0, -0.012);
      for (const [z, y] of [
        [0.05, 0.0105],
        [0.075, 0.0065],
        [0.1, -0.0005],
        [0.125, -0.0085],
      ]) {
        f.add(lace, limb(-0.021, y, z, 0.021, y, z, 0.0034, 5));
      }
      f.build(foot);
      foot.position.y = -0.42;
      foot.rotation.y = side * 0.13;
      knee.add(foot);
      knee.position.y = -0.43;
      g.add(knee);
      g.position.set(side * 0.088, HIP, 0);
    };
    leg(this.legL, this.kneeL, this.footL, 1);
    leg(this.legR, this.kneeR, this.footR, -1);
    const pelvis = new THREE.Mesh(blob(0.166, 0.085, 0.116, 16, 10), jeansFlat);
    pelvis.position.y = HIP - 0.01;

    // soft contact shadow so he reads as standing on the floor
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1.1, 1.1),
      new THREE.MeshBasicMaterial({ map: T.glow, color: 0x000000, transparent: true, opacity: 0.55, depthWrite: false }),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.015;
    shadow.renderOrder = 1;

    this.proc.add(this.upper, this.legL, this.legR, pelvis);
    this.group.add(this.proc, shadow);
    parent.add(this.group);

    this.ready = ScanRig.load(`${import.meta.env.BASE_URL}models/alex.glb`, lit).then(
      (rig) => {
        this.rig = rig;
        this.proc.visible = false;
        this.group.add(rig.root);
        return true;
      },
      (err) => {
        console.warn('Alex: scanned model not available, keeping the stand-in.', err);
        return false;
      },
    );
  }

  private blocked(x: number, z: number, r: number): boolean {
    let inside = false;
    for (const w of WALKABLE) {
      if (x >= w.minX + r && x <= w.maxX - r && z >= w.minZ + r && z <= w.maxZ - r) {
        inside = true;
        break;
      }
    }
    if (!inside) return true;
    for (const c of this.colliders) {
      if (c.on && x > c.minX - r && x < c.maxX + r && z > c.minZ - r && z < c.maxZ + r) return true;
    }
    for (const c of this.circles) {
      if (c.on && Math.hypot(x - c.x, z - c.z) < c.r + r) return true;
    }
    return false;
  }

  /** True if the straight line a -> b runs through a solid (closed door, rack, wall). */
  private cut(ax: number, az: number, bx: number, bz: number): boolean {
    const dx = bx - ax;
    const dz = bz - az;
    for (const c of this.colliders) {
      if (!c.on) continue;
      let t0 = 0;
      let t1 = 1;
      let hit = true;
      for (const [o, d, lo, hi] of [
        [ax, dx, c.minX, c.maxX],
        [az, dz, c.minZ, c.maxZ],
      ] as [number, number, number, number][]) {
        if (Math.abs(d) < 1e-6) {
          if (o < lo || o > hi) hit = false;
        } else {
          const a = (lo - o) / d;
          const b = (hi - o) / d;
          t0 = Math.max(t0, Math.min(a, b));
          t1 = Math.min(t1, Math.max(a, b));
          if (t0 > t1) hit = false;
        }
        if (!hit) break;
      }
      if (hit) return true;
    }
    return false;
  }

  private pick(pose: PlayerPose): boolean {
    const sin = Math.sin(pose.yaw);
    const cos = Math.cos(pose.yaw);
    for (const [f, r] of SPOTS) {
      const x = pose.x - sin * f + cos * r;
      const z = pose.z - cos * f - sin * r;
      if (this.blocked(x, z, BODY_R) || this.cut(pose.x, pose.z, x, z)) continue;
      this.goal.set(x, 0, z);
      return true;
    }
    return false;
  }

  update(dt: number, t: number, pose: PlayerPose): void {
    const sin = Math.sin(pose.yaw);
    const cos = Math.cos(pose.yaw);
    if (!this.init) {
      if (!this.pick(pose)) this.goal.set(pose.x + cos, 0, pose.z - sin);
      this.pos.copy(this.goal);
      this.yaw = Math.atan2(pose.x - this.pos.x, pose.z - this.pos.z);
      this.init = true;
    }
    // keep the current spot while it is still in view, in range and reachable
    const gx = this.goal.x - pose.x;
    const gz = this.goal.z - pose.z;
    const gd = Math.hypot(gx, gz);
    const ahead = gd > 1e-3 ? (gx * -sin + gz * -cos) / gd : 1;
    const stale = gd < 0.95 || gd > 4.6 || ahead < 0.72 || this.blocked(this.goal.x, this.goal.z, BODY_R * 0.8) || this.cut(pose.x, pose.z, this.goal.x, this.goal.z);
    if (stale) this.pick(pose);

    const to = this.goal.clone().sub(this.pos);
    to.y = 0;
    const dist = to.length();
    let speed = 0;
    if (dist > 14) {
      this.pos.copy(this.goal); // sector jump / load: just be there
    } else if (dist > 0.04) {
      const want = dist > 3.2 ? RUN : WALK;
      speed = Math.min(want, dist * 6);
      const step = Math.min(dist, speed * dt);
      this.pos.addScaledVector(to, step / dist);
    }

    this.gait += (Math.min(1, speed / WALK) - this.gait) * (1 - Math.exp(-10 * dt));
    this.run += (clamp((speed - WALK) / (RUN - WALK), 0, 1) - this.run) * (1 - Math.exp(-8 * dt));
    this.phase += (speed * dt * 4.3) / (1 + 0.55 * this.run);
    this.talk += ((this.talking ? 1 : 0) - this.talk) * (1 - Math.exp(-8 * dt));

    // walk where he is going, otherwise turn to the player
    const faceYaw = speed > 0.6 ? Math.atan2(to.x, to.z) : Math.atan2(pose.x - this.pos.x, pose.z - this.pos.z);
    this.yaw += angDiff(faceYaw, this.yaw) * (1 - Math.exp(-9 * dt));
    this.group.position.set(this.pos.x, 0, this.pos.z);
    this.group.rotation.y = this.yaw;
    this.animate(dt, t, angDiff(Math.atan2(pose.x - this.pos.x, pose.z - this.pos.z), this.yaw));
  }

  /** Fixed pose for previews and screenshots. */
  preview(t: number, o: { gait?: number; run?: number; phase?: number; talk?: number; look?: number; blink?: boolean }): void {
    this.gait = o.gait ?? 0;
    this.run = o.run ?? 0;
    this.phase = o.phase ?? 0;
    this.talk = o.talk ?? 0;
    this.nextBlink = o.blink ? t : t + 9;
    this.animate(0, t, o.look ?? 0);
  }

  private animate(dt: number, t: number, lookYaw: number): void {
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
    this.legL.rotation.x = -s * amp - kL * 0.32;
    this.legR.rotation.x = s * amp - kR * 0.32;
    this.kneeL.rotation.x = kL + 0.03;
    this.kneeR.rotation.x = kR + 0.03;
    this.footL.rotation.x = -(this.legL.rotation.x + this.kneeL.rotation.x) * 0.55;
    this.footR.rotation.x = -(this.legR.rotation.x + this.kneeR.rotation.x) * 0.55;
    // the straight leg carries him, so the hips sink as the stride opens
    this.group.position.y = -LEG * (1 - Math.cos(s * amp));

    const breathe = Math.sin(t * 1.5) * 0.004;
    this.upper.position.y = HIP + breathe;
    this.upper.rotation.set(gait * (0.045 + 0.12 * this.run), -s * 0.09 * gait, Math.sin(t * 0.55) * 0.012 * idle);

    // arms counter the legs; the right hand comes up and moves while he explains something
    const sw = amp * 0.85;
    this.armL.rotation.set(s * sw + 0.03 * idle, 0, 0.1);
    this.elbowL.rotation.x = -(0.16 + 0.32 * gait + 0.3 * gait * Math.max(0, -s) + 0.25 * this.run);
    const beat = Math.sin(t * 5.2) * 0.2 + Math.sin(t * 2.3) * 0.12;
    this.armR.rotation.set(lerp(-s * sw + 0.03 * idle, -0.5 + beat * 0.25, talk), talk * 0.3, -0.1 - talk * 0.04);
    this.elbowR.rotation.set(lerp(-(0.16 + 0.32 * gait + 0.3 * gait * Math.max(0, s) + 0.25 * this.run), -1.3 - beat, talk), 0, 0);

    // head keeps looking at the player, nods a little while talking
    this.head.rotation.y = clamp(lookYaw - this.upper.rotation.y, -1.1, 1.1);
    this.head.rotation.x = talk * Math.sin(t * 6.4) * 0.05 + Math.sin(t * 0.9) * 0.015 - this.upper.rotation.x * 0.8;

    if (t >= this.nextBlink + 0.13) this.nextBlink = t + 2.2 + ((t * 7.31) % 1) * 3.4;
    const closed = t >= this.nextBlink && dt >= 0;
    for (const lid of this.lids) lid.visible = closed;

    // the scanned model takes the same pose, joint by joint
    const rig = this.rig;
    if (!rig) return;
    const up = this.upper.rotation;
    rig.set('Spine', up.x * 0.6, up.y * 0.5, up.z);
    rig.set('Spine1', up.x * 0.4, up.y * 0.5, 0);
    rig.set('LeftUpLeg', this.legL.rotation.x);
    rig.set('RightUpLeg', this.legR.rotation.x);
    rig.set('LeftLeg', this.kneeL.rotation.x);
    rig.set('RightLeg', this.kneeR.rotation.x);
    rig.set('LeftFoot', this.footL.rotation.x);
    rig.set('RightFoot', this.footR.rotation.x);
    rig.arm(true, this.armL.rotation.x, 0, 0);
    rig.arm(false, this.armR.rotation.x, this.armR.rotation.y, talk * 0.06);
    rig.set('LeftForeArm', this.elbowL.rotation.x);
    rig.set('RightForeArm', this.elbowR.rotation.x);
    // the scan holds its chin up a little: level the gaze
    rig.set('Neck', this.head.rotation.x * 0.4 + 0.04, this.head.rotation.y * 0.4);
    rig.set('Head', this.head.rotation.x * 0.6 + 0.09, this.head.rotation.y * 0.6);
  }
}
