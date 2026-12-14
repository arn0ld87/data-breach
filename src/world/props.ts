import * as THREE from 'three';
import type { Interactable } from './api';
import { glow, label, LedField, proxy, scanlines, Screen, shaft, solid, solidAt, type Ctx } from './build';
import { DOOR_H, WALL_T, type Rect } from './layout';
import { FONT_MONO, rng, type G2D } from './textures';

const T = WALL_T;

export interface Gap {
  x0: number;
  x1: number;
  h: number;
}

/**
 * Room shell: floor, ceiling and four walls (boxes, WALL_T thick, outside the rect) with optional door gaps
 * in the -Z (N) / +Z (S) walls. `skipE` leaves the +X wall to the caller.
 */
export function room(ctx: Ctx, r: Rect, h: number, wall: THREE.Material, floor: THREE.Material, ceil: THREE.Material, gaps: { N?: Gap; S?: Gap; skipE?: boolean } = {}): void {
  const { b } = ctx;
  const w = r.maxX - r.minX;
  const d = r.maxZ - r.minZ;
  const cx = (r.minX + r.maxX) / 2;
  const cz = (r.minZ + r.maxZ) / 2;
  b.box(floor, w, 0.2, d, cx, -0.1, cz);
  b.box(ceil, w, 0.2, d, cx, h + 0.1, cz);
  // side walls
  b.box(wall, T, h, d + 2 * T, r.minX - T / 2, h / 2, cz);
  solid(ctx, r.minX - T, r.minX, r.minZ - T, r.maxZ + T);
  if (!gaps.skipE) {
    b.box(wall, T, h, d + 2 * T, r.maxX + T / 2, h / 2, cz);
    solid(ctx, r.maxX, r.maxX + T, r.minZ - T, r.maxZ + T);
  }
  const zWall = (z0: number, gap?: Gap): void => {
    const zc = z0 + T / 2;
    if (!gap) {
      b.box(wall, w, h, T, cx, h / 2, zc);
      solid(ctx, r.minX, r.maxX, z0, z0 + T);
      return;
    }
    b.box(wall, gap.x0 - r.minX, h, T, (r.minX + gap.x0) / 2, h / 2, zc);
    b.box(wall, r.maxX - gap.x1, h, T, (r.maxX + gap.x1) / 2, h / 2, zc);
    b.box(wall, gap.x1 - gap.x0, h - gap.h, T, (gap.x0 + gap.x1) / 2, (h + gap.h) / 2, zc);
    solid(ctx, r.minX, gap.x0, z0, z0 + T);
    solid(ctx, gap.x1, r.maxX, z0, z0 + T);
  };
  zWall(r.minZ - T, gaps.N);
  zWall(r.maxZ, gaps.S);
}

/** Corridor between two rooms along Z (the room walls occupy the first/last WALL_T of the rect). */
export function corridor(ctx: Ctx, r: Rect, h: number, wall: THREE.Material, floor: THREE.Material, ceil: THREE.Material, accent: THREE.Material): void {
  const { b, M } = ctx;
  const z0 = r.minZ + T;
  const z1 = r.maxZ - T;
  const len = z1 - z0;
  const cz = (z0 + z1) / 2;
  const w = r.maxX - r.minX;
  b.box(floor, w, 0.2, r.maxZ - r.minZ, 0, -0.1, (r.minZ + r.maxZ) / 2);
  b.box(ceil, w, 0.2, len, 0, h + 0.1, cz);
  for (const s of [-1, 1]) {
    const x = s * (r.maxX + T / 2);
    b.box(wall, T, h, len, x, h / 2, cz);
    solid(ctx, s > 0 ? r.maxX : r.minX - T, s > 0 ? r.maxX + T : r.minX, z0, z1);
    const xi = s * (r.maxX - 0.03);
    b.box(M.trim, 0.06, 0.3, len, xi, 0.15, cz);
    b.box(accent, 0.05, 0.06, len, xi, 2.2, cz);
    b.box(M.trim, 0.1, 0.5, len, s * (r.maxX - 0.05), 1.1, cz);
    // pipes under the ceiling
    b.cyl(s > 0 ? M.pipeRed : M.copper, 0.07, 0.07, len, s * (r.maxX - 0.22), h - 0.2, cz, 8, Math.PI / 2);
    b.cyl(M.steel, 0.05, 0.05, len, s * (r.maxX - 0.42), h - 0.14, cz, 8, Math.PI / 2);
  }
  // ribs + ceiling light strip
  for (let z = z0 + 0.9; z < z1; z += 1.7) {
    b.box(M.trim, w, 0.14, 0.2, 0, h - 0.07, z);
    b.box(M.trim, 0.14, h, 0.2, r.minX + 0.07, h / 2, z);
    b.box(M.trim, 0.14, h, 0.2, r.maxX - 0.07, h / 2, z);
  }
  b.box(M.dark, 0.5, 0.06, len - 0.6, 0, h - 0.03, cz);
  b.box(M.lamp2, 0.3, 0.03, len - 1.0, 0, h - 0.07, cz);
  b.box(M.hazard, w, 0.012, 0.35, 0, 0.006, z0 + 0.3);
  b.box(M.hazard, w, 0.012, 0.35, 0, 0.006, z1 - 0.3);
}

