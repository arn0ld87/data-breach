import * as THREE from 'three';
import { brandSign } from './brand';
import type { FxId, PulseId } from './api';
import { Batch, clamp01, crossed, glow, label, lerp, lightDef, proxy, scanlines, Screen, solid, ss, type Ctx, type FxState, type Sector } from './build';
import { C1, C2, DOOR_H, DOOR_W, H2, HC, itemById, S2, SHUTTER_Z, TERMINALS } from './layout';
import { beacon, ceilingLamp, corridor, crateStack, doorFrame, driftHaze, haze, room, stencil, terminalConsole, terminalScreen } from './props';
import { FONT_MONO, rng, type G2D } from './textures';

const VAULT = { x: 7.42, y: 1.9, z: -32, r: 1.45 };
const SEG_N = 5;
const SEG_H = DOOR_H / SEG_N;

function noiseScreen(seed: number, text: string): Screen {
  const r = rng(seed);
  return new Screen(160, 100, 7, (g: G2D, w: number, h: number, _t: number, frame: number) => {
    g.fillStyle = '#080b10';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 170; i++) {
      const v = Math.floor(40 + r() * 170);
      g.fillStyle = `rgba(${v},${v},${Math.min(255, v + 25)},${0.15 + r() * 0.5})`;
      g.fillRect(r() * w, r() * h, 2 + r() * 14, 1 + r() * 2);
    }
    const by = (frame * 9 + seed * 13) % (h + 30) - 15;
    g.fillStyle = 'rgba(200,220,255,0.18)';
    g.fillRect(0, by, w, 12);
    if (frame % 11 < 8) {
      g.fillStyle = 'rgba(0,0,0,0.6)';
      g.fillRect(w / 2 - 58, h / 2 - 13, 116, 26);
      g.fillStyle = seed % 2 ? '#ff4a3a' : '#ffb02a';
      g.font = `bold 15px ${FONT_MONO}`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(text, w / 2 + (r() < 0.2 ? 3 : 0), h / 2);
    }
    g.fillStyle = '#9fb4c8';
    g.font = `9px ${FONT_MONO}`;
    g.textAlign = 'left';
    g.fillText(`CAM ${String(seed).padStart(2, '0')}`, 5, 9);
    scanlines(g, w, h, 0.22);
  });
}

