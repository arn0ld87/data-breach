import * as THREE from 'three';
import { brandSign } from './brand';
import type { FxId, PulseId } from './api';
import { clamp01, crossed, glow, label, LedField, lerp, lightDef, proxy, Screen, solid, ss, type Ctx, type FxState, type Sector } from './build';
import { AIRLOCK_Z, DOOR_H, DOOR_W, H1, itemById, S1, TERMINALS } from './layout';
import { beacon, ceilingLamp, crateStack, doorFrame, driftHaze, haze, room, serverRack, shelfUnit, stencil, terminalConsole, terminalScreen } from './props';
import { FONT_MONO, type G2D } from './textures';

const TIP_A = new THREE.Vector3(-5.0, 2.75, -13.2);
const TIP_B = new THREE.Vector3(-4.0, 2.75, -13.2);
const CABLE: number[][] = [
  [-5.6, 0.08, -13.65],
  [-5.6, 0.08, -17.55],
  [-2.25, 0.08, -17.55],
  [-2.25, 0.08, -17.86],
  [-2.25, 4.7, -17.86],
  [0, 4.7, -17.86],
];

export function buildSector1(ctx: Ctx): Sector {
  const { b, M } = ctx;
  const root = ctx.root;
  const st0 = { st: null as FxState | null };

  room(ctx, S1, H1, M.wall1, M.floor1, M.ceil, { N: { x0: -DOOR_W / 2, x1: DOOR_W / 2, h: DOOR_H } });

  /* ---- shell dressing ---- */
  for (const s of [-1, 1]) {
    const x = s * 7.96;
    b.box(M.trim, 0.08, 0.4, 18, x, 0.2, -9);
    b.box(M.trim, 0.1, 0.3, 18, x, 3.45, -9);
    b.box(M.neon1, 0.05, 0.07, 18, s * 7.93, 3.2, -9);
    for (const z of [-0.3, -6.2, -12, -17.7]) b.box(M.trim, 0.3, H1, 0.5, s * 7.85, H1 / 2, z);
    // cable tray + hangers
    b.box(M.dark, 0.7, 0.08, 17.6, s * 3.2, 4.45, -9);
    b.box(M.steel, 0.04, 0.14, 17.6, s * 3.2 - 0.35, 4.52, -9);
    b.box(M.steel, 0.04, 0.14, 17.6, s * 3.2 + 0.35, 4.52, -9);
    for (let z = -1; z > -18; z -= 3.2) b.box(M.steel, 0.05, 0.55, 0.05, s * 3.2, 4.75, z);
    b.cyl(M.rubber, 0.06, 0.06, 17.6, s * 3.2 - 0.12, 4.55, -9, 6, Math.PI / 2);
    b.cyl(s > 0 ? M.pipeBlue : M.yellow, 0.05, 0.05, 17.6, s * 3.2 + 0.1, 4.54, -9, 6, Math.PI / 2);
  }
  // wall pipes (west) and conduit (east)
  b.cyl(M.pipeRed, 0.1, 0.1, 18, -7.75, 4.25, -9, 8, Math.PI / 2);
  b.cyl(M.copper, 0.07, 0.07, 18, -7.78, 3.95, -9, 8, Math.PI / 2);
  b.cyl(M.steel, 0.09, 0.09, 18, 7.76, 4.2, -9, 8, Math.PI / 2);
  // back wall (+Z): sealed cargo gate
  b.box(M.trim, 16, 0.4, 0.08, 0, 0.2, -0.04);
  b.box(M.hazard, 4.6, 0.3, 0.12, 0, 3.15, -0.06);
  b.box(M.hazard, 0.3, 3.0, 0.12, -2.15, 1.5, -0.06);
  b.box(M.hazard, 0.3, 3.0, 0.12, 2.15, 1.5, -0.06);
  b.box(M.gun, 4.0, 3.0, 0.1, 0, 1.5, -0.05);
  for (let y = 0.5; y < 3; y += 0.5) b.box(M.steel, 4.0, 0.06, 0.04, 0, y, -0.11);
  b.box(M.neonRed, 0.5, 0.08, 0.05, 0, 3.4, -0.08);
  stencil(ctx, '01 STORAGE BAY', 0, 4.1, -0.012, Math.PI, 0.5);
  label(root, 'VERRIEGELT', 0, 1.8, -0.135, Math.PI, 0.26, { color: '#ff5a45', wear: 0.3 });

  /* ---- lamps, beacons, haze ---- */
  const shafts: THREE.Mesh[] = [];
  for (const [x, z] of [
    [-3.2, -4.6],
    [3.2, -4.6],
    [-3.2, -13],
    [3.2, -13],
    [0, -9],
  ] as const) {
    const s = ceilingLamp(ctx, M.lamp1, x, H1, z, 1.5, 0.7, 0xbfe9ff, ctx.low && x !== 0 ? 0 : 4.2);
    if (s) shafts.push(s);
  }
  const beacons = [beacon(ctx, 0xff2814, 0, 4.9, -4.6), beacon(ctx, 0xff2814, 0, 4.9, -13.4)];
  const hz = haze(ctx, S1, H1, 0xff4433, 6, 101);

  /* ---- storage ---- */
  shelfUnit(ctx, -7.5, -2.4, Math.PI / 2, 201);
  shelfUnit(ctx, -7.5, -5.0, Math.PI / 2, 202);
  shelfUnit(ctx, -7.5, -7.6, Math.PI / 2, 203);
  shelfUnit(ctx, 7.5, -2.4, -Math.PI / 2, 204);
  shelfUnit(ctx, 7.5, -5.0, -Math.PI / 2, 205);
  shelfUnit(ctx, 7.5, -13.4, -Math.PI / 2, 206);
  crateStack(ctx, -3.6, -5.0, 301);
  crateStack(ctx, 5.2, -15.9, 302);
  crateStack(ctx, -6.3, -10.3, 303, 2);

  const leds = new LedField(root, 160);
  serverRack(ctx, leds, 7.45, -8.0, -Math.PI / 2, 0, 1);
  serverRack(ctx, leds, 7.45, -8.9, -Math.PI / 2, 0, 2);
  serverRack(ctx, leds, 7.45, -9.8, -Math.PI / 2, 0, 3);
  b.tube(M.rubber, [[7.45, 2.2, -8.9], [7.45, 4.45, -8.9], [3.6, 4.45, -8.9]], 0.05);

  /* ---- terminal ---- */
  const term = TERMINALS[1];
  const screen = terminalScreen('STORAGE BAY', () => (st0.st?.airlock ?? 0) >= 1);
  terminalConsole(ctx, itemById('s1-terminal'), term.x, term.z, 0, screen);

  /* ---- power bridge ---- */
  const bridgeLamp = new THREE.MeshBasicMaterial({ color: 0xff2a1a });
  for (const [px, dir] of [
    [-5.6, 1],
    [-3.4, -1],
  ] as const) {
    b.box(M.gun, 0.9, 0.36, 0.9, px, 0.18, -13.2);
    b.box(M.hazard, 0.94, 0.1, 0.94, px, 0.05, -13.2);
    b.cyl(M.steel, 0.17, 0.22, 2.3, px, 1.5, -13.2, 10);
    for (const y of [0.9, 1.35, 1.8, 2.25]) b.cyl(M.copper, 0.36, 0.36, 0.07, px, y, -13.2, 12);
    b.sphere(M.metal, 0.3, px, 2.75, -13.2);
    b.cyl(M.copper, 0.05, 0.08, 0.45, px + dir * 0.4, 2.75, -13.2, 8, 0, Math.PI / 2);
    b.sphere(M.copper, 0.085, px + dir * 0.6, 2.75, -13.2);
    b.box(bridgeLamp, 0.3, 0.07, 0.02, px, 0.26, -12.74);
  }
  solid(ctx, -6.05, -5.15, -13.65, -12.75);
  solid(ctx, -3.85, -2.95, -13.65, -12.75);
  b.tube(M.cable1, [[-7.95, 0.7, -13.2], [-7.5, 0.08, -13.2], [-6.05, 0.08, -13.2]], 0.07);
  b.tube(M.cable1, CABLE, 0.07);
  b.tube(M.cable1, [[-3.4, 0.08, -13.65], [-3.4, 0.08, -17.3], [-2.5, 0.08, -17.3], [-2.5, 0.08, -17.86], [-2.5, 4.45, -17.86], [0, 4.45, -17.86]], 0.07);
  b.box(M.gun, 0.7, 0.55, 0.22, 0, 4.58, -17.88);
  b.box(bridgeLamp, 0.4, 0.06, 0.02, 0, 4.58, -17.76);
  // alex-schneider.dev: the IT contractor running this facility
  brandSign(root, 'domain', -7.985, 3.7, -6, Math.PI / 2, 0.5, { plate: true });
  brandSign(root, 'domain', 0, 3.3, -0.015, Math.PI, 0.7);
  brandSign(root, 'mark', 0, 0.012, -6.4, 0, 1.3, { rx: -Math.PI / 2, opacity: 0.4 });
  brandSign(root, 'mark', -1.985, 2.35, -21, Math.PI / 2, 0.42);
  label(root, 'IT-BETRIEB · ALEX-SCHNEIDER.DEV', -1.985, 1.95, -21, Math.PI / 2, 0.11, { color: '#ece7da', wear: 0.15 });
  label(root, 'STROMBRÜCKE  B-01', -4.5, 0.012, -12.2, 0, 0.22, { color: '#e2ae12', rx: -Math.PI / 2, wear: 0.4 });
  proxy(ctx, itemById('s1-bridge'), -6.2, 0, -13.9, -2.8, 3.3, -12.5);
  // arcs
  const arcMat = new THREE.LineBasicMaterial({ color: 0xbff6ff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  arcMat.color.multiplyScalar(2);
  const ARC_N = 12;
  const arcs: THREE.Line[] = [];
  for (let i = 0; i < 3; i++) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(ARC_N * 3), 3).setUsage(THREE.DynamicDrawUsage));
    const l = new THREE.Line(g, arcMat);
    l.frustumCulled = false;
    l.visible = false;
    l.renderOrder = 6;
    root.add(l);
    arcs.push(l);
  }
  const arcGlowA = glow(root, ctx.T, 0x8fefff, 1.1, TIP_A.x, TIP_A.y, TIP_A.z, 0);
  const arcGlowB = glow(root, ctx.T, 0x8fefff, 1.1, TIP_B.x, TIP_B.y, TIP_B.z, 0);
  const arcGlowM = glow(root, ctx.T, 0x8fefff, 2.4, -4.5, 2.75, -13.2, 0);
  let arcOn = 0;
  let arcNext = 0;
  // cable pulses
  const cum: number[] = [0];
  for (let i = 1; i < CABLE.length; i++) {
    const a = CABLE[i - 1]!;
    const c = CABLE[i]!;
    cum.push(cum[i - 1]! + Math.hypot(c[0]! - a[0]!, c[1]! - a[1]!, c[2]! - a[2]!));
  }
  const cableLen = cum[cum.length - 1]!;
  const pulses: THREE.Sprite[] = [];
  for (let i = 0; i < 4; i++) pulses.push(glow(root, ctx.T, 0x4fe9ff, 0.55, 0, 0, 0, 0));

  /* ---- airlock ---- */
  doorFrame(ctx, S1.minZ, 1, DOOR_W);
  stencil(ctx, '02 SECURITY HUB', 0, 4.1, S1.minZ + 0.012, 0, 0.62);
  b.box(M.dark, 1.5, 0.2, 0.1, 0, 3.66, -17.94);
  b.box(M.status1, 1.3, 0.11, 0.05, 0, 3.66, -17.88);
  const leafGeo = new THREE.BoxGeometry(DOOR_W / 2, DOOR_H, 0.24);
  const leafL = new THREE.Mesh(leafGeo, M.door);
  const leafR = new THREE.Mesh(leafGeo, M.door);
  leafL.position.set(-DOOR_W / 4, DOOR_H / 2, AIRLOCK_Z);
  leafR.position.set(DOOR_W / 4, DOOR_H / 2, AIRLOCK_Z);
  root.add(leafL, leafR);
  const doorCol = solid(ctx, -DOOR_W / 2, DOOR_W / 2, S1.minZ - 0.4, S1.minZ);
  const doorProxy = proxy(ctx, itemById('s1-airlock'), -1.9, 0, -18.4, 1.9, 3.5, -17.85);
  // keypad
  let padState = -1;
  // keypad "denied" pulse: two red flashes over 0.8 s (elapsed < 0 = idle)
  let denyT = -1;
  let padFlash = false;
  const pad = new Screen(96, 128, 4, (g: G2D, w: number, h: number) => {
    const st = st0.st;
    const mode = !st ? 0 : st.airlock > 0 ? 2 : st.code > 0 ? 1 : 0;
    if (padFlash) {
      g.fillStyle = '#7a120c';
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#ff4a38';
      g.fillRect(0, 0, w, 6);
      g.font = `bold 17px ${FONT_MONO}`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('DENIED', w / 2, 22);
      g.font = `bold 24px ${FONT_MONO}`;
      g.fillText('----', w / 2, 48);
      for (let j = 0; j < 4; j++) for (let i = 0; i < 3; i++) g.fillRect(14 + i * 24, 66 + j * 15, 20, 11);
      return;
    }
    const col = ['#ff3a2a', '#ffb02a', '#3dff7a'][mode]!;
    g.fillStyle = '#0a0d10';
    g.fillRect(0, 0, w, h);
    g.fillStyle = col;
    g.fillRect(0, 0, w, 6);
    g.font = `bold 15px ${FONT_MONO}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(['LOCKED', 'CODE OK', 'OPEN'][mode]!, w / 2, 22);
    g.font = `bold 24px ${FONT_MONO}`;
    const n = mode === 0 ? 0 : mode === 2 ? 4 : Math.max(1, Math.ceil(st!.code * 4));
    g.fillText('4719'.slice(0, n).padEnd(4, '-'), w / 2, 48);
    for (let j = 0; j < 4; j++) {
      for (let i = 0; i < 3; i++) {
        g.fillStyle = mode === 0 ? '#3a1512' : mode === 1 ? '#4a3410' : '#124a26';
        g.fillRect(14 + i * 24, 66 + j * 15, 20, 11);
      }
    }
  });
  ctx.screens.push(pad);
  b.box(M.gun, 0.4, 0.62, 0.1, 2.45, 1.4, -17.95);
  b.box(M.status1, 0.4, 0.03, 0.03, 2.45, 1.74, -17.9);
  const padMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.42), pad.mat);
  padMesh.position.set(2.45, 1.4, -17.895);
  root.add(padMesh);
  b.tube(M.rubber, [[2.45, 1.1, -17.95], [2.45, 0.3, -17.95], [1.95, 0.3, -17.95]], 0.03);
  proxy(ctx, itemById('s1-airlock'), 2.15, 0.95, -18.2, 2.75, 1.85, -17.8);
  const padGlow = glow(root, ctx.T, 0xff2a1a, 1.3, 2.45, 1.4, -17.8, 0);

  /* ---- lights ---- */
  const prim = [lightDef(-3.2, 4.3, -4.6, 0xffffff, 0, 20), lightDef(3.2, 4.3, -13, 0xffffff, 0, 20), lightDef(0, 4.4, -4.6, 0xff2814, 0, 16), lightDef(0, 4.4, -13.4, 0xff2814, 0, 16)];
  const sec = [lightDef(term.x, 1.9, term.z + 0.8, 0x35e6ff, 5, 6), lightDef(0, 3.2, -17.0, 0xff2a1a, 7, 7), lightDef(-4.5, 2.7, -13.0, 0x9feaff, 0, 10), lightDef(2.45, 1.4, -17.5, 0xffb02a, 0, 4)];

  const cEmerg = new THREE.Color(0x7f98e8);
  const cOn = new THREE.Color(0xdcefff);
  const cRed = new THREE.Color(0xff2814);
  const cGreen = new THREE.Color(0x35ff78);
  const cAmber = new THREE.Color(0xffb02a);
  const tmp = new THREE.Color();
  const v = new THREE.Vector3();

  const sector: Sector = {
    id: 1,
    group: root,
    prim,
    sec,
    hemiSky: new THREE.Color(),
    hemiGround: new THREE.Color(),
    hemiI: 1,
    fog: new THREE.Color(),
    update(dt, t, st) {
      st0.st = st;
      const pw = ss(st.power, 0.4, 0.95);
      const em = 1 - pw;
      // ambience
      sector.hemiSky.setRGB(lerp(0.52, 0.86, pw), lerp(0.56, 0.93, pw), lerp(0.82, 1.0, pw));
      sector.hemiGround.setRGB(lerp(0.3, 0.3, pw), lerp(0.17, 0.32, pw), lerp(0.17, 0.36, pw));
      sector.hemiI = lerp(1.95, 1.55, pw);
      sector.fog.setRGB(lerp(0.075, 0.05, pw), lerp(0.035, 0.075, pw), lerp(0.045, 0.1, pw));
      M.lamp1.color.setRGB(lerp(0.3, 1.5, pw), lerp(0.12, 1.7, pw), lerp(0.1, 1.8, pw));
      M.neon1.color.setRGB(lerp(0.55, 0.12, pw), lerp(0.07, 1.1, pw), lerp(0.05, 1.35, pw));
      for (const s of shafts) (s.material as THREE.MeshBasicMaterial).opacity = 0.07 * pw;
      hz.mat.color.setRGB(lerp(1, 0.45, pw), lerp(0.25, 0.8, pw), lerp(0.2, 1, pw));
      hz.mat.opacity = lerp(0.075, 0.045, pw);
      driftHaze(hz.sprites, t);
      // beacons
      for (let i = 0; i < 2; i++) {
        const bc = beacons[i]!;
        const a = t * 3.4 + i * 1.7;
        bc.spin.rotation.y = a;
        bc.spin.visible = em > 0.02;
        bc.beams.opacity = 0.3 * em;
        bc.dome.color.setRGB(0.25 + 1.75 * em, 0.05 + 0.2 * em, 0.05);
        bc.halo.material.opacity = 0.8 * em;
        const L = prim[2 + i]!;
        L.color.lerpColors(cRed, cOn, pw);
        L.intensity = lerp(40 * (0.6 + 0.4 * Math.sin(a * 2)), 30, pw);
        L.pos.set(Math.cos(a) * 1.4 * em, 4.3, (i === 0 ? -4.6 : -13.4) - Math.sin(a) * 1.4 * em);
      }
      for (let i = 0; i < 2; i++) {
        const L = prim[i]!;
        L.color.lerpColors(cEmerg, cOn, pw);
        L.intensity = lerp(34, 48, pw);
      }
      leds.health[0] = 0.25 + 0.75 * pw;
      leds.update(dt, t);
      // bridge arc
      const p = st.power;
      let arcTarget = 0;
      if (p >= 0.45) arcTarget = 1;
      else if (p > 0) arcTarget = Math.random() < p * 1.6 ? 1 : 0;
      arcOn = arcTarget;
      const flick = 0.75 + Math.random() * 0.25;
      if (arcOn > 0 && t >= arcNext) {
        arcNext = t + 0.04;
        for (let k = 0; k < arcs.length; k++) {
          const pos = arcs[k]!.geometry.attributes.position as THREE.BufferAttribute;
          for (let i = 0; i < ARC_N; i++) {
            const f = i / (ARC_N - 1);
            const amp = Math.sin(f * Math.PI) * (0.1 + k * 0.05);
            v.lerpVectors(TIP_A, TIP_B, f);
            pos.setXYZ(i, v.x, v.y + (Math.random() * 2 - 1) * amp + Math.sin(f * Math.PI) * 0.12, v.z + (Math.random() * 2 - 1) * amp);
          }
          pos.needsUpdate = true;
        }
      }
      for (const a of arcs) a.visible = arcOn > 0;
      arcGlowA.material.opacity = arcOn * 0.9 * flick;
      arcGlowB.material.opacity = arcOn * 0.9 * flick;
      arcGlowM.material.opacity = arcOn * 0.45 * flick;
      sec[2]!.intensity = arcOn * 30 * flick;
      bridgeLamp.color.setRGB(lerp(1.4, 0.12, pw), lerp(0.12, 1.15, pw), lerp(0.08, 1.4, pw));
      const pulse = 0.5 + 0.5 * Math.sin(t * 5);
      M.cable1.emissive.setRGB(0, (0.05 + 0.09 * pulse) * pw, (0.07 + 0.12 * pulse) * pw);
      for (let i = 0; i < pulses.length; i++) {
        const s = pulses[i]!;
        const d = ((t * 3.2 + (i * cableLen) / pulses.length) % cableLen + cableLen) % cableLen;
        let k = 1;
        while (k < cum.length - 1 && cum[k]! < d) k++;
        const f = (d - cum[k - 1]!) / (cum[k]! - cum[k - 1]!);
        const a = CABLE[k - 1]!;
        const c = CABLE[k]!;
        s.position.set(lerp(a[0]!, c[0]!, f), lerp(a[1]!, c[1]!, f) + 0.03, lerp(a[2]!, c[2]!, f) + 0.05);
        s.material.opacity = pw * 0.9;
      }
      // airlock
      const open = ss(st.airlock, 0.12, 1);
      const slide = open * (DOOR_W / 2 + 0.02);
      leafL.position.x = -DOOR_W / 4 - slide;
      leafR.position.x = DOOR_W / 4 + slide;
      const passable = st.airlock >= 0.8;
      doorCol.on = !passable;
      doorProxy.on = !passable;
      const go = clamp01(st.airlock * 6);
      tmp.lerpColors(cRed, cGreen, go);
      M.status1.color.copy(tmp).multiplyScalar(1.35);
      sec[1]!.color.copy(tmp);
      sec[1]!.intensity = 8;
      sec[3]!.color.lerpColors(cAmber, cGreen, go);
      sec[3]!.intensity = 3 * Math.max(st.code, go);
      // keypad denied pulse (ends early if the airlock opens meanwhile)
      let flash = false;
      if (denyT >= 0) {
        denyT += dt;
        flash = denyT < 0.8 && st.airlock <= 0 && (denyT % 0.4) < 0.25;
        if (denyT >= 0.8 || st.airlock > 0) denyT = -1;
      }
      padGlow.material.opacity = flash ? 0.9 : 0;
      if (flash) {
        sec[3]!.color.setHex(0xff2a1a);
        sec[3]!.intensity = 9;
      }
      const ps = (flash ? 100 : 0) + (st.airlock > 0 ? 2 : st.code > 0 ? 1 + Math.ceil(st.code * 4) / 10 : 0);
      padFlash = flash;
      if (ps !== padState) {
        padState = ps;
        pad.redraw(t);
      }
    },
    onFx(id: FxId, prev, p, dt) {
      if (id === 'S1_CODE_ACCEPTED') {
        if (crossed(prev, p, 0.02) || crossed(prev, p, 0.5)) {
          ctx.sparks.emit({ n: ctx.low ? 6 : 14, x: 2.45, y: 1.45, z: -17.85, vr: 0.9, vz: 0.6, life: 0.5, lifeR: 0.5, s0: 0.07, s1: 0.01, c0: [2, 1.3, 0.3], g: 2 });
        }
      } else if (id === 'S1_POWER_ON') {
        if (p < 0.5 && Math.random() < dt * 22) {
          const tip = Math.random() < 0.5 ? TIP_A : TIP_B;
          ctx.sparks.emit({ n: ctx.low ? 3 : 8, x: tip.x, y: tip.y, z: tip.z, vr: 2.2, vy: 1, life: 0.35, lifeR: 0.5, s0: 0.06, s1: 0.01, c0: [1.6, 2, 2.2], c1: [0.4, 0.8, 2], g: 7 });
        }
        if (crossed(prev, p, 0.45)) {
          ctx.sound('spark');
          ctx.sparks.emit({ n: ctx.low ? 20 : 70, x: -4.5, y: 2.75, z: -13.2, sx: 0.5, vr: 3.5, vy: 1.5, life: 0.5, lifeR: 0.9, s0: 0.08, s1: 0.01, c0: [1.8, 2.2, 2.4], c1: [0.3, 0.7, 2], g: 8 });
        }
      } else if (id === 'S1_AIRLOCK_OPEN') {
        if (p < 0.75) {
          const n = Math.random() < dt * (ctx.low ? 25 : 70) ? (ctx.low ? 1 : 2) : 0;
          for (let i = 0; i < n; i++) {
            const side = Math.random() < 0.5 ? -1 : 1;
            const low = Math.random() < 0.6;
            ctx.smoke.emit({ n: 1, x: side * (0.1 + p * 1.6), y: low ? 0.15 : 0.4 + Math.random() * 2.6, z: -17.85, sx: 0.15, vx: side * 0.3, vy: low ? 0.5 : 0.15, vz: 0.9, vr: 0.35, life: 1.4, lifeR: 1.2, s0: 0.35, s1: 1.5, c0: [0.82, 0.88, 0.92], c1: [0.55, 0.6, 0.65], a: 0.34, drag: 0.9 });
          }
        }
        if (crossed(prev, p, 0.1)) ctx.sound('spark');
      }
    },
    pulse(id: PulseId) {
      if (id === 'S1_KEYPAD_DENIED') denyT = 0;
    },
    reset() {
      padState = -1;
      arcOn = 0;
    },
  };
  return sector;
}
