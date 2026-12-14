import * as THREE from 'three';
import { brandSign } from './brand';
import type { FxId, PulseId } from './api';
import { crossed, glow, label, LedField, lerp, lightDef, proxy, scanlines, Screen, solid, ss, type Ctx, type FxState, type Sector } from './build';
import { DRONE_IMPACT, RogueDrone } from './drone';
import { DOOR_W, DOOR_H, DRONE_CRASH, H3, itemById, REACTOR, S3, TERMINALS } from './layout';
import { ceilingLamp, crateStack, doorFrame, driftHaze, haze, room, serverRack, stencil, terminalConsole, terminalScreen } from './props';
import { FONT_MONO, type G2D } from './textures';

const ARC_N = 12;

const CORE_Y = 3.6;
const HOT = { x: 10.45, z: -56.55 };
const COLS = [-58.2, -57.4, -56.6, -55.8];

export function buildSector3(ctx: Ctx): Sector {
  const { b, M } = ctx;
  const root = ctx.root;
  const st0 = { st: null as FxState | null };
  const RX = REACTOR.x;
  const RZ = REACTOR.z;

  room(ctx, S3, H3, M.wall3, M.floor3, M.ceil, { S: { x0: -DOOR_W / 2, x1: DOOR_W / 2, h: DOOR_H } });
  doorFrame(ctx, S3.maxZ, -1, DOOR_W);
  stencil(ctx, '02 SECURITY HUB', 0, 4.08, S3.maxZ - 0.012, Math.PI, 0.45);
  stencil(ctx, '03 CORE REACTOR', -6.2, 5.6, S3.maxZ - 0.012, Math.PI, 0.7);

  /* ---- shell dressing ---- */
  for (const s of [-1, 1]) {
    b.box(M.trim, 0.08, 0.45, 22, s * 10.96, 0.225, -57);
    for (const z of [-47.2, -51.6, -62.4, -66.8]) {
      b.box(M.trim, 0.36, H3, 0.6, s * 10.82, H3 / 2, z);
      b.box(M.neon3, 0.04, 6.4, 0.07, s * 10.63, 4.2, z);
    }
    b.box(M.trim, 0.12, 0.3, 22, s * 10.94, 6.3, -57);
    b.box(M.neon3, 0.05, 0.07, 22, s * 10.9, 6.05, -57);
    b.cyl(M.copper, 0.16, 0.16, 22, s * 10.72, 7.3, -57, 8, Math.PI / 2);
    b.cyl(M.pipeRed, 0.1, 0.1, 22, s * 10.76, 7.7, -57, 8, Math.PI / 2);
    // coolant tank in the far corners
    const tx = s * 9.2;
    const tz = -66.2;
    b.cyl(M.steel, 1.1, 1.1, 4.4, tx, 2.2, tz, 14);
    b.cyl(M.yellow, 1.13, 1.13, 0.25, tx, 0.9, tz, 14);
    b.cyl(M.yellow, 1.13, 1.13, 0.25, tx, 3.6, tz, 14);
    b.cyl(M.gun, 0.7, 1.1, 0.5, tx, 4.65, tz, 14);
    b.cyl(M.pipeBlue, 0.22, 0.22, 4.2, tx, 6.9, tz, 8);
    b.tube(M.pipeBlue, [[tx - s * 0.9, 1.4, tz + 0.6], [tx - s * 2.4, 1.4, tz + 0.6], [tx - s * 2.4, 0.12, tz + 0.6]], 0.14);
    ctx.circles.push({ x: tx, z: tz, r: 1.15, on: true });
  }
  b.box(M.trim, 22, 0.45, 0.08, 0, 0.225, -67.96);
  for (const x of [-6.5, 6.5]) {
    b.box(M.trim, 0.6, H3, 0.36, x, H3 / 2, -67.82);
    b.box(M.neon3, 0.07, 6.4, 0.04, x, 4.2, -67.63);
  }
  b.cyl(M.copper, 0.24, 0.24, 13, 0, 2.4, -67.72, 8, 0, Math.PI / 2);
  b.cyl(M.pipeRed, 0.16, 0.16, 13, 0, 1.85, -67.78, 8, 0, Math.PI / 2);
  // ceiling truss ring + lamps
  {
    const tor = new THREE.TorusGeometry(4.6, 0.12, 6, 20);
    tor.rotateX(Math.PI / 2);
    tor.translate(RX, 8.2, RZ);
    b.add(M.trim, tor);
  }
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    b.box(M.trim, 0.14, 0.14, 3.8, RX + Math.sin(a) * 2.7, 8.2, RZ + Math.cos(a) * 2.7, a);
    b.box(M.steel, 0.07, 0.8, 0.07, RX + Math.sin(a) * 4.6, 8.6, RZ + Math.cos(a) * 4.6);
  }
  const shafts: THREE.Mesh[] = [];
  for (const [x, z] of [
    [-6.5, -51],
    [6.5, -51],
    [-6.5, -63],
    [6.5, -63],
  ] as const) {
    const s = ceilingLamp(ctx, M.lamp3, x, H3, z, 2.0, 1.0, 0xfff0e0, ctx.low ? 0 : 7);
    if (s) shafts.push(s);
  }
  const hz = haze(ctx, S3, H3, 0xff6a30, 8, 103);
  // floor conduits
  for (const [x, z, w, d] of [
    [6.75, RZ, 6.5, 0.7],
    [-6.2, RZ, 5.4, 0.7],
    [0, -64.2, 0.7, 7.4],
  ] as const) {
    b.box(M.dark, w, 0.07, d, x, 0.035, z);
    if (w > d) {
      b.box(M.hazard, w, 0.075, 0.08, x, 0.0375, z - d / 2);
      b.box(M.hazard, w, 0.075, 0.08, x, 0.0375, z + d / 2);
    } else {
      b.box(M.hazard, 0.08, 0.075, d, x - w / 2, 0.0375, z);
      b.box(M.hazard, 0.08, 0.075, d, x + w / 2, 0.0375, z);
    }
  }
  crateStack(ctx, -8.6, -48.0, 321, 2);
  crateStack(ctx, 8.4, -48.2, 322);

  /* ---- big status screen (far wall) ---- */
  const status = new Screen(384, 128, 6, (g: G2D, w: number, h: number, t: number, frame: number) => {
    const s = st0.st?.stable ?? 0;
    const ok = s >= 1;
    g.fillStyle = ok ? '#031a1e' : '#1c0705';
    g.fillRect(0, 0, w, h);
    const col = ok ? '#3fe8ff' : frame % 6 < 3 ? '#ff4a2a' : '#a02a16';
    g.strokeStyle = col;
    g.lineWidth = 4;
    g.strokeRect(4, 4, w - 8, h - 8);
    g.fillStyle = ok ? '#bff6ff' : '#ffc9b8';
    g.font = `bold 20px ${FONT_MONO}`;
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    g.fillText('REAKTORKERN // FACILITY 09', 16, 24);
    g.fillStyle = col;
    g.font = `bold 46px ${FONT_MONO}`;
    g.fillText(ok ? 'STABIL' : 'KRITISCH', 16, 68);
    g.font = `bold 22px ${FONT_MONO}`;
    g.textAlign = 'right';
    g.fillText(ok ? '310 K' : `${1400 + Math.floor(Math.sin(t * 3) * 60 + Math.random() * 30)} K`, w - 16, 68);
    for (let i = 0; i < 30; i++) {
      const v = ok ? 0.3 + 0.08 * Math.sin(i * 0.5 + t) : 0.5 + 0.5 * Math.abs(Math.sin(i * 1.7 + t * 4 + Math.random()));
      g.fillRect(16 + i * 11.8, 116 - v * 24, 8, v * 24);
    }
    scanlines(g, w, h, 0.2);
  });
  ctx.screens.push(status);
  b.box(M.trim, 8.2, 3.0, 0.2, 0, 5.4, -67.86);
  {
    const sm = new THREE.Mesh(new THREE.PlaneGeometry(7.6, 2.53), status.mat);
    sm.position.set(0, 5.4, -67.75);
    root.add(sm);
  }

  /* ---- reactor ---- */
  b.cyl(M.steel, REACTOR.r, REACTOR.r, 0.5, RX, 0.25, RZ, 16);
  b.cyl(M.dark, REACTOR.r + 0.06, REACTOR.r + 0.06, 0.14, RX, 0.07, RZ, 16);
  {
    const ring = new THREE.RingGeometry(2.95, 3.3, 32);
    ring.rotateX(-Math.PI / 2);
    ring.translate(RX, 0.503, RZ);
    const uv = ring.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 7, uv.getY(i) * 7);
    b.add(M.hazard, ring);
    const inner = new THREE.CircleGeometry(2.95, 32);
    inner.rotateX(-Math.PI / 2);
    inner.translate(RX, 0.502, RZ);
    const uv2 = inner.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv2.count; i++) uv2.setXY(i, uv2.getX(i) * 3, uv2.getY(i) * 3);
    b.add(M.floor3, inner);
  }
  const RAIL = 3.38;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    b.box(M.metal, 0.07, 1.05, 0.07, RX + Math.cos(a) * RAIL, 1.02, RZ + Math.sin(a) * RAIL);
  }
  for (const [y, tube] of [
    [1.55, 0.045],
    [1.05, 0.03],
  ] as const) {
    const tor = new THREE.TorusGeometry(RAIL, tube, 6, 12);
    tor.rotateX(Math.PI / 2);
    tor.translate(RX, y, RZ);
    b.add(M.metal, tor);
  }
  ctx.circles.push({ x: RX, z: RZ, r: REACTOR.r, on: true });
  b.cyl(M.gun, 1.25, 1.7, 0.5, RX, 0.75, RZ, 12);
  b.cyl(M.steel, 0.7, 0.9, 1.0, RX, 1.5, RZ, 12);
  b.cyl(M.copper, 1.0, 0.6, 0.35, RX, 2.15, RZ, 12);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    b.seg(M.steel, RX + Math.cos(a) * 2.6, 0.5, RZ + Math.sin(a) * 2.6, RX + Math.cos(a) * 0.8, 1.9, RZ + Math.sin(a) * 0.8, 0.07);
    b.seg(M.rubber, RX + Math.cos(a) * 4.4, 8.4, RZ + Math.sin(a) * 4.4, RX + Math.cos(a) * 0.7, 6.5, RZ + Math.sin(a) * 0.7, 0.06);
  }
  // top emitter hanging from the ceiling
  b.cyl(M.gun, 1.0, 0.8, 1.6, RX, 8.2, RZ, 12);
  b.cyl(M.steel, 0.55, 0.75, 1.0, RX, 6.9, RZ, 12);
  b.cyl(M.copper, 0.6, 1.0, 0.35, RX, 6.25, RZ, 12);
  const coreMat = new THREE.MeshBasicMaterial({ color: 0xff4a1a });
  const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.85, 1), coreMat);
  core.position.set(RX, CORE_Y, RZ);
  root.add(core);
  const shellMat = new THREE.MeshBasicMaterial({ color: 0xff4a1a, wireframe: true, transparent: true, opacity: 0.5 });
  const shell = new THREE.Mesh(new THREE.IcosahedronGeometry(1.12, 1), shellMat);
  shell.position.copy(core.position);
  root.add(shell);
  const coreGlow = glow(root, ctx.T, 0xff5a20, 7, RX, CORE_Y, RZ, 0.7);
  const beamMat = new THREE.MeshBasicMaterial({ color: 0xff5a20, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false });
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 3.8, 8, 1, true), beamMat);
  beam.position.set(RX, 4.25, RZ);
  root.add(beam);
  const ringMat = new THREE.MeshStandardMaterial({ color: 0x9aa4b2, roughness: 0.35, metalness: 0.5 });
  const rings: THREE.Mesh[] = [];
  const ringQ: THREE.Quaternion[] = [];
  for (let i = 0; i < 3; i++) {
    const m = new THREE.Mesh(new THREE.TorusGeometry(1.5 + i * 0.36, 0.075, 6, 28), ringMat);
    m.position.copy(core.position);
    root.add(m);
    rings.push(m);
    ringQ.push(new THREE.Quaternion());
  }
  const resetRings = (): void => {
    for (let i = 0; i < 3; i++) ringQ[i]!.setFromEuler(new THREE.Euler(0.6 + i * 1.1, i * 0.9, i * 0.5));
  };
  resetRings();
  const waveMat = new THREE.MeshBasicMaterial({ color: 0x7ff2ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
  const waveGeo = new THREE.RingGeometry(0.86, 1, 56);
  waveGeo.rotateX(-Math.PI / 2);
  const wave = new THREE.Mesh(waveGeo, waveMat);
  wave.position.set(RX, 1.3, RZ);
  wave.visible = false;
  wave.renderOrder = 6;
  root.add(wave);
  brandSign(root, 'domain', 0, 6.6, -67.985, 0, 0.95);
  brandSign(root, 'domain', -10.985, 3.6, -50, Math.PI / 2, 0.5, { plate: true });
  brandSign(root, 'mark', 0, 0.012, -49.6, 0, 1.5, { rx: -Math.PI / 2, opacity: 0.5 });
  label(root, 'HAUPTREAKTOR', RX, 0.012, RZ + 4.3, 0, 0.36, { color: '#e2ae12', rx: -Math.PI / 2, wear: 0.4 });
  proxy(ctx, itemById('s3-reactor'), RX - 2.6, 0, RZ - 2.6, RX + 2.6, 6.2, RZ + 2.6);

  /* ---- terminal ---- */
  const term = TERMINALS[3];
  terminalConsole(ctx, itemById('s3-terminal'), term.x, term.z, 0, terminalScreen('CORE REACTOR', () => (st0.st?.stable ?? 0) >= 1));

  /* ---- server racks (east wall); one is overheating ---- */
  const leds = new LedField(root, 200);
  const rackZ = [-55.65, HOT.z, -57.45, -58.35];
  for (let i = 0; i < rackZ.length; i++) serverRack(ctx, leds, HOT.x, rackZ[i]!, -Math.PI / 2, i === 1 ? 1 : 0, 10 + i);
  b.box(M.dark, 0.9, 0.3, 3.9, HOT.x, 2.45, -57);
  b.tube(M.rubber, [[HOT.x, 2.6, -57], [HOT.x, 6.0, -57], [10.8, 6.0, -57]], 0.08);
  const hotMat = new THREE.MeshBasicMaterial({ color: 0xff2a10, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false });
  const hotPlane = new THREE.Mesh(new THREE.PlaneGeometry(0.74, 2.1), hotMat);
  hotPlane.position.set(HOT.x - 0.53, 1.1, HOT.z);
  hotPlane.rotation.y = -Math.PI / 2;
  root.add(hotPlane);
  const hotGlow = glow(root, ctx.T, 0xff3a10, 3.4, HOT.x - 0.7, 1.3, HOT.z, 0.6);
  label(root, 'PID 4242 · MINER', HOT.x - 0.515, 2.32, HOT.z, -Math.PI / 2, 0.11, { color: '#ffb02a', font: FONT_MONO, wear: 0 });
  proxy(ctx, itemById('s3-rack'), HOT.x - 0.8, 0, HOT.z - 0.5, 11, 2.5, HOT.z + 0.5);

  /* ---- backup console / memory pillar (west wall) ---- */
  b.box(M.gun, 1.7, 0.5, 3.8, -10.1, 0.25, -57);
  b.box(M.hazard, 0.06, 0.5, 3.8, -9.23, 0.25, -57);
  b.box(M.gun, 1.5, 0.4, 3.7, -10.15, 4.7, -57);
  b.box(M.trim, 0.2, 4.9, 0.2, -10.8, 2.45, -59.0);
  b.box(M.trim, 0.2, 4.9, 0.2, -10.8, 2.45, -55.0);
  const dataMat = new THREE.MeshBasicMaterial({ color: 0x3f8cff, transparent: true, opacity: 0.9 });
  const colGeo = new THREE.CylinderGeometry(0.2, 0.2, 1, 8);
  colGeo.translate(0, 0.5, 0);
  const cols: THREE.Mesh[] = [];
  const colGlow: THREE.Sprite[] = [];
  for (const z of COLS) {
    b.cyl(M.glass, 0.3, 0.3, 4.0, -10.1, 2.5, z, 10);
    b.cyl(M.dark, 0.04, 0.04, 4.0, -10.1, 2.5, z, 6);
    b.cyl(M.steel, 0.36, 0.36, 0.12, -10.1, 0.56, z, 10);
    b.cyl(M.steel, 0.36, 0.36, 0.12, -10.1, 4.44, z, 10);
    const m = new THREE.Mesh(colGeo, dataMat);
    m.position.set(-10.1, 0.55, z);
    m.scale.y = 0.001;
    m.visible = false;
    root.add(m);
    cols.push(m);
    colGlow.push(glow(root, ctx.T, 0x3f8cff, 1.4, -10.1, 0.6, z, 0));
  }
  const backupStatus = new THREE.MeshBasicMaterial({ color: 0xff2a1a });
  b.box(M.console, 0.5, 1.0, 1.5, -8.95, 0.5, -57);
  b.box(M.steel, 0.56, 0.06, 1.56, -8.95, 1.03, -57, 0, 0, -0.2);
  b.box(M.keys, 0.34, 0.012, 1.1, -8.93, 1.075, -57, 0, 0, -0.2);
  b.box(backupStatus, 0.03, 0.1, 1.3, -8.69, 0.75, -57);
  label(root, 'BACKUP · CORE MEMORY', -9.2, 0.012, -54.7, 0, 0.2, { color: '#e2ae12', rx: -Math.PI / 2, wear: 0.4 });
  solid(ctx, -11, -8.65, -58.95, -55.05);
  proxy(ctx, itemById('s3-backup'), -11, 0, -59, -8.55, 4.9, -55);

  /* ---- /var storage gauge on the backup console: full red bar -> short green bar ---- */
  let diskPct = -1;
  const diskScreen = new Screen(256, 72, 4, (g: G2D, w: number, h: number) => {
    const pct = diskPct < 0 ? 100 : diskPct;
    const col = pct > 60 ? '#ff3a2a' : pct > 30 ? '#ffb02a' : '#3dff7a';
    g.fillStyle = '#0a0d10';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = col;
    g.lineWidth = 3;
    g.strokeRect(2, 2, w - 4, h - 4);
    g.fillStyle = col;
    g.font = `bold 26px ${FONT_MONO}`;
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    g.fillText(`/var ${pct}%`, 12, 20);
    g.fillStyle = '#1c2228';
    g.fillRect(12, 38, w - 24, 22);
    g.fillStyle = col;
    g.fillRect(12, 38, ((w - 24) * pct) / 100, 22);
    scanlines(g, w, h, 0.16);
  });
  ctx.screens.push(diskScreen);
  b.box(M.gun, 0.06, 0.46, 1.46, -9.2, 1.5, -57);
  for (const dz of [-0.62, 0.62]) b.box(M.steel, 0.05, 0.3, 0.05, -9.2, 1.2, -57 + dz);
  const diskMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.36, 0.383), diskScreen.mat);
  diskMesh.position.set(-9.16, 1.5, -57);
  diskMesh.rotation.y = Math.PI / 2;
  root.add(diskMesh);

  /* ---- drone ---- */
  const prim = [lightDef(RX, CORE_Y, RZ, 0xff5a20, 120, 28), lightDef(0, 7.8, -49.8, 0xffffff, 40, 26), lightDef(0, 7.8, -64.2, 0xffffff, 40, 26), lightDef(0, 4, -50, 0xff2010, 22, 10)];
  const sec = [lightDef(HOT.x - 1.1, 1.5, HOT.z, 0xff3010, 14, 7), lightDef(-8.7, 2.6, -57, 0x3f8cff, 0, 10), lightDef(term.x, 1.9, term.z + 0.8, 0x35e6ff, 5, 6), lightDef(DRONE_CRASH.x, 0.8, DRONE_CRASH.z, 0xff7a20, 0, 8)];
  const drone = new RogueDrone(ctx, prim[3]!);

  /* ---- target marker (S3_DRONE_TAGGED): ring + ticks + label, billboarded onto the drone ---- */
  const tag = new THREE.Group();
  tag.visible = false;
  root.add(tag);
  const tagMat = new THREE.MeshBasicMaterial({ color: 0xffb02a, transparent: true, depthTest: false, depthWrite: false, fog: false, side: THREE.DoubleSide });
  tagMat.color.multiplyScalar(1.5);
  const tagRing = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.66, ctx.low ? 24 : 40), tagMat);
  tagRing.renderOrder = 21;
  tag.add(tagRing);
  const tagSpin = new THREE.Group();
  tag.add(tagSpin);
  for (let i = 0; i < 4; i++) {
    const tk = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.045), tagMat);
    const a = (i * Math.PI) / 2;
    tk.position.set(Math.cos(a) * 0.74, Math.sin(a) * 0.74, 0);
    tk.rotation.z = a;
    tk.renderOrder = 21;
    tagSpin.add(tk);
  }
  const tagLabel = label(tag, 'PID 6660', 0, -0.98, 0, 0, 0.2, { color: '#ffb02a', font: FONT_MONO, wear: 0, bg: 'rgba(24,14,2,0.78)', border: '#ffb02a' });
  tagLabel.renderOrder = 22;
  (tagLabel.material as THREE.MeshBasicMaterial).depthTest = false;

  /* ---- reactor surge arcs ---- */
  const surgeArcMat = new THREE.LineBasicMaterial({ color: 0xffd9a0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
  surgeArcMat.color.multiplyScalar(2);
  const surgeArcs: THREE.Line[] = [];
  for (let i = 0; i < (ctx.low ? 8 : 12); i++) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(ARC_N * 3), 3).setUsage(THREE.DynamicDrawUsage));
    const l = new THREE.Line(g, surgeArcMat);
    l.frustumCulled = false;
    l.visible = false;
    l.renderOrder = 6;
    root.add(l);
    surgeArcs.push(l);
  }
  let arcNext = 0;
  // pulse timers (elapsed seconds, -1 = idle); they advance in update()
  let agitT = -1;
  let rackT = -1;
  let reacT = -1;
  const arcA = new THREE.Vector3();
  const arcB = new THREE.Vector3();

  const cA = new THREE.Color();
  const cB = new THREE.Color();
  const cCalm = new THREE.Color(0.1, 0.78, 1.0);
  const qT = new THREE.Quaternion();
  const qD = new THREE.Quaternion();
  const ax = new THREE.Vector3();
  const eul = new THREE.Euler();
  let celebrate = 0;
  let wavePhase = -1;
  const active = (): boolean => ctx.player().z < -40;

  const sector: Sector = {
    id: 3,
    group: root,
    prim,
    sec,
    hemiSky: new THREE.Color(),
    hemiGround: new THREE.Color(),
    hemiI: 1.6,
    fog: new THREE.Color(),
    dronePos: drone.pos,
    update(dt, t, st) {
      st0.st = st;
      // reactor surge envelope (ends early once the reactor is stable)
      let env = 0;
      if (reacT >= 0) {
        reacT += dt;
        if (reacT >= 2 || st.stable > 0) reacT = -1;
        else env = Math.min(1, reacT / 0.12) * (1 - ss(reacT, 0.9, 2)) * (0.8 + 0.2 * Math.sin(t * 40));
      }
      const s = ss(st.stable, 0.2, 0.75);
      const here = active();
      // core colour: nervous red/orange -> calm cyan
      const n = 0.5 + 0.5 * Math.sin(t * 7.3) * Math.sin(t * 3.1 + 1.3);
      const flick = 0.75 + 0.25 * Math.sin(t * 23) * Math.sin(t * 17.7) + (Math.random() < 0.06 ? 0.35 : 0);
      const flare = (st.stable > 0 && st.stable < 0.25 ? 1 + st.stable * 3 : 1) * (1 + 2.5 * env);
      cA.setRGB(1.0, lerp(0.07, 0.36, n), 0.03).multiplyScalar(flick * flare);
      cB.copy(cCalm).multiplyScalar(0.95 + 0.07 * Math.sin(t * 1.6));
      cA.lerp(cB, s);
      if (env > 0) {
        cA.multiplyScalar(1 + 0.3 * env);
        cA.g += 0.25 * env;
        cA.b += 0.08 * env;
      }
      coreMat.color.copy(cA).multiplyScalar(lerp(1.15, 1.3, s));
      shellMat.color.copy(cA).multiplyScalar(1.1);
      coreGlow.material.color.copy(cA);
      coreGlow.material.opacity = lerp(0.5 * flick, 0.6, s);
      coreGlow.scale.setScalar(lerp(6.5 + n * 1.5, 7.5, s) + 2.5 * env);
      beamMat.color.copy(cA);
      beamMat.opacity = lerp(0.2 + 0.5 * Math.random(), 0.5, s);
      const bw = lerp(0.6 + Math.random() * 1.4, 1, s);
      beam.scale.set(bw, 1, bw);
      const wob = (1 - s) * 0.09;
      core.scale.setScalar(1 + Math.sin(t * 9) * wob + 0.3 * env);
      core.rotation.y = t * 0.5;
      shell.rotation.set(t * 0.3, -t * 0.4, 0);
      ringMat.emissive.copy(cA).multiplyScalar(0.22);
      prim[0]!.color.copy(cA);
      prim[0]!.intensity = lerp(120 * flick, 110, s) + 50 * env;
      // surge arcs: jagged bolts from the core to random points around it
      for (const a of surgeArcs) a.visible = env > 0.02;
      if (env > 0.02 && t >= arcNext) {
        arcNext = t + 0.05;
        surgeArcs.forEach((arc) => {
          const pos = arc.geometry.attributes.position as THREE.BufferAttribute;
          const th = Math.random() * Math.PI * 2;
          const ph = (Math.random() - 0.35) * Math.PI;
          const r = 3.0 + Math.random() * 1.8;
          arcA.set(RX + Math.cos(th) * Math.cos(ph) * 0.9, CORE_Y + Math.sin(ph) * 0.9, RZ + Math.sin(th) * Math.cos(ph) * 0.9);
          arcB.set(RX + Math.cos(th) * Math.cos(ph) * r, Math.max(0.7, CORE_Y + Math.sin(ph) * r), RZ + Math.sin(th) * Math.cos(ph) * r);
          for (let i = 0; i < ARC_N; i++) {
            const f = i / (ARC_N - 1);
            const amp = Math.sin(f * Math.PI) * 0.5;
            pos.setXYZ(i, lerp(arcA.x, arcB.x, f) + (Math.random() - 0.5) * amp, lerp(arcA.y, arcB.y, f) + (Math.random() - 0.5) * amp, lerp(arcA.z, arcB.z, f) + (Math.random() - 0.5) * amp);
          }
          pos.needsUpdate = true;
        });
      }
      if (env > 0.05 && Math.random() < dt * (ctx.low ? 25 : 70) * env) {
        ctx.sparks.emit({ n: 2, x: RX, y: CORE_Y, z: RZ, sx: 0.5, sy: 0.5, sz: 0.5, vr: 3.5, life: 0.4, lifeR: 0.5, s0: 0.08, s1: 0.01, c0: [2.4, 1.7, 0.6], c1: [1.8, 0.4, 0.05], g: 5 });
      }
      // containment rings
      const s2 = ss(st.stable, 0.3, 1);
      for (let i = 0; i < 3; i++) {
        const q = ringQ[i]!;
        if (s2 < 1) {
          const jerk = Math.sin(t * (1.7 + i * 0.9)) > 0.75 ? 3 : 1;
          const speed = (1.5 + i * 0.8) * (1 + 0.8 * Math.sin(t * (1.3 + i))) * jerk * (1 - s2) * flare;
          ax.set(Math.sin(t * 0.9 + i * 2), Math.cos(t * 0.6 + i * 2.6), Math.sin(t * 0.4 + i * 4.1)).normalize();
          qD.setFromAxisAngle(ax, speed * dt);
          q.premultiply(qD).normalize();
        }
        eul.set(Math.PI / 2 + (i - 1) * 0.45, t * 0.45, 0, 'YXZ');
        qT.setFromEuler(eul);
        rings[i]!.quaternion.copy(q).slerp(qT, s2);
      }
      // shockwave (only while the effect animates)
      const wk = (st.stable - 0.42) / 0.5;
      if (wk > 0 && wk < 1 && st.stable < 1) {
        wave.visible = true;
        wave.scale.setScalar(lerp(1.2, 17, wk));
        waveMat.opacity = (1 - wk) * 0.85;
        wavePhase = wk;
      } else if (wavePhase >= 0) {
        wave.visible = false;
        wavePhase = -1;
      }
      // room ambience
      const alarm = 0.5 + 0.5 * Math.sin(t * 2.6);
      sector.hemiSky.setRGB(lerp(0.98, 0.82, s), lerp(0.66, 0.95, s), lerp(0.55, 1.0, s));
      sector.hemiGround.setRGB(lerp(0.42, 0.3, s), lerp(0.24, 0.38, s), lerp(0.2, 0.42, s));
      sector.hemiI = lerp(1.7 + 0.2 * alarm, 1.7, s);
      sector.fog.setRGB(lerp(0.1, 0.04, s), lerp(0.045, 0.08, s), lerp(0.035, 0.1, s));
      M.lamp3.color.setRGB(lerp(1.4, 1.5, s), lerp(0.7, 1.7, s), lerp(0.4, 1.8, s));
      M.neon3.color.setRGB(lerp(1.2 + 0.3 * alarm, 0.12, s), lerp(0.26, 1.1, s), lerp(0.05, 1.35, s));
      for (const sh of shafts) {
        const m = sh.material as THREE.MeshBasicMaterial;
        m.color.setRGB(lerp(1, 0.75, s), lerp(0.7, 0.95, s), lerp(0.5, 1, s));
        m.opacity = lerp(0.05, 0.065, s);
      }
      hz.mat.color.setRGB(lerp(1, 0.4, s), lerp(0.4, 0.85, s), lerp(0.2, 1, s));
      hz.mat.opacity = lerp(0.07, 0.045, s);
      driftHaze(hz.sprites, t);
      for (let i = 1; i < 3; i++) {
        prim[i]!.color.setRGB(1, lerp(0.74, 0.97, s), lerp(0.6, 1, s));
        prim[i]!.intensity = lerp(50, 80, s);
      }
      // overheating rack
      const cool = ss(st.miner, 0.1, 0.9);
      const heat = 1 - cool;
      const hp = 0.6 + 0.4 * Math.sin(t * 6) * Math.sin(t * 2.3);
      hotMat.opacity = 0.5 * heat * hp;
      hotPlane.visible = heat > 0.01;
      hotGlow.material.color.setRGB(lerp(0.2, 1, heat), lerp(1, 0.22, heat), lerp(0.45, 0.06, heat));
      hotGlow.material.opacity = lerp(0.22, 0.6 * hp, heat);
      sec[0]!.color.setRGB(lerp(0.2, 1, heat), lerp(1, 0.18, heat), lerp(0.45, 0.06, heat));
      sec[0]!.intensity = lerp(5, 16 * hp, heat);
      // rack surge pulse (ends early once the miner is down)
      let surge = 0;
      if (rackT >= 0) {
        rackT += dt;
        if (rackT >= 1.5 || st.miner > 0) rackT = -1;
        else surge = 1 - ss(rackT, 0.5, 1.5);
      }
      if (surge > 0) {
        hotMat.opacity += 0.45 * surge;
        hotGlow.material.opacity += 0.4 * surge;
        sec[0]!.intensity += 40 * surge;
        if (here) {
          let cnt = Math.floor((ctx.low ? 28 : 90) * surge * dt + Math.random());
          while (cnt-- > 0) ctx.sparks.emit({ n: 1, x: HOT.x - 0.45, y: 0.4 + Math.random() * 1.9, z: HOT.z, sz: 0.3, vx: -2.4, vr: 1.4, vy: 1.0, life: 0.55, lifeR: 0.6, s0: 0.06, s1: 0.01, c0: [2.4, 1.5, 0.4], c1: [1.8, 0.4, 0.05], g: 7 });
          cnt = Math.floor((ctx.low ? 9 : 22) * surge * dt + Math.random());
          while (cnt-- > 0) ctx.smoke.emit({ n: 1, x: HOT.x - 0.3, y: 1.2 + Math.random() * 1.2, z: HOT.z, sz: 0.35, vx: -0.7, vy: 1.1, vr: 0.4, life: 1.8, lifeR: 1.2, s0: 0.35, s1: 1.7, c0: [0.3, 0.27, 0.26], c1: [0.2, 0.2, 0.21], a: 0.5, drag: 0.5 });
        }
      }
      leds.health[0] = 0.86;
      leds.health[1] = cool;
      leds.update(dt, t);
      if (here && heat > 0.02 && Math.random() < dt * (ctx.low ? 9 : 26) * heat) {
        ctx.smoke.emit({ n: 1, x: HOT.x - 0.1, y: 2.3, z: HOT.z, sx: 0.3, sz: 0.3, vx: -0.25, vy: 0.9, vr: 0.2, life: 2.2, lifeR: 1.6, s0: 0.35, s1: 1.7, c0: [0.34, 0.3, 0.29], c1: [0.2, 0.2, 0.21], a: 0.42 * heat, drag: 0.35 });
        if (Math.random() < 0.25) ctx.sparks.emit({ n: 1, x: HOT.x - 0.5, y: 0.4 + Math.random() * 1.7, z: HOT.z, sz: 0.3, vx: -1.2, vr: 0.8, vy: 0.6, life: 0.4, lifeR: 0.4, s0: 0.05, s1: 0.01, c0: [2.2, 1.2, 0.3], g: 6 });
      }
      // backup pillar
      for (let i = 0; i < cols.length; i++) {
        const h = ss(st.backup, i * 0.14, i * 0.14 + 0.56) * 3.9;
        const c = cols[i]!;
        c.visible = h > 0.01;
        c.scale.y = Math.max(0.001, h);
        colGlow[i]!.position.y = 0.6 + h;
        colGlow[i]!.material.opacity = h > 0.01 ? 0.75 : 0;
      }
      const bk = ss(st.backup, 0, 0.9);
      dataMat.color.setRGB(0.1, 0.42 + 0.1 * Math.sin(t * 2.2), 1.35);
      backupStatus.color.setRGB(lerp(1.4, 0.12, bk), lerp(0.12, 0.5, bk), lerp(0.08, 1.4, bk));
      sec[1]!.intensity = 36 * bk;
      const pct = Math.round(lerp(100, 12, ss(st.disk, 0.1, 0.9)));
      if (pct !== diskPct) {
        diskPct = pct;
        diskScreen.redraw(t);
      }
      // drone + wreck
      let ag = 0;
      if (agitT >= 0) {
        agitT += dt;
        if (agitT >= 3 || st.drone > 0) agitT = -1;
        else ag = Math.min(1, agitT / 0.15) * (1 - ss(agitT, 2.2, 3));
      }
      drone.agit = ag;
      drone.update(dt, t, st.drone, ctx.player());
      // target marker follows the drone until it goes down
      const tvis = ss(st.tagged, 0, 0.3) * (1 - ss(st.drone, 0, 0.04));
      tag.visible = tvis > 0.01;
      if (tag.visible) {
        const pl = ctx.player();
        const d = pl.distanceTo(drone.pos);
        tag.position.copy(drone.pos);
        tag.lookAt(pl);
        tag.scale.setScalar(lerp(3, 1, ss(st.tagged, 0, 0.7)) * Math.min(1.9, Math.max(0.9, d / 6)));
        tagSpin.rotation.z = t * 1.4;
        tagMat.opacity = tvis * (0.8 + 0.2 * Math.sin(t * 8));
        (tagLabel.material as THREE.MeshBasicMaterial).opacity = tvis;
      }
      const dp = st.drone;
      sec[3]!.intensity = dp >= DRONE_IMPACT ? 4 * (0.6 + 0.4 * Math.sin(t * 11)) + (dp < 1 ? (1 - (dp - DRONE_IMPACT) / (1 - DRONE_IMPACT)) * 60 : 0) : 0;
      if (here && dp >= DRONE_IMPACT && Math.random() < dt * (ctx.low ? 3 : 8)) {
        ctx.smoke.emit({ n: 1, x: DRONE_CRASH.x, y: 0.35, z: DRONE_CRASH.z, sx: 0.15, sz: 0.15, vy: 0.8, vr: 0.15, life: 2.5, lifeR: 1.5, s0: 0.25, s1: 1.3, c0: [0.22, 0.21, 0.21], c1: [0.14, 0.14, 0.15], a: 0.4, drag: 0.3 });
      }
      // celebration
      if (celebrate > 0) {
        celebrate -= dt;
        const rate = (ctx.low ? 22 : 80) * Math.min(1, celebrate / 1.5);
        let cnt = Math.floor(rate * dt + Math.random());
        while (cnt-- > 0) {
          const a = Math.random() * Math.PI * 2;
          const r = 1.5 + Math.random() * 8;
          const k = Math.random();
          ctx.sparks.emit({ n: 1, x: RX + Math.cos(a) * r, y: 0.1 + Math.random() * 0.6, z: RZ + Math.sin(a) * r, vy: 1.3 + Math.random() * 1.6, vr: 0.25, life: 2.6, lifeR: 2.2, s0: 0.09, s1: 0.02, c0: k < 0.5 ? [0.5, 2.0, 2.3] : k < 0.8 ? [2.2, 2.2, 2.2] : [2.3, 1.7, 0.5], g: -0.15 });
        }
      }
    },
    onFx(id: FxId, prev, p, dt) {
      const n = (k: number): number => (ctx.low ? Math.ceil(k / 3) : k);
      if (id === 'S3_DRONE_DOWN') {
        if (p < DRONE_IMPACT && Math.random() < dt * 30) {
          ctx.sparks.emit({ n: n(5), x: drone.pos.x, y: drone.pos.y, z: drone.pos.z, vr: 2.2, life: 0.4, lifeR: 0.6, s0: 0.07, s1: 0.01, c0: [2.3, 1.5, 0.5], c1: [1.6, 0.3, 0.05], g: 8 });
          if (Math.random() < 0.5) ctx.smoke.emit({ n: 1, x: drone.pos.x, y: drone.pos.y, z: drone.pos.z, vr: 0.3, vy: 0.4, life: 1.2, lifeR: 0.8, s0: 0.25, s1: 0.9, c0: [0.25, 0.24, 0.24], a: 0.4, drag: 0.5 });
        }
        if (crossed(prev, p, 0.02)) ctx.sound('spark');
        if (crossed(prev, p, DRONE_IMPACT)) {
          ctx.sound('explosion');
          ctx.sparks.emit({ n: n(140), x: DRONE_CRASH.x, y: 0.3, z: DRONE_CRASH.z, vr: 4.5, vy: 3.5, life: 0.6, lifeR: 1.2, s0: 0.1, s1: 0.01, c0: [2.4, 1.8, 0.7], c1: [1.8, 0.35, 0.05], g: 9 });
          ctx.sparks.emit({ n: n(10), x: DRONE_CRASH.x, y: 0.5, z: DRONE_CRASH.z, sx: 0.3, sz: 0.3, vr: 0.6, vy: 0.8, life: 0.35, lifeR: 0.25, s0: 1.2, s1: 2.6, c0: [2.2, 1.3, 0.4], c1: [0.8, 0.15, 0.02], a: 0.55 });
          ctx.smoke.emit({ n: n(26), x: DRONE_CRASH.x, y: 0.4, z: DRONE_CRASH.z, sx: 0.4, sz: 0.4, vr: 0.9, vy: 1.3, life: 2.2, lifeR: 2, s0: 0.5, s1: 2.4, c0: [0.2, 0.19, 0.19], c1: [0.12, 0.12, 0.13], a: 0.5, drag: 0.6 });
        }
      } else if (id === 'S3_DRONE_TAGGED') {
        if (crossed(prev, p, 0.7)) {
          ctx.sound('spark');
          ctx.sparks.emit({ n: n(16), x: drone.pos.x, y: drone.pos.y, z: drone.pos.z, vr: 1.4, life: 0.4, lifeR: 0.4, s0: 0.05, s1: 0.01, c0: [2.3, 1.5, 0.3], c1: [1.6, 0.6, 0.05] });
        }
      } else if (id === 'S3_DISK_FREED') {
        if (crossed(prev, p, 0.12)) ctx.sound('spark');
        if (crossed(prev, p, 0.9)) ctx.sparks.emit({ n: n(18), x: -9.1, y: 1.5, z: -57, sz: 0.6, sy: 0.15, vr: 0.8, vx: 0.8, life: 0.6, lifeR: 0.6, s0: 0.05, s1: 0.01, c0: [0.5, 2.2, 0.8], c1: [0.1, 1.0, 0.4], g: 1 });
      } else if (id === 'S3_MINER_DOWN') {
        if (crossed(prev, p, 0.02)) {
          ctx.sound('spark');
          ctx.smoke.emit({ n: n(18), x: HOT.x - 0.5, y: 1.2, z: HOT.z, sy: 1, sz: 0.4, vx: -0.9, vr: 0.4, life: 1.6, lifeR: 1.2, s0: 0.3, s1: 1.4, c0: [0.8, 0.86, 0.9], a: 0.3, drag: 0.8 });
        }
      } else if (id === 'S3_BACKUP_RESTORED') {
        if (Math.random() < dt * 40) {
          const z = COLS[Math.floor(Math.random() * COLS.length)]!;
          ctx.sparks.emit({ n: 1, x: -10.1, y: 0.6, z, sx: 0.3, sz: 0.3, vy: 1.8, vr: 0.3, life: 1.2, lifeR: 1, s0: 0.07, s1: 0.01, c0: [0.4, 0.9, 2.4] });
        }
      } else if (id === 'S3_REACTOR_STABLE') {
        if (crossed(prev, p, 0.42)) {
          celebrate = 8;
          ctx.sound('spark');
          ctx.sparks.emit({ n: n(160), x: RX, y: CORE_Y, z: RZ, vr: 5, life: 0.8, lifeR: 1.4, s0: 0.1, s1: 0.01, c0: [0.8, 2.2, 2.4], c1: [0.1, 0.6, 1.8], drag: 1.2 });
        }
        if (p < 0.42 && Math.random() < dt * 40) {
          ctx.sparks.emit({ n: n(3), x: RX, y: CORE_Y, z: RZ, sx: 1, sy: 1, sz: 1, vr: 2.5, life: 0.3, lifeR: 0.4, s0: 0.08, s1: 0.01, c0: [2.4, 1.4, 0.4], g: 3 });
        }
      }
    },
    pulse(pid: PulseId) {
      const n = (k: number): number => (ctx.low ? Math.ceil(k / 3) : k);
      if (pid === 'S3_DRONE_AGITATED') {
        agitT = 0;
        ctx.sound('spark');
        ctx.sparks.emit({ n: n(30), x: drone.pos.x, y: drone.pos.y, z: drone.pos.z, vr: 2.2, life: 0.4, lifeR: 0.5, s0: 0.07, s1: 0.01, c0: [2.4, 0.9, 0.3], c1: [1.8, 0.2, 0.05], g: 4 });
      } else if (pid === 'S3_RACK_SURGE') {
        rackT = 0;
        ctx.sound('spark');
        ctx.sparks.emit({ n: n(70), x: HOT.x - 0.45, y: 1.3, z: HOT.z, sy: 0.9, sz: 0.3, vx: -3, vr: 2, vy: 1, life: 0.6, lifeR: 0.7, s0: 0.07, s1: 0.01, c0: [2.4, 1.6, 0.4], c1: [1.8, 0.4, 0.05], g: 7 });
        ctx.smoke.emit({ n: n(14), x: HOT.x - 0.3, y: 1.6, z: HOT.z, sy: 0.8, sz: 0.4, vx: -0.9, vy: 1.2, vr: 0.4, life: 2, lifeR: 1.2, s0: 0.4, s1: 1.8, c0: [0.3, 0.27, 0.26], c1: [0.2, 0.2, 0.21], a: 0.5, drag: 0.5 });
      } else if (pid === 'S3_REACTOR_SURGE') {
        reacT = 0;
        ctx.sound('spark');
        ctx.sparks.emit({ n: n(60), x: RX, y: CORE_Y, z: RZ, vr: 4.5, life: 0.6, lifeR: 0.8, s0: 0.09, s1: 0.01, c0: [2.4, 1.8, 0.7], c1: [1.8, 0.4, 0.05], g: 4 });
      }
    },
    reset() {
      celebrate = 0;
      wave.visible = false;
      wavePhase = -1;
      resetRings();
      drone.reset();
    },
  };
  return sector;
}