/** Hazard-striped frame around a door opening in a wall at z (room side nz = +1 means the room is at +Z). */
export function doorFrame(ctx: Ctx, z: number, nz: number, w: number, h = DOOR_H): void {
  const { b, M } = ctx;
  const zc = z + nz * 0.05;
  b.box(M.hazard, 0.3, h + 0.3, 0.1, -w / 2 - 0.15, (h + 0.3) / 2, zc);
  b.box(M.hazard, 0.3, h + 0.3, 0.1, w / 2 + 0.15, (h + 0.3) / 2, zc);
  b.box(M.hazard, w, 0.3, 0.1, 0, h + 0.15, zc);
  // chunky frame pistons
  b.box(M.steel, 0.5, 0.5, 0.22, -w / 2 - 0.3, h + 0.25, z + nz * 0.11);
  b.box(M.steel, 0.5, 0.5, 0.22, w / 2 + 0.3, h + 0.25, z + nz * 0.11);
  b.box(M.steel, 0.42, 0.25, 0.2, -w / 2 - 0.3, 0.125, z + nz * 0.1);
  b.box(M.steel, 0.42, 0.25, 0.2, w / 2 + 0.3, 0.125, z + nz * 0.1);
  b.box(M.hazard, w + 1.2, 0.012, 0.7, 0, 0.007, z + nz * 0.5);
}

/* -------------------------------------------------------------- terminals */

export function terminalScreen(title: string, ok: () => boolean): Screen {
  const r = rng(title.length * 7 + 3);
  const words = ['sys', 'kernel', 'mount', 'eth0', 'pid', 'daemon', 'core', 'fault', 'retry', 'sync', 'node09', 'tty1', 'audit', 'cron', 'panic'];
  const lines: string[] = [];
  for (let i = 0; i < 24; i++) {
    lines.push(`[${(r() * 9999).toFixed(0).padStart(4, '0')}] ${words[Math.floor(r() * words.length)]}: ${words[Math.floor(r() * words.length)]} ${r() < 0.4 ? 'FAIL' : 'ok'}`);
  }
  return new Screen(256, 160, 8, (g: G2D, w: number, h: number, t: number, frame: number) => {
    const good = ok();
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#06262b');
    gr.addColorStop(1, '#03161a');
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
    g.fillStyle = good ? '#1fd98a' : '#22e3f2';
    g.fillRect(0, 0, w, 24);
    g.fillStyle = '#031418';
    g.font = `bold 13px ${FONT_MONO}`;
    g.textBaseline = 'middle';
    g.textAlign = 'left';
    g.fillText('F09 // ' + title, 8, 13);
    g.font = `11px ${FONT_MONO}`;
    const off = Math.floor(t * 1.6);
    for (let i = 0; i < 5; i++) {
      const s = lines[(off + i) % lines.length]!;
      g.fillStyle = s.endsWith('FAIL') && !good ? '#ff6a4d' : '#5fe6c4';
      g.fillText(s, 8, 38 + i * 14);
    }
    const blink = frame % 8 < 4;
    g.fillStyle = good ? '#3dff9a' : blink ? '#ff4a3a' : '#7a221c';
    g.font = `bold 13px ${FONT_MONO}`;
    g.fillText(good ? '● SEKTOR ONLINE' : '● SYSTEMFEHLER', 8, 116);
    g.fillStyle = '#d9fff6';
    g.font = `bold 22px ${FONT_MONO}`;
    g.fillText('>' + (blink ? '_' : ' '), 8, 142);
    g.fillStyle = '#22e3f2';
    g.font = `bold 15px ${FONT_MONO}`;
    g.textAlign = 'right';
    g.fillText('TERMINAL', w - 8, 142);
    scanlines(g, w, h);
    if (frame % 23 === 0) {
      g.fillStyle = 'rgba(160,255,250,0.2)';
      g.fillRect(0, (frame * 37) % h, w, 6);
    }
  });
}