export function buildSector2(ctx: Ctx): Sector {
  const { b, M } = ctx;
  const root = ctx.root;
  const st0 = { st: null as FxState | null };
  const gapDef = { x0: -DOOR_W / 2, x1: DOOR_W / 2, h: DOOR_H };

  room(ctx, S2, H2, M.wall2, M.floor2, M.ceil, { N: gapDef, S: gapDef, skipE: true });
  corridor(ctx, C1, HC, M.wall2, M.floor2, M.ceil, M.neonCyan);
  corridor(ctx, C2, HC, M.wall3, M.floor2, M.ceil, M.neonAmber);
  doorFrame(ctx, S2.maxZ, -1, DOOR_W);
  stencil(ctx, '01 STORAGE BAY', 0, 4.08, S2.maxZ - 0.012, Math.PI, 0.45);

  /* ---- east wall with vault hole ---- */
  const hz0 = -33.6;
  const hz1 = -30.4;
  b.box(M.wall2, 0.4, H2, hz0 - (S2.minZ - 0.4), 8.2, H2 / 2, (hz0 + S2.minZ - 0.4) / 2);
  b.box(M.wall2, 0.4, H2, S2.maxZ + 0.4 - hz1, 8.2, H2 / 2, (hz1 + S2.maxZ + 0.4) / 2);
  b.box(M.wall2, 0.4, H2 - 3.5, hz1 - hz0, 8.2, (H2 + 3.5) / 2, -32);
  b.box(M.wall2, 0.4, 0.3, hz1 - hz0, 8.2, 0.15, -32);
  solid(ctx, 8, 8.4, S2.minZ - 0.4, S2.maxZ + 0.4);

  /* ---- shell dressing ---- */
  for (const s of [-1, 1]) {
    b.box(M.trim, 0.08, 0.4, 16, s * 7.96, 0.2, -32);
    b.box(M.neonMagenta, 0.05, 0.07, 16, s * 7.93, 4.3, -32);
    b.box(M.trim, 0.1, 0.25, 16, s * 7.95, 4.5, -32);
    b.box(M.dark, 0.7, 0.08, 15.6, s * 5.6, 4.5, -32);
    b.cyl(M.rubber, 0.06, 0.06, 15.6, s * 5.6 - 0.15, 4.6, -32, 6, Math.PI / 2);
    b.cyl(M.pipeBlue, 0.05, 0.05, 15.6, s * 5.6 + 0.12, 4.59, -32, 6, Math.PI / 2);
    for (let z = -25.5; z > -40; z -= 3.5) b.box(M.steel, 0.05, 0.5, 0.05, s * 5.6, 4.78, z);
  }
  for (const z of [-27.6, -35.4]) b.box(M.trim, 16, 0.35, 0.3, 0, H2 - 0.17, z);
  for (const z of [-24.04, -39.96]) {
    b.box(M.trim, 5.8, 0.4, 0.08, -5.1, 0.2, z);
    b.box(M.trim, 5.8, 0.4, 0.08, 5.1, 0.2, z);
  }
  stencil(ctx, '02 SECURITY HUB', -4.6, 3.3, S2.maxZ - 0.012, Math.PI, 0.42);

  const shafts: THREE.Mesh[] = [];
  for (const [x, z] of [
    [-4.2, -27.6],
    [4.2, -27.6],
    [-4.2, -35.4],
    [4.2, -35.4],
  ] as const) {
    const s = ceilingLamp(ctx, M.lamp2, x, H2, z, 1.5, 0.7, 0xe6d6ff, ctx.low ? 0 : 4.2);
    if (s) shafts.push(s);
  }
  const hz = haze(ctx, S2, H2, 0x9a6cff, 6, 102);

  /* ---- monitor ring ---- */
  const RC = { x: 0, z: -31.5 };
  const screens = [noiseScreen(1, 'NO SIGNAL'), noiseScreen(4, 'SIGNAL LOST'), noiseScreen(7, 'ERR 0x09')];
  for (const s of screens) ctx.screens.push(s);
  b.cyl(M.steel, 0.2, 0.26, 0.5, RC.x, 4.75, RC.z, 10);
  b.cyl(M.dark, 0.5, 0.5, 0.18, RC.x, 4.5, RC.z, 12);
  b.cyl(M.neonMagenta, 0.3, 0.3, 0.03, RC.x, 4.4, RC.z, 12);
  {
    const torus = new THREE.TorusGeometry(2.0, 0.06, 6, 16);
    torus.rotateX(Math.PI / 2);
    torus.translate(RC.x, 4.5, RC.z);
    b.add(M.steel, torus);
  }
  const plane = new THREE.Matrix4();
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4 + Math.PI / 8;
    const sx = Math.sin(a);
    const cz = Math.cos(a);
    b.box(M.steel, 0.07, 0.07, 2.0, RC.x + sx * 1.0, 4.5, RC.z + cz * 1.0, a);
    const mx = RC.x + sx * 2.05;
    const mz = RC.z + cz * 2.05;
    b.box(M.steel, 0.07, 0.3, 0.07, mx - sx * 0.05, 4.36, mz - cz * 0.05);
    b.box(M.dark, 1.26, 0.82, 0.1, mx, 3.85, mz, a, 0.42);
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.42, a, 0, 'YXZ'));
    const off = new THREE.Vector3(0, 0, 0.056).applyQuaternion(q);
    plane.compose(new THREE.Vector3(mx + off.x, 3.85 + off.y, mz + off.z), q, new THREE.Vector3(1, 1, 1));
    b.add(screens[i % 3]!.mat, new THREE.PlaneGeometry(1.12, 0.68), plane);
  }
  label(root, 'SECURITY', RC.x, 0.012, RC.z + 0.4, 0, 0.5, { color: '#d04bd0', rx: -Math.PI / 2, wear: 0.5, opacity: 0.7 });
  {
    const ring = new THREE.RingGeometry(2.3, 2.42, 40);
    ring.rotateX(-Math.PI / 2);
    ring.translate(RC.x, 0.012, RC.z);
    b.add(M.neonMagenta, ring);
  }

  /* ---- terminal ---- */
  const term = TERMINALS[2];
  terminalConsole(ctx, itemById('s2-terminal'), term.x, term.z, 0, terminalScreen('SECURITY HUB', () => (st0.st?.shutters ?? 0) >= 1));

  /* ---- lockers + laser grid (west wall) ---- */
  for (let i = 0; i < 10; i++) {
    const z = -27.5 - i * 1.0;
    b.box(M.gun, 0.6, 2.3, 0.98, -7.7, 1.15, z);
    b.box(M.locker, 0.02, 2.2, 0.9, -7.39, 1.15, z);
    b.box(M.neonRed, 0.012, 0.05, 0.1, -7.375, 1.3, z + 0.3);
  }
  b.box(M.trim, 0.66, 0.1, 10.1, -7.7, 2.35, -32);
  brandSign(root, 'domain', 7.985, 3.5, -28.5, -Math.PI / 2, 0.5, { plate: true });
  brandSign(root, 'mark', 1.985, 2.35, -43, -Math.PI / 2, 0.42);
  label(root, 'MANAGED BY ALEX-SCHNEIDER.DEV', 1.985, 1.95, -43, -Math.PI / 2, 0.11, { color: '#ece7da', wear: 0.15 });
  label(root, 'WAFFENKAMMER — GESPERRT', -7.985, 2.85, -32, Math.PI / 2, 0.24, { color: '#ff5a45', wear: 0.4 });
  for (const z of [-26.9, -37.1]) {
    b.box(M.dark, 0.14, 2.6, 0.14, -6.95, 1.3, z);
    b.box(M.neonRed, 0.05, 2.3, 0.05, -6.95, 1.3, z + (z > -30 ? -0.08 : 0.08));
  }
  solid(ctx, -8, -6.8, -37.2, -26.8);
  const laserMat = new THREE.MeshBasicMaterial({ color: 0xff2a1a, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false });
  laserMat.color.multiplyScalar(1.6);
  const lasers = new THREE.Group();
  root.add(lasers);
  {
    const lb = new Batch();
    for (let i = 0; i < 7; i++) lb.box(laserMat, 0.022, 0.022, 10.1, -6.95, 0.32 + i * 0.33, -32);
    lb.build(lasers);
  }
  const doorLasers = new THREE.Group();
  root.add(doorLasers);
  {
    const lb = new Batch();
    for (let i = 0; i < 6; i++) lb.box(laserMat, 0.02, DOOR_H, 0.02, -1.25 + i * 0.5, DOOR_H / 2, -39.87);
    lb.build(doorLasers);
  }

  /* ---- security desk + clutter ---- */
  b.box(M.console, 2.6, 0.95, 0.9, 4.7, 0.475, -37.2);
  b.box(M.steel, 2.8, 0.06, 1.0, 4.7, 0.98, -37.2);
  b.box(M.neonMagenta, 2.6, 0.03, 0.03, 4.7, 0.6, -36.74);
  for (const dx of [-0.6, 0.6]) {
    b.box(M.trim, 0.9, 0.6, 0.08, 4.7 + dx, 1.42, -37.4, 0, -0.12);
    const pm = new THREE.Matrix4().compose(new THREE.Vector3(4.7 + dx, 1.42, -37.355), new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.12, 0, 0)), new THREE.Vector3(1, 1, 1));
    b.add(screens[dx < 0 ? 0 : 2]!.mat, new THREE.PlaneGeometry(0.8, 0.5), pm);
  }
  solid(ctx, 3.3, 6.1, -37.75, -36.7);
  crateStack(ctx, 5.4, -25.3, 311, 2);

  /* ---- data vault (east wall) ---- */
  {
    const shape = new THREE.Shape();
    shape.moveTo(-2, 0);
    shape.lineTo(2, 0);
    shape.lineTo(2, 4);
    shape.lineTo(-2, 4);
    shape.closePath();
    const hole = new THREE.Path();
    hole.absarc(0, VAULT.y, VAULT.r + 0.03, 0, Math.PI * 2, true);
    shape.holes.push(hole);
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.5, bevelEnabled: false, curveSegments: 14 });
    b.add(M.trim, geo, new THREE.Matrix4().makeRotationY(-Math.PI / 2).setPosition(8, 0, VAULT.z));
  }
  b.box(M.hazard, 0.06, 0.25, 4.0, 7.47, 0.125, VAULT.z);
  b.box(M.steel, 0.12, 0.3, 4.2, 7.46, 4.1, VAULT.z);
  // rail the door rolls along + low step that keeps the player clear of it
  b.box(M.trim, 0.8, 0.12, 7.6, 7.1, 0.06, -30.4);
  b.box(M.hazard, 0.06, 0.125, 7.6, 6.69, 0.0625, -30.4);
  b.box(M.steel, 0.16, 0.14, 3.6, 7.35, 3.5, -28.2);
  solid(ctx, 6.7, 8, -34.2, -26.6);
  stencil(ctx, 'DATEN-TRESOR', 7.985, 4.55, VAULT.z, -Math.PI / 2, 0.36);
  // chamber
  b.box(M.dark, 0.2, 3.6, 3.6, 10.7, 1.9, VAULT.z);
  b.box(M.dark, 2.4, 0.2, 3.6, 9.5, 0.2, VAULT.z);
  b.box(M.dark, 2.4, 0.2, 3.6, 9.5, 3.6, VAULT.z);
  b.box(M.dark, 2.4, 3.6, 0.2, 9.5, 1.9, hz0 - 0.1);
  b.box(M.dark, 2.4, 3.6, 0.2, 9.5, 1.9, hz1 + 0.1);
  for (const z of [hz0 + 0.05, hz1 - 0.05]) for (const y of [0.9, 1.9, 2.9]) b.box(M.neonCyan, 2.0, 0.04, 0.04, 9.5, y, z);
  b.cyl(M.steel, 0.35, 0.5, 0.9, 9.4, 0.75, VAULT.z, 10);
  const coreMat = new THREE.MeshBasicMaterial({ color: 0x35e6ff });
  const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.5, 0), coreMat);
  core.position.set(9.4, 1.95, VAULT.z);
  const coreRing = new THREE.Mesh(new THREE.TorusGeometry(0.8, 0.03, 6, 20), coreMat);
  coreRing.position.copy(core.position);
  root.add(core, coreRing);
  const coreGlow = glow(root, ctx.T, 0x35e6ff, 3.2, 9.2, 1.95, VAULT.z, 0);
  // door
  const door = new THREE.Group();
  door.position.set(VAULT.x, VAULT.y, VAULT.z);
  root.add(door);
  const wheel = new THREE.Group();
  wheel.position.set(-0.3, 0, 0);
  door.add(wheel);
  {
    const db = new Batch();
    db.cyl(M.steel, VAULT.r, VAULT.r, 0.36, 0, 0, 0, 24, 0, Math.PI / 2);
    db.cyl(M.gun, 1.2, 1.2, 0.06, -0.2, 0, 0, 24, 0, Math.PI / 2);
    db.cyl(M.metal, 0.75, 0.75, 0.06, -0.24, 0, 0, 20, 0, Math.PI / 2);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      db.cyl(M.metal, 0.08, 0.08, 0.12, -0.2, Math.cos(a) * 1.3, Math.sin(a) * 1.3, 6, 0, Math.PI / 2);
    }
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.4;
      db.box(M.hazard, 0.05, 0.22, 0.5, -0.2, Math.cos(a) * 0.98, Math.sin(a) * 0.98, 0, -a);
    }
    db.build(door);
    const wb = new Batch();
    const tor = new THREE.TorusGeometry(0.5, 0.045, 6, 18);
    tor.rotateY(Math.PI / 2);
    wb.add(M.metal, tor);
    for (let i = 0; i < 3; i++) wb.box(M.metal, 0.05, 1.0, 0.07, 0, 0, 0, 0, (i * Math.PI) / 3);
    wb.cyl(M.dark, 0.14, 0.14, 0.14, 0, 0, 0, 10, 0, Math.PI / 2);
    wb.build(wheel);
  }
  const sockets: THREE.MeshBasicMaterial[] = [];
  const socketGlow: THREE.Sprite[] = [];
  for (let i = 0; i < 3; i++) {
    const z = VAULT.z - 0.7 + i * 0.7;
    b.cyl(M.dark, 0.22, 0.22, 0.06, 7.48, 3.68, z, 6, 0, Math.PI / 2);
    const m = new THREE.MeshBasicMaterial({ color: 0x10181c });
    const s = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.05, 6), m);
    s.rotation.z = Math.PI / 2;
    s.position.set(7.44, 3.68, z);
    root.add(s);
    sockets.push(m);
    socketGlow.push(glow(root, ctx.T, 0x35e6ff, 0.9, 7.38, 3.68, z, 0));
  }
  proxy(ctx, itemById('s2-vault'), 6.6, 0, -34.0, 8.0, 4.0, -30.0);

  /* ---- blast shutters ---- */
  doorFrame(ctx, S2.minZ, 1, DOOR_W);
  stencil(ctx, '03 CORE REACTOR', 0, 4.1, S2.minZ + 0.012, 0, 0.62);
  b.box(M.dark, 1.5, 0.2, 0.1, 0, 3.66, S2.minZ + 0.06);
  b.box(M.status2, 1.3, 0.11, 0.05, 0, 3.66, S2.minZ + 0.12);
  const segGeo = new THREE.BoxGeometry(DOOR_W, SEG_H, 0.22);
  const segs: THREE.Mesh[] = [];
  for (let i = 0; i < SEG_N; i++) {
    const m = new THREE.Mesh(segGeo, M.shutter);
    m.position.set(0, SEG_H * (i + 0.5), SHUTTER_Z);
    root.add(m);
    segs.push(m);
  }
  const shutCol = solid(ctx, -DOOR_W / 2, DOOR_W / 2, S2.minZ - 0.4, S2.minZ);
  const shutProxy = proxy(ctx, itemById('s2-shutters'), -1.9, 0, S2.minZ - 0.4, 1.9, 3.5, S2.minZ + 0.15);
  b.box(M.gun, 0.44, 0.6, 0.1, 2.45, 1.4, S2.minZ + 0.05);
  b.box(M.status2, 0.3, 0.3, 0.03, 2.45, 1.48, S2.minZ + 0.11);
  b.box(M.hazard, 0.3, 0.1, 0.03, 2.45, 1.2, S2.minZ + 0.11);
  proxy(ctx, itemById('s2-shutters'), 2.15, 0.95, S2.minZ - 0.2, 2.75, 1.85, S2.minZ + 0.2);
  // script status display above the panel: LOCKED (red) -> ARMED (amber) -> OPEN (green)
  let scriptMode = -1;
  const scriptScreen = new Screen(128, 40, 4, (g: G2D, w: number, h: number) => {
    const st = st0.st;
    const mode = !st ? 0 : st.shutters >= 0.7 ? 2 : st.script >= 0.5 ? 1 : 0;
    const dark = ['#2a0a08', '#2a1c06', '#08240f'][mode]!;
    const col = ['#ff3a2a', '#ffb02a', '#3dff7a'][mode]!;
    g.fillStyle = dark;
    g.fillRect(0, 0, w, h);
    g.strokeStyle = col;
    g.lineWidth = 3;
    g.strokeRect(2, 2, w - 4, h - 4);
    g.fillStyle = col;
    g.font = `bold 24px ${FONT_MONO}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(['LOCKED', 'ARMED', 'OPEN'][mode]!, w / 2, h / 2 + 1);
    scanlines(g, w, h, 0.18);
  });
  ctx.screens.push(scriptScreen);
  b.box(M.gun, 0.62, 0.26, 0.08, 2.45, 1.93, S2.minZ + 0.04);
  b.box(M.steel, 0.04, 0.24, 0.04, 2.45, 1.78, S2.minZ + 0.04);
  const scriptMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 0.175), scriptScreen.mat);
  scriptMesh.position.set(2.45, 1.93, S2.minZ + 0.085);
  root.add(scriptMesh);
  const scriptGlow = glow(root, ctx.T, 0xff3a2a, 0.9, 2.45, 1.93, S2.minZ + 0.15, 0.35);
  label(root, 'SCRIPT', 2.45, 2.12, S2.minZ + 0.085, 0, 0.06, { color: '#9fb4c8', wear: 0 });
  const beacons = [beacon(ctx, 0xffa01a, -2.9, 4.9, -38.9, 2.6), beacon(ctx, 0xffa01a, 2.9, 4.9, -38.9, 2.6)];

  /* ---- lights ---- */
  const prim = [lightDef(0, 3.1, -31.5, 0xdfe8ff, 46, 20), lightDef(-4.2, 4.3, -27.6, 0xf2d6ff, 26, 16), lightDef(4.2, 4.3, -35.4, 0xd6e4ff, 26, 16), lightDef(0, 3.5, -38.3, 0xffa01a, 16, 10)];
  const sec = [lightDef(6.5, 2.2, VAULT.z, 0x35e6ff, 0, 9), lightDef(term.x, 1.9, term.z + 0.8, 0x35e6ff, 5, 6), lightDef(-6.3, 1.3, -32, 0xff2a1a, 6, 6), lightDef(-4.2, 4.3, -35.4, 0xe6d6ff, 22, 14)];

  const cAmber = new THREE.Color(0xffa01a);
  const cGreen = new THREE.Color(0x35ff78);
  const tmp = new THREE.Color();
  const cRedS = new THREE.Color(0xff3a2a);
  const cCyanS = new THREE.Color(0x35e6ff);
  // vault "denied" pulse: sockets flash red twice + door shudder over 0.8 s (-1 = idle)
  let denyT = -1;
  const frag = (st: FxState, i: number): number => (i === 0 ? st.frag1 : i === 1 ? st.frag2 : st.frag3);

  const sector: Sector = {
    id: 2,
    group: root,
    prim,
    sec,
    hemiSky: new THREE.Color(0.8, 0.83, 1.0),
    hemiGround: new THREE.Color(0.34, 0.3, 0.4),
    hemiI: 1.35,
    fog: new THREE.Color(0.055, 0.05, 0.09),
    update(dt, t, st) {
      void dt;
      st0.st = st;
      driftHaze(hz.sprites, t);
      // lasers
      lasers.position.y = Math.sin(t * 0.9) * 0.13;
      const lf = 0.65 + 0.2 * Math.sin(t * 13) + (Math.random() < 0.04 ? -0.4 : 0);
      laserMat.opacity = lf;
      doorLasers.visible = st.shutters < 0.12;
      doorLasers.position.x = Math.sin(t * 1.3) * 0.12;
      // vault denied pulse (ends early once the vault opens)
      let vflash = false;
      let shudder = 0;
      if (denyT >= 0) {
        denyT += dt;
        if (denyT >= 0.8 || st.vault > 0) denyT = -1;
        else {
          vflash = denyT % 0.4 < 0.25;
          shudder = 1 - denyT / 0.8;
        }
      }
      // vault sockets
      let fsum = 0;
      for (let i = 0; i < 3; i++) {
        const f = frag(st, i);
        fsum += f;
        const k = ss(f, 0, 0.5) * (f < 1 ? 0.75 + 0.25 * Math.sin(t * 30) : 1);
        sockets[i]!.color.setRGB(lerp(0.06, 0.15, k), lerp(0.09, 1.25, k), lerp(0.11, 1.5, k));
        socketGlow[i]!.material.opacity = k * 0.45;
        socketGlow[i]!.material.color.copy(cCyanS);
        if (vflash) {
          sockets[i]!.color.setRGB(1.7, 0.1, 0.07);
          socketGlow[i]!.material.color.copy(cRedS);
          socketGlow[i]!.material.opacity = 0.75;
        }
      }
      // vault door: spin wheel, pull out, roll aside
      const vp = st.vault;
      wheel.rotation.x = ss(vp, 0, 0.3) * Math.PI * 2.5;
      const out = ss(vp, 0.25, 0.42);
      const roll = ss(vp, 0.42, 1) * 3.35;
      door.position.set(VAULT.x - out * 0.42, VAULT.y, VAULT.z + roll);
      door.rotation.x = roll / VAULT.r;
      const open = ss(vp, 0.42, 0.9);
      core.rotation.y = t * 0.9;
      core.rotation.x = t * 0.4;
      core.position.y = 1.95 + Math.sin(t * 1.4) * 0.07;
      coreRing.rotation.set(Math.PI / 2 + Math.sin(t * 0.7) * 0.4, t * 0.6, 0);
      const pulse = 0.85 + 0.15 * Math.sin(t * 3);
      coreMat.color.setRGB(0.12 * pulse, 1.1 * pulse, 1.4 * pulse);
      coreGlow.material.opacity = open * 0.55 * pulse;
      sec[0]!.intensity = fsum * 2.5 + open * 34 * pulse;
      sec[0]!.pos.x = lerp(6.5, 7.3, open);
      sec[0]!.color.setHex(vflash ? 0xff2a1a : 0x35e6ff);
      if (vflash) sec[0]!.intensity += 14;
      if (shudder > 0) {
        door.position.x += Math.sin(t * 90) * 0.022 * shudder;
        door.position.y += Math.sin(t * 77 + 1) * 0.012 * shudder;
        door.position.z += Math.sin(t * 63 + 2) * 0.012 * shudder;
      }
      // shutters
      const sp = st.shutters;
      for (let i = 0; i < SEG_N; i++) {
        const start = (SEG_N - 1 - i) * 0.16;
        const e = ss(sp, start, start + 0.36);
        const shake = e > 0 && e < 1 ? Math.sin(t * 60 + i) * 0.006 : 0;
        segs[i]!.position.set(shake, lerp(SEG_H * (i + 0.5), DOOR_H + 0.36, e), SHUTTER_Z);
      }
      const passable = sp >= 0.9;
      shutCol.on = !passable;
      shutProxy.on = !passable;
      const go = ss(sp, 0.7, 1);
      // script status display
      const smode = sp >= 0.7 ? 2 : st.script >= 0.5 ? 1 : 0;
      if (smode !== scriptMode) {
        scriptMode = smode;
        scriptScreen.redraw(t);
        scriptGlow.material.color.setHex([0xff3a2a, 0xffb02a, 0x3dff7a][smode]!);
      }
      scriptGlow.material.opacity = smode === 0 ? 0.3 : 0.4 + 0.1 * Math.sin(t * 4);
      tmp.lerpColors(cAmber, cGreen, go);
      M.status2.color.copy(tmp).multiplyScalar(1.35);
      const moving = sp > 0 && sp < 1;
      for (let i = 0; i < 2; i++) {
        const bc = beacons[i]!;
        bc.spin.rotation.y = t * (moving ? 6 : 2.6) * (i ? -1 : 1);
        bc.beams.color.copy(tmp);
        bc.beams.opacity = 0.26 * (1 - go);
        bc.dome.color.copy(tmp).multiplyScalar(1.4);
        bc.halo.material.color.copy(tmp);
        bc.halo.material.opacity = 0.7;
        bc.spin.visible = true;
      }
      const L = prim[3]!;
      L.color.copy(tmp);
      L.intensity = lerp(16 * (0.6 + 0.4 * Math.sin(t * 5.2)), 14, go);
    },
    onFx(id: FxId, prev, p, dt) {
      const n = (k: number): number => (ctx.low ? Math.ceil(k / 3) : k);
      if (id === 'S2_FRAGMENT_1' || id === 'S2_FRAGMENT_2' || id === 'S2_FRAGMENT_3') {
        if (crossed(prev, p, 0.02)) {
          const i = id === 'S2_FRAGMENT_1' ? 0 : id === 'S2_FRAGMENT_2' ? 1 : 2;
          ctx.sparks.emit({ n: n(26), x: 7.35, y: 3.68, z: VAULT.z - 0.7 + i * 0.7, vr: 1.3, vx: -1.2, life: 0.5, lifeR: 0.7, s0: 0.07, s1: 0.01, c0: [0.6, 2, 2.3], c1: [0.1, 0.5, 1.6], g: 2.5 });
        }
      } else if (id === 'S2_SCRIPT_ARMED') {
        if (crossed(prev, p, 0.4)) {
          ctx.sound('spark');
          ctx.sparks.emit({ n: n(18), x: 2.45, y: 1.93, z: S2.minZ + 0.15, sx: 0.25, vr: 0.9, vz: 0.5, life: 0.5, lifeR: 0.5, s0: 0.06, s1: 0.01, c0: [2.3, 1.5, 0.3], c1: [1.6, 0.6, 0.05], g: 2 });
        }
      } else if (id === 'S2_VAULT_OPEN') {
        if (crossed(prev, p, 0.25)) ctx.sound('spark');
        if (crossed(prev, p, 0.44)) {
          ctx.sparks.emit({ n: n(110), x: 7.2, y: VAULT.y, z: VAULT.z, sy: 1.0, sz: 1.0, vx: -2.6, vr: 2.2, life: 0.8, lifeR: 1.4, s0: 0.09, s1: 0.01, c0: [0.7, 2.1, 2.4], c1: [0.1, 0.5, 1.8], g: 1.2, drag: 0.6 });
          ctx.smoke.emit({ n: n(14), x: 7.2, y: 0.4, z: VAULT.z, sz: 1.2, vx: -0.8, vy: 0.3, vr: 0.3, life: 2, lifeR: 1.5, s0: 0.5, s1: 2.0, c0: [0.6, 0.8, 0.9], a: 0.22, drag: 0.8 });
        }
        if (p > 0.44 && Math.random() < dt * 30) {
          ctx.sparks.emit({ n: 1, x: 7.6, y: VAULT.y, z: VAULT.z, sy: 1.2, sz: 1.2, vx: -1.2, vr: 0.5, life: 1.2, lifeR: 1, s0: 0.05, s1: 0.01, c0: [0.5, 1.9, 2.2] });
        }
      } else if (id === 'S2_SHUTTERS_OPEN') {
        for (let i = 0; i < SEG_N; i++) {
          const start = (SEG_N - 1 - i) * 0.16;
          if (crossed(prev, p, start + 0.01)) {
            if (i === SEG_N - 1 || i === 1) ctx.sound('spark');
            for (const sx of [-1.55, 1.55]) {
              ctx.sparks.emit({ n: n(22), x: sx, y: SEG_H * (i + 0.5), z: -39.95, vr: 1.8, vx: -Math.sign(sx) * 1.2, vy: 1, vz: 1.4, life: 0.4, lifeR: 0.7, s0: 0.07, s1: 0.01, c0: [2.3, 1.7, 0.6], c1: [1.6, 0.4, 0.05], g: 9 });
            }
          }
        }
        if (Math.random() < dt * (ctx.low ? 14 : 40)) {
          ctx.smoke.emit({ n: 1, x: 0, y: DOOR_H - 0.1, z: -39.85, sx: 1.5, vy: -0.7, vz: 0.35, vr: 0.25, life: 1.6, lifeR: 1.2, s0: 0.3, s1: 1.3, c0: [0.5, 0.46, 0.4], c1: [0.35, 0.33, 0.3], a: 0.3, drag: 0.7 });
        }
      }
    },
    pulse(id: PulseId) {
      if (id === 'S2_VAULT_DENIED') denyT = 0;
    },
    reset() {
      /* state-driven; nothing persistent */
    },
  };
  void clamp01;
  void H2;
  return sector;
}
