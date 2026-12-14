// Puts a new, unrigged scan of Alex onto the skeleton of the rigged one.
//   node scripts/rig-transfer.mjs <rigged.glb> <new.glb> <out.glb> [saturation]
// The new mesh is scaled and moved onto the rigged scan (same height, feet and torso axis), then
// every vertex takes the bone weights of the nearest vertices of the rigged scan.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import * as THREE from 'three';

const [riggedPath, newPath, outPath, saturation = '1'] = process.argv.slice(2);
if (!outPath) {
  console.error('usage: node scripts/rig-transfer.mjs <rigged.glb> <new.glb> <out.glb> [saturation]');
  process.exit(1);
}

const COMP = {
  5120: [Int8Array, 1, 'getInt8'],
  5121: [Uint8Array, 1, 'getUint8'],
  5122: [Int16Array, 2, 'getInt16'],
  5123: [Uint16Array, 2, 'getUint16'],
  5125: [Uint32Array, 4, 'getUint32'],
  5126: [Float32Array, 4, 'getFloat32'],
};
const NUM = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

function readGlb(file) {
  const d = fs.readFileSync(file);
  const jl = d.readUInt32LE(12);
  const json = JSON.parse(d.subarray(20, 20 + jl).toString('utf8'));
  const bl = d.readUInt32LE(20 + jl);
  const bin = d.subarray(20 + jl + 8, 20 + jl + 8 + bl);
  return { json, bin };
}

function accessor(g, index) {
  const a = g.json.accessors[index];
  const bv = g.json.bufferViews[a.bufferView];
  const [T, size, fn] = COMP[a.componentType];
  const n = NUM[a.type];
  const stride = bv.byteStride || size * n;
  const base = (bv.byteOffset || 0) + (a.byteOffset || 0);
  const dv = new DataView(g.bin.buffer, g.bin.byteOffset, g.bin.byteLength);
  const out = new T(a.count * n);
  for (let i = 0; i < a.count; i++) for (let k = 0; k < n; k++) out[i * n + k] = dv[fn](base + i * stride + k * size, true);
  return out;
}

function worldMatrices(json) {
  const parent = new Map();
  json.nodes.forEach((n, i) => (n.children || []).forEach((c) => parent.set(c, i)));
  const local = json.nodes.map((n) => {
    const m = new THREE.Matrix4();
    if (n.matrix) return m.fromArray(n.matrix);
    return m.compose(
      new THREE.Vector3(...(n.translation || [0, 0, 0])),
      new THREE.Quaternion(...(n.rotation || [0, 0, 0, 1])),
      new THREE.Vector3(...(n.scale || [1, 1, 1])),
    );
  });
  const world = [];
  const get = (i) => world[i] ?? (world[i] = parent.has(i) ? get(parent.get(i)).clone().multiply(local[i]) : local[i].clone());
  json.nodes.forEach((_, i) => get(i));
  return world;
}

const median = (values) => {
  const s = Float64Array.from(values).sort();
  return s[s.length >> 1];
};

/** Height range and the torso axis (median x and z between 45 % and 65 % of the height). */
function frame(pos) {
  let y0 = Infinity;
  let y1 = -Infinity;
  for (let i = 1; i < pos.length; i += 3) {
    y0 = Math.min(y0, pos[i]);
    y1 = Math.max(y1, pos[i]);
  }
  const xs = [];
  const zs = [];
  for (let i = 0; i < pos.length; i += 3) {
    const h = (pos[i + 1] - y0) / (y1 - y0);
    if (h > 0.45 && h < 0.65) {
      xs.push(pos[i]);
      zs.push(pos[i + 2]);
    }
  }
  return { y0, y1, x: median(xs), z: median(zs) };
}

// ---- rigged scan: vertices in figure space at rest ----------------------------------------
const rig = readGlb(riggedPath);
const world = worldMatrices(rig.json);
const meshNode = rig.json.nodes.findIndex((n) => n.mesh !== undefined && n.skin !== undefined);
const skin = rig.json.skins[rig.json.nodes[meshNode].skin];
const prim = rig.json.meshes[rig.json.nodes[meshNode].mesh].primitives[0];
const ibm = accessor(rig, skin.inverseBindMatrices);
const oldLocal = accessor(rig, prim.attributes.POSITION);
const oldJoints = accessor(rig, prim.attributes.JOINTS_0);
const oldWeights = accessor(rig, prim.attributes.WEIGHTS_0);

// three.js skins as Σ w · (jointWorld · inverseBind) · meshWorld · v; at rest the bracket is the
// same matrix for every joint.
const bind = skin.joints.map((j, k) => world[j].clone().multiply(new THREE.Matrix4().fromArray(ibm, k * 16)).multiply(world[meshNode]));
let spread = 0;
for (const b of bind) for (let i = 0; i < 16; i++) spread = Math.max(spread, Math.abs(b.elements[i] - bind[0].elements[i]));
const toWorld = bind[0];
const toLocal = toWorld.clone().invert();