/** Standing desk console with a big glowing screen. Front (screen side) = local +Z. */
export function terminalConsole(ctx: Ctx, item: Interactable, x: number, z: number, ry: number, screen: Screen): THREE.Group {
  const { b, M } = ctx;
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = ry;
  ctx.root.add(g);
  b.at(x, 0, z, ry);
  b.box(M.console, 1.5, 0.86, 0.7, 0, 0.43, 0);
  b.box(M.trim, 0.1, 1.05, 0.8, -0.8, 0.525, 0);
  b.box(M.trim, 0.1, 1.05, 0.8, 0.8, 0.525, 0);
  b.box(M.dark, 1.3, 0.5, 0.04, 0, 0.45, 0.36);
  b.box(M.neonCyan, 0.03, 0.72, 0.03, -0.72, 0.45, 0.37);
  b.box(M.neonCyan, 0.03, 0.72, 0.03, 0.72, 0.45, 0.37);
  // slanted keyboard deck
  b.box(M.steel, 1.5, 0.07, 0.56, 0, 0.93, 0.16, 0, 0.26);
  b.box(M.keys, 1.1, 0.012, 0.3, 0, 0.972, 0.18, 0, 0.26);
  // monitor
  b.box(M.steel, 0.16, 0.6, 0.12, 0, 1.2, -0.24);
  b.box(M.trim, 1.36, 0.9, 0.09, 0, 1.75, -0.2, 0, -0.1);
  b.box(M.neonCyan, 1.36, 0.035, 0.035, 0, 2.215, -0.245);
  b.box(M.steel, 0.05, 0.3, 0.05, 0.56, 2.36, -0.25);
  b.sphere(M.neonCyan, 0.05, 0.56, 2.53, -0.25);
  // floor marking
  b.box(M.hazard, 2.3, 0.012, 0.12, 0, 0.007, 1.75);
  b.box(M.hazard, 0.12, 0.012, 1.3, -1.09, 0.007, 1.1);
  b.box(M.hazard, 0.12, 0.012, 1.3, 1.09, 0.007, 1.1);
  b.at0();
  const scr = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.75), screen.mat);
  scr.position.set(0, 1.75, -0.151);
  scr.rotation.x = -0.1;
  g.add(scr);
  glow(g, ctx.T, 0x35e6ff, 2.6, 0, 1.75, 0.1, 0.22);
  ctx.screens.push(screen);
  solidAt(ctx, x, z, 1.7, 0.8, ry);
  const swap = Math.abs(Math.sin(ry)) > 0.5;
  const hw = swap ? 0.5 : 0.9;
  const hd = swap ? 0.9 : 0.5;
  proxy(ctx, item, x - hw, 0, z - hd, x + hw, 2.3, z + hd);
  return g;
}

/* ------------------------------------------------------------------ props */

