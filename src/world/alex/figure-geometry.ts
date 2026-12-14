import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { bell, clamp, lerp, ss } from './math';

// Mesh-building helpers and the sculpted head shape of the procedural stand-in figure.

// ---------------------------------------------------------------- geometry helpers

/** Smooth normals across duplicated vertices (UV seams, poles). */
export function weld(geo: THREE.BufferGeometry): THREE.BufferGeometry {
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

export interface Ring {
  y: number;
  rx: number;
  rz?: number;
  x?: number;
  z?: number;
}

/** Tube through elliptical cross-sections, rings sorted by ascending y. u runs so textures read unmirrored from outside; front (+Z) is u = 0.75. */
export function loft(rings: Ring[], seg = 20, capTop = false, capBottom = false, capDepth = 0.25): THREE.BufferGeometry {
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
export function blob(sx: number, sy: number, sz: number, ws = 14, hs = 10, fn?: (v: THREE.Vector3) => void): THREE.BufferGeometry {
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
export function limb(ax: number, ay: number, az: number, bx: number, by: number, bz: number, r: number, seg = 8): THREE.BufferGeometry {
  const a = new THREE.Vector3(ax, ay, az);
  const b = new THREE.Vector3(bx, by, bz);
  const d = b.clone().sub(a);
  const geo = new THREE.CapsuleGeometry(r, d.length(), 3, seg);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize());
  geo.applyMatrix4(new THREE.Matrix4().compose(a.add(b).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1)));
  return geo;
}

/** Collects geometry per material and emits one mesh each. */
export class Part {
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

export const RX = 0.074;
export const RY = 0.112;
export const RZ = 0.094;
/** Face-texture scale: radians of head longitude / latitude per "face meter". */
export const KX = 11.76;
export const KY = 8.93;
export const FACE = 1024;
export const FPX = (KX / (Math.PI * 2)) * FACE;
export const FPY = (KY / Math.PI) * FACE;
export const EYE_X = 0.036;

/** Skull surface for a unit direction (y up, z towards the face), pushed out by `lift` meters. */
export function headPoint(x: number, y: number, z: number, lift: number, out: THREE.Vector3): THREE.Vector3 {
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
export function faceDir(xm: number, ym: number, out: THREE.Vector3): THREE.Vector3 {
  const phi = xm * KX;
  const y = Math.sin(ym * KY);
  const s = Math.sqrt(1 - y * y);
  return out.set(Math.sin(phi) * s, y, Math.cos(phi) * s);
}

/** Lower edge of the hair and the height of the fade above it, by distance from the face centre line. */
export function hairline(ax: number): [number, number] {
  if (ax < 0.07) return [0.064 - 0.01 * (ax / 0.07) ** 2, 0.006];
  if (ax < 0.1) {
    const k = (ax - 0.07) / 0.03;
    return [lerp(0.054, -0.012, ss(0, 1, k)), lerp(0.006, 0.03, k)];
  }
  if (ax < 0.135) return [lerp(-0.012, 0.018, ss(0.104, 0.12, ax)), lerp(0.03, 0.024, ss(0.1, 0.12, ax))];
  const k = ss(0.135, 0.215, ax);
  return [lerp(0.018, -0.046, k), lerp(0.024, 0.042, k)];
}

export function headGeo(lift: (xm: number, ym: number, d: THREE.Vector3) => number): THREE.BufferGeometry {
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