const v = new THREE.Vector3();
const oldPos = new Float32Array(oldLocal.length);
for (let i = 0; i < oldLocal.length; i += 3) {
  v.fromArray(oldLocal, i).applyMatrix4(toWorld);
  v.toArray(oldPos, i);
}

// ---- new scan: move it onto the rigged one -------------------------------------------------
const fresh = readGlb(newPath);
const fp = fresh.json.meshes[0].primitives[0];
const raw = accessor(fresh, fp.attributes.POSITION);
const uv = Float32Array.from(accessor(fresh, fp.attributes.TEXCOORD_0));
const index = Uint32Array.from(accessor(fresh, fp.indices));
const count = raw.length / 3;

const a = frame(oldPos);
const b = frame(raw);
const scale = (a.y1 - a.y0) / (b.y1 - b.y0);
const pos = new Float32Array(raw.length);
for (let i = 0; i < raw.length; i += 3) {
  pos[i] = (raw[i] - b.x) * scale + a.x;
  pos[i + 1] = (raw[i + 1] - b.y0) * scale + a.y0;
  pos[i + 2] = (raw[i + 2] - b.z) * scale + a.z;
}

// ---- bone weights from the three nearest vertices of the rigged scan -----------------------
const K = 3;
const joints = new Uint8Array(count * 4);
const weights = new Float32Array(count * 4);
const oldCount = oldPos.length / 3;
const acc = new Float64Array(skin.joints.length);
let farthest = 0;
for (let i = 0; i < count; i++) {
  const x = pos[i * 3];
  const y = pos[i * 3 + 1];
  const z = pos[i * 3 + 2];
  const bestD = [Infinity, Infinity, Infinity];
  const bestI = [-1, -1, -1];
  for (let j = 0; j < oldCount; j++) {
    const dy = oldPos[j * 3 + 1] - y;
    const dy2 = dy * dy;
    if (dy2 >= bestD[K - 1]) continue;
    const dx = oldPos[j * 3] - x;
    const dz = oldPos[j * 3 + 2] - z;
    const d = dx * dx + dy2 + dz * dz;
    if (d >= bestD[K - 1]) continue;
    let k = K - 1;
    while (k > 0 && bestD[k - 1] > d) {
      bestD[k] = bestD[k - 1];
      bestI[k] = bestI[k - 1];
      k--;
    }
    bestD[k] = d;
    bestI[k] = j;
  }
  farthest = Math.max(farthest, Math.sqrt(bestD[0]));
  acc.fill(0);
  for (let k = 0; k < K; k++) {
    const share = 1 / (bestD[k] + 1e-8);
    for (let c = 0; c < 4; c++) acc[oldJoints[bestI[k] * 4 + c]] += oldWeights[bestI[k] * 4 + c] * share;
  }
  const top = [...acc.keys()].sort((p, q) => acc[q] - acc[p]).slice(0, 4);
  const sum = top.reduce((s, j) => s + acc[j], 0);
  top.forEach((j, c) => {
    joints[i * 4 + c] = acc[j] > 0 ? j : 0;
    weights[i * 4 + c] = acc[j] / sum;
  });
}

// ---- into the mesh's own space, with smooth normals (welded across UV seams) ---------------
for (let i = 0; i < pos.length; i += 3) {
  v.fromArray(pos, i).applyMatrix4(toLocal);
  v.toArray(pos, i);
}
const weld = new Map();
const slot = new Uint32Array(count);
for (let i = 0; i < count; i++) {
  const key = `${Math.round(pos[i * 3] * 1e5)},${Math.round(pos[i * 3 + 1] * 1e5)},${Math.round(pos[i * 3 + 2] * 1e5)}`;
  if (!weld.has(key)) weld.set(key, weld.size);
  slot[i] = weld.get(key);
}
const sums = new Float64Array(weld.size * 3);
const p0 = new THREE.Vector3();
const p1 = new THREE.Vector3();
const p2 = new THREE.Vector3();
for (let t = 0; t < index.length; t += 3) {
  p0.fromArray(pos, index[t] * 3);
  p1.fromArray(pos, index[t + 1] * 3).sub(p0);
  p2.fromArray(pos, index[t + 2] * 3).sub(p0);
  p1.cross(p2); // length = twice the area, so large faces count more
  for (let c = 0; c < 3; c++) {
    const s = slot[index[t + c]] * 3;
    sums[s] += p1.x;
    sums[s + 1] += p1.y;
    sums[s + 2] += p1.z;
  }
}
const normal = new Float32Array(count * 3);
for (let i = 0; i < count; i++) {
  v.set(sums[slot[i] * 3], sums[slot[i] * 3 + 1], sums[slot[i] * 3 + 2]);
  if (v.lengthSq() === 0) v.set(0, 1, 0);
  v.normalize().toArray(normal, i * 3);
}