/** 19" rack, front = local +Z. Adds blinking LEDs to the field. Returns nothing; purely static + LEDs. */
export function serverRack(ctx: Ctx, leds: LedField, x: number, z: number, ry: number, group: number, seed: number): void {
  const { b, M } = ctx;
  b.at(x, 0, z, ry);
  b.box(M.rackBody, 0.8, 2.2, 1.0, 0, 1.1, 0);
  b.box(M.rackFront, 0.7, 2.04, 0.02, 0, 1.1, 0.505);
  b.box(M.trim, 0.84, 0.08, 1.04, 0, 2.24, 0);
  b.box(M.trim, 0.84, 0.1, 1.04, 0, 0.05, 0);
  const m = new THREE.Matrix4();
  const v = new THREE.Vector3();
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry);
  const one = new THREE.Vector3(1, 1, 1);
  let k = 0;
  for (let row = 0; row < 12; row++) {
    for (let i = 0; i < 3; i++) {
      b.world(-0.27 + i * 0.075, 0.2 + row * 0.158, 0.522, v);
      m.compose(v, q, one);
      leds.add(m, group, seed * 100 + k++);
    }
  }
  b.at0();
  solidAt(ctx, x, z, 0.8, 1.0, ry);
}

/** Open shelf (2.4 long on local X, 0.8 deep) stacked with crates and data cartridges. */
export function shelfUnit(ctx: Ctx, x: number, z: number, ry: number, seed: number): void {
  const { b, M } = ctx;
  const r = rng(seed);
  const crates = [M.crateA, M.crateB, M.crateC];
  b.at(x, 0, z, ry);
  for (const ux of [-1.16, 1.16]) for (const uz of [-0.36, 0.36]) b.box(M.steel, 0.07, 2.7, 0.07, ux, 1.35, uz);
  b.box(M.steel, 2.3, 0.05, 0.05, 0, 2.6, -0.36);
  const levels = [0.14, 0.98, 1.82, 2.62];
  for (const ly of levels) b.box(M.trim, 2.4, 0.06, 0.82, 0, ly, 0);
  for (let li = 0; li < 3; li++) {
    const y0 = levels[li]! + 0.03;
    if (r() < 0.35) {
      // row of data cartridges with glowing tips
      for (let i = 0; i < 9; i++) {
        const cx = -0.96 + i * 0.24;
        if (r() < 0.15) continue;
        b.box(M.cart, 0.16, 0.42, 0.5, cx, y0 + 0.21, 0);
        b.box(r() < 0.25 ? M.neonAmber : M.neonCyan, 0.1, 0.03, 0.012, cx, y0 + 0.34, 0.256);
        b.box(M.white, 0.1, 0.1, 0.012, cx, y0 + 0.16, 0.256);
      }
    } else {
      let cx = -1.05;
      while (cx < 0.75) {
        const w = 0.5 + r() * 0.42;
        const h = 0.36 + r() * 0.32;
        const d = 0.5 + r() * 0.2;
        if (cx + w > 1.1) break;
        b.box(crates[Math.floor(r() * 3)]!, w, h, d, cx + w / 2, y0 + h / 2, (r() - 0.5) * 0.08, (r() - 0.5) * 0.12);
        cx += w + 0.05 + r() * 0.25;
      }
    }
  }
  b.at0();
  solidAt(ctx, x, z, 2.4, 0.85, ry);
}

/** Pile of crates; returns nothing. */
export function crateStack(ctx: Ctx, x: number, z: number, seed: number, n = 3): void {
  const { b, M } = ctx;
  const r = rng(seed);
  const crates = [M.crateA, M.crateB, M.crateC];
  const s0 = 1.0 + r() * 0.25;
  b.box(crates[Math.floor(r() * 3)]!, s0, s0 * 0.8, s0, x - 0.3, s0 * 0.4, z, (r() - 0.5) * 0.3);
  const s1 = 0.8 + r() * 0.2;
  if (n > 1) b.box(crates[Math.floor(r() * 3)]!, s1, s1, s1, x + 0.75, s1 * 0.5, z + 0.1, (r() - 0.5) * 0.4);
  const s2 = 0.6 + r() * 0.2;
  if (n > 2) b.box(crates[Math.floor(r() * 3)]!, s2, s2 * 0.8, s2, x - 0.25, s0 * 0.8 + s2 * 0.4, z + 0.05, (r() - 0.5) * 0.8);
  solid(ctx, x - 1.0, x + 1.25, z - 0.65, z + 0.65);
}