// ---- colour texture: 1024 px JPEG ---------------------------------------------------------
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rig-transfer-'));
const texture = fresh.json.textures[fresh.json.materials[0].pbrMetallicRoughness.baseColorTexture.index];
const image = fresh.json.images[texture.source];
let source;
if (image.uri) source = Buffer.from(image.uri.slice(image.uri.indexOf(',') + 1), 'base64');
else {
  const bv = fresh.json.bufferViews[image.bufferView];
  source = fresh.bin.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength);
}
fs.writeFileSync(path.join(tmp, 'in.img'), source);
execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', path.join(tmp, 'in.img'), '-vf', `scale=1024:1024:flags=lanczos,eq=saturation=${Number(saturation)}`, '-q:v', '3', path.join(tmp, 'out.jpg')]);
const jpeg = fs.readFileSync(path.join(tmp, 'out.jpg'));
fs.rmSync(tmp, { recursive: true });

// ---- write the GLB: skeleton of the rigged scan, mesh of the new one -----------------------
const chunks = [];
const bufferViews = [];
let offset = 0;
const view = (data, target) => {
  const bytes = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  const pad = (4 - (bytes.length % 4)) % 4;
  bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: bytes.length, ...(target ? { target } : {}) });
  chunks.push(bytes, Buffer.alloc(pad));
  offset += bytes.length + pad;
  return bufferViews.length - 1;
};
const min = [Infinity, Infinity, Infinity];
const max = [-Infinity, -Infinity, -Infinity];
for (let i = 0; i < pos.length; i++) {
  min[i % 3] = Math.min(min[i % 3], pos[i]);
  max[i % 3] = Math.max(max[i % 3], pos[i]);
}
const accessors = [
  { bufferView: view(index, 34963), componentType: 5125, count: index.length, type: 'SCALAR' },
  { bufferView: view(pos, 34962), componentType: 5126, count, type: 'VEC3', min, max },
  { bufferView: view(normal, 34962), componentType: 5126, count, type: 'VEC3' },
  { bufferView: view(uv, 34962), componentType: 5126, count, type: 'VEC2' },
  { bufferView: view(joints, 34962), componentType: 5121, count, type: 'VEC4' },
  { bufferView: view(weights, 34962), componentType: 5126, count, type: 'VEC4' },
  { bufferView: view(Float32Array.from(ibm)), componentType: 5126, count: skin.joints.length, type: 'MAT4' },
];
const imageView = view(jpeg);

const out = {
  asset: { version: '2.0', generator: 'kernel-breach rig-transfer' },
  scene: rig.json.scene ?? 0,
  scenes: rig.json.scenes,
  nodes: rig.json.nodes,
  skins: [{ ...skin, inverseBindMatrices: 6 }],
  meshes: [{ name: 'alex', primitives: [{ attributes: { POSITION: 1, NORMAL: 2, TEXCOORD_0: 3, JOINTS_0: 4, WEIGHTS_0: 5 }, indices: 0, material: 0 }] }],
  materials: [{ name: 'alex', pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicFactor: 0, roughnessFactor: 0.9 } }],
  textures: [{ source: 0, sampler: 0 }],
  samplers: [{ magFilter: 9729, minFilter: 9987 }],
  images: [{ bufferView: imageView, mimeType: 'image/jpeg' }],
  accessors,
  bufferViews,
  buffers: [{ byteLength: offset }],
};
out.nodes[meshNode] = { ...out.nodes[meshNode], mesh: 0, skin: 0 };

let jsonBytes = Buffer.from(JSON.stringify(out), 'utf8');
jsonBytes = Buffer.concat([jsonBytes, Buffer.alloc((4 - (jsonBytes.length % 4)) % 4, 0x20)]);
const bin = Buffer.concat(chunks);
const header = Buffer.alloc(12);
header.writeUInt32LE(0x46546c67, 0);
header.writeUInt32LE(2, 4);
header.writeUInt32LE(12 + 8 + jsonBytes.length + 8 + bin.length, 8);
const jh = Buffer.alloc(8);
jh.writeUInt32LE(jsonBytes.length, 0);
jh.writeUInt32LE(0x4e4f534a, 4);
const bh = Buffer.alloc(8);
bh.writeUInt32LE(bin.length, 0);
bh.writeUInt32LE(0x004e4942, 4);
fs.writeFileSync(outPath, Buffer.concat([header, jh, jsonBytes, bh, bin]));

console.log(
  JSON.stringify({
    vertices: count,
    triangles: index.length / 3,
    scale: +scale.toFixed(4),
    heightMetres: +(a.y1 - a.y0).toFixed(3),
    bindSpread: +spread.toExponential(2),
    farthestMatchMetres: +farthest.toFixed(3),
    bytes: fs.statSync(outPath).size,
  }),
);