/** Recessed ceiling lamp with a fake light shaft. Returns the shaft mesh (so sectors can fade it). */
export function ceilingLamp(ctx: Ctx, mat: THREE.Material, x: number, y: number, z: number, w: number, d: number, shaftColor: number, shaftH: number): THREE.Mesh | null {
  const { b, M } = ctx;
  b.box(M.dark, w + 0.3, 0.14, d + 0.3, x, y - 0.07, z);
  b.box(mat, w, 0.04, d, x, y - 0.155, z);
  if (ctx.low && shaftH <= 0) return null;
  return shaftH > 0 ? shaft(ctx.root, shaftColor, Math.min(w, d) * 0.45, Math.max(w, d) * 0.9 + 0.8, shaftH, x, y - 0.18, z, 0.05) : null;
}

/** Rotating warning beacon (dome + two fake beams). The returned group spins around Y. */
export function beacon(ctx: Ctx, color: number, x: number, y: number, z: number, beamLen = 3.2): { spin: THREE.Group; dome: THREE.MeshBasicMaterial; beams: THREE.MeshBasicMaterial; halo: THREE.Sprite } {
  const { b, M } = ctx;
  b.cyl(M.dark, 0.2, 0.24, 0.12, x, y + 0.06, z, 10);
  const spin = new THREE.Group();
  spin.position.set(x, y - 0.1, z);
  ctx.root.add(spin);
  const dome = new THREE.MeshBasicMaterial({ color });
  dome.color.multiplyScalar(1.8);
  const d = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.16, 0.2, 10), dome);
  spin.add(d);
  const cg = new THREE.ConeGeometry(0.75, beamLen, 12, 1, true);
  cg.translate(0, -beamLen / 2, 0);
  const pos = cg.attributes.position as THREE.BufferAttribute;
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const k = 1 + pos.getY(i) / beamLen;
    col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = k * k;
  }
  cg.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const beams = new THREE.MeshBasicMaterial({ color, vertexColors: true, transparent: true, opacity: 0.28, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
  for (const s of [-1, 1]) {
    const cone = new THREE.Mesh(cg, beams);
    cone.rotation.z = (s * Math.PI) / 2 + s * 0.22;
    cone.renderOrder = 4;
    spin.add(cone);
  }
  const halo = glow(ctx.root, ctx.T, color, 1.6, x, y - 0.1, z, 0.8);
  return { spin, dome, beams, halo };
}

/** A few big soft haze sprites drifting around a room. */
export function haze(ctx: Ctx, r: Rect, h: number, color: number, n: number, seed: number): { sprites: THREE.Sprite[]; mat: THREE.SpriteMaterial } {
  const rnd = rng(seed);
  const mat = new THREE.SpriteMaterial({ map: ctx.T.glow, color, transparent: true, opacity: 0.06, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  const sprites: THREE.Sprite[] = [];
  const count = ctx.low ? Math.ceil(n / 3) : n;
  for (let i = 0; i < count; i++) {
    const s = new THREE.Sprite(mat);
    s.position.set(r.minX + 2 + rnd() * (r.maxX - r.minX - 4), 0.8 + rnd() * (h * 0.5), r.minZ + 2 + rnd() * (r.maxZ - r.minZ - 4));
    s.scale.setScalar(6 + rnd() * 5);
    s.userData.x0 = s.position.x;
    s.userData.z0 = s.position.z;
    s.userData.ph = rnd() * 6.28;
    s.renderOrder = 3;
    ctx.root.add(s);
    sprites.push(s);
  }
  return { sprites, mat };
}
export function driftHaze(sprites: THREE.Sprite[], t: number): void {
  for (const s of sprites) {
    const ph = s.userData.ph as number;
    s.position.x = (s.userData.x0 as number) + Math.sin(t * 0.07 + ph) * 1.6;
    s.position.z = (s.userData.z0 as number) + Math.cos(t * 0.05 + ph * 1.7) * 1.6;
  }
}

/** Big wall stencil with sector number, e.g. "02 SECURITY HUB". */
export function stencil(ctx: Ctx, text: string, x: number, y: number, z: number, ry: number, h: number, color = '#e9e2cc'): THREE.Mesh {
  return label(ctx.root, text, x, y, z, ry, h, { color, wear: 0.55, opacity: 0.92 });
}
