import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import type { FxId, Interactable, PlayerPose, PulseId, SectorId, World, WorldOptions } from './api';
import { Batch, FX_DEF, ss, type AABB, type Circle, type Ctx, type FxState, type LightDef, type Proxy, type Screen, type Sector } from './build';
import { DRONE_CRASH, EYE, lookPose, REACTOR, sectorOfZ, SPAWNS, TERMINALS } from './layout';
import { makeMats } from './materials';
import { Particles } from './particles';
import { Player } from './player';
import { buildSector1 } from './sector1';
import { buildSector2 } from './sector2';
import { buildSector3 } from './sector3';
import { makeTextures } from './textures';
import { Alex } from './alex/index.ts';

export * from './api';

const FOCUS_RANGE = 3.2;
const POOL = 8;
const FOV = 72;

/** A pulse is a no-op once this effect is applied. */
const PULSE_BLOCK: Record<PulseId, FxId> = {
  S1_KEYPAD_DENIED: 'S1_AIRLOCK_OPEN',
  S2_VAULT_DENIED: 'S2_VAULT_OPEN',
  S3_DRONE_AGITATED: 'S3_DRONE_DOWN',
  S3_RACK_SURGE: 'S3_MINER_DOWN',
  S3_REACTOR_SURGE: 'S3_REACTOR_STABLE',
};

function freshState(): FxState {
  return { code: 0, power: 0, airlock: 0, frag1: 0, frag2: 0, frag3: 0, vault: 0, shutters: 0, drone: 0, miner: 0, backup: 0, stable: 0, script: 0, tagged: 0, disk: 0 };
}

/** Corner brackets of a unit cube, scaled onto the focused proxy box. */
function bracketGeometry(): THREE.BufferGeometry {
  const pts: number[] = [];
  const L = 0.2;
  for (const x of [-0.5, 0.5]) {
    for (const y of [-0.5, 0.5]) {
      for (const z of [-0.5, 0.5]) {
        pts.push(x, y, z, x - Math.sign(x) * L, y, z);
        pts.push(x, y, z, x, y - Math.sign(y) * L, z);
        pts.push(x, y, z, x, y, z - Math.sign(z) * L);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  return g;
}

export function createWorld(container: HTMLElement, opts: WorldOptions = {}): World {
  const low = opts.quality === 'low';
  const sound = (n: 'footstep' | 'spark' | 'explosion'): void => {
    try {
      opts.onSound?.(n);
    } catch {
      /* never let a host callback break the frame */
    }
  };

  /* ------------------------------------------------------------ renderer */
  const renderer = new THREE.WebGLRenderer({ antialias: !low, powerPreference: 'high-performance' });
  renderer.setPixelRatio(low ? 1 : Math.min(2, window.devicePixelRatio || 1));
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 0.92;
  renderer.info.autoReset = false;
  const canvas = renderer.domElement;
  canvas.style.display = 'block';
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.tabIndex = -1;
  container.appendChild(canvas);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0a0c10);
  scene.fog = new THREE.FogExp2(0x0a0c10, 0.022);
  const camera = new THREE.PerspectiveCamera(FOV, 16 / 9, 0.06, 140);
  camera.rotation.order = 'YXZ';
  scene.add(camera);

  /* --------------------------------------------------------------- world */
  const T = makeTextures();
  const M = makeMats(T);
  const colliders: AABB[] = [];
  const circles: Circle[] = [];
  const proxies: Proxy[] = [];
  const screens: Screen[] = [];
  const sparks = new Particles(low ? 700 : 2600, true);
  const smoke = new Particles(low ? 260 : 900, false);
  const playerPos = new THREE.Vector3(0, EYE, -2);

  const sectors: Sector[] = [];
  const builders = [buildSector1, buildSector2, buildSector3];
  for (const build of builders) {
    const root = new THREE.Group();
    scene.add(root);
    const ctx: Ctx = { root, b: new Batch(), M, T, low, colliders, circles, proxies, sparks, smoke, sound, screens, player: () => playerPos };
    const sector = build(ctx);
    ctx.b.build(root);
    sectors.push(sector);
  }
  scene.add(smoke.points, sparks.points);

  /* -------------------------------------------------------------- lights */
  const hemi = new THREE.HemisphereLight(0xffffff, 0x404040, 1.5);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffffff, 0.5);
  sun.position.set(0.35, 1, 0.25);
  scene.add(sun);
  const pool: THREE.PointLight[] = [];
  for (let i = 0; i < POOL; i++) {
    const l = new THREE.PointLight(0xffffff, 0, 18, 1.6);
    scene.add(l);
    pool.push(l);
  }
  const setSlot = (i: number, d: LightDef | undefined, w: number): void => {
    const l = pool[i]!;
    if (!d || w <= 0.001 || d.intensity <= 0.001) {
      l.intensity = 0;
      return;
    }
    l.position.copy(d.pos);
    l.color.copy(d.color);
    l.intensity = d.intensity * w;
    l.distance = d.distance;
  };
  const fogColor = new THREE.Color();
  const updateLights = (z: number): void => {
    // which sector(s) feed the light pool: A primaries in slots 0-3, slots 4-7 = B primaries (in a corridor) or A secondaries
    let a = 0;
    let bIdx = -1;
    let wA = 1;
    let wB = 0;
    let secW = 1;
    let mix = 0; // ambience blend A -> B
    if (z > -19) {
      a = 0;
      secW = ss(z, -19, -17);
    } else if (z > -23) {
      a = 0;
      bIdx = 1;
      wB = ss(z, -19, -20);
      wA = 1 - ss(z, -22, -23);
      mix = ss(z, -19, -23);
    } else if (z > -41) {
      a = 1;
      secW = Math.min(ss(z, -23, -25), ss(z, -41, -39));
    } else if (z > -45) {
      a = 1;
      bIdx = 2;
      wB = ss(z, -41, -42);
      wA = 1 - ss(z, -44, -45);
      mix = ss(z, -41, -45);
    } else {
      a = 2;
      secW = ss(z, -45, -47);
    }
    const A = sectors[a]!;
    const B = bIdx >= 0 ? sectors[bIdx]! : null;
    for (let i = 0; i < 4; i++) {
      setSlot(i, A.prim[i], wA);
      if (B) setSlot(4 + i, B.prim[i], wB);
      else setSlot(4 + i, A.sec[i], secW);
    }
    if (B) {
      hemi.color.lerpColors(A.hemiSky, B.hemiSky, mix);
      hemi.groundColor.lerpColors(A.hemiGround, B.hemiGround, mix);
      // corridors have no pool lights of their own: lift the ambient a little while passing through
      hemi.intensity = (A.hemiI + (B.hemiI - A.hemiI) * mix) * (1 + 0.4 * Math.sin(Math.PI * mix));
      fogColor.lerpColors(A.fog, B.fog, mix);
    } else {
      hemi.color.copy(A.hemiSky);
      hemi.groundColor.copy(A.hemiGround);
      hemi.intensity = A.hemiI;
      fogColor.copy(A.fog);
    }
    (scene.fog as THREE.FogExp2).color.copy(fogColor);
    (scene.background as THREE.Color).copy(fogColor);
    sun.intensity = 0.28 * hemi.intensity;
    sun.color.copy(hemi.color);
  };

  /* ---------------------------------------------------- player, tux, focus */
  const player = new Player(camera, canvas, colliders, circles, () => sound('footstep'));
  const tux = new Alex(scene, T, colliders, circles);
  const bracketMat = new THREE.LineBasicMaterial({ color: 0x6ff4ff, transparent: true, opacity: 0.8, depthTest: false, fog: false });
  const bracket = new THREE.LineSegments(bracketGeometry(), bracketMat);
  bracket.visible = false;
  bracket.renderOrder = 20;
  bracket.frustumCulled = false;
  scene.add(bracket);

  let focused: Proxy | null = null;
  const focusCbs: ((item: Interactable | null) => void)[] = [];
  const ray = new THREE.Ray();
  const hit = new THREE.Vector3();
  const size = new THREE.Vector3();
  const updateFocus = (): void => {
    camera.getWorldDirection(ray.direction);
    ray.origin.copy(camera.position);
    let best: Proxy | null = null;
    let bestD = FOCUS_RANGE;
    for (const p of proxies) {
      if (!p.on) continue;
      let d: number;
      if (p.box.containsPoint(ray.origin)) d = 0;
      else if (ray.intersectBox(p.box, hit)) d = hit.distanceTo(ray.origin);
      else continue;
      if (d <= bestD) {
        bestD = d;
        best = p;
      }
    }
    if (best !== focused) {
      const prevId = focused?.item.id ?? null;
      focused = best;
      const id = best?.item.id ?? null;
      if (best) {
        best.box.getSize(size);
        best.box.getCenter(bracket.position);
        bracket.scale.copy(size).addScalar(0.06);
      }
      bracket.visible = !!best;
      if (id !== prevId) for (const cb of focusCbs) cb(best ? best.item : null);
    }
  };

  /* ------------------------------------------------------------- effects */
  const st = freshState();
  const applied = new Set<FxId>();
  const anims = new Map<FxId, number>();
  const sectorOfFx = (id: FxId): Sector => sectors[Number(id[1]) - 1]!;

  /* --------------------------------------------------------- post-process */
  let composer: EffectComposer | null = null;
  let bloom: UnrealBloomPass | null = null;
  if (!low) {
    const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
    composer = new EffectComposer(renderer, rt);
    composer.addPass(new RenderPass(scene, camera));
    bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.36, 0.55, 0.9);
    composer.addPass(bloom);
    composer.addPass(new OutputPass());
  }

  const resize = (): void => {
    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    renderer.setSize(w, h, false);
    composer?.setPixelRatio(renderer.getPixelRatio());
    composer?.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    const scale = (h * renderer.getPixelRatio()) / (2 * Math.tan((FOV * Math.PI) / 360));
    sparks.setScale(scale);
    smoke.setScale(scale);
  };
  const ro = new ResizeObserver(resize);
  ro.observe(container);
  resize();

  /* ---------------------------------------------------------------- loop */
  let raf = 0;
  let running = false;
  let disposed = false;
  let last = 0;
  let time = 0;
  let sector: SectorId = 1;
  const sectorCbs: ((s: SectorId) => void)[] = [];
  const stat = { calls: 0, triangles: 0, fps: 60 };

  const step = (dt: number): void => {
    time += dt;
    player.update(dt);
    const pose = player.getPose();
    playerPos.set(pose.x, pose.y, pose.z);
    const s = sectorOfZ(pose.z);
    if (s !== sector) {
      sector = s;
      for (const cb of sectorCbs) cb(s);
    }
    // advance effect animations
    for (const [id, e0] of anims) {
      const def = FX_DEF[id];
      const e = e0 + dt;
      const prev = st[def.key];
      const p = Math.min(1, e / def.dur);
      st[def.key] = p;
      sectorOfFx(id).onFx(id, prev, p, dt, st);
      if (p >= 1) anims.delete(id);
      else anims.set(id, e);
    }
    // far sectors are hidden unless the doors in between are open (line of sight through both corridors)
    sectors[0]!.group.visible = pose.z > -43 || st.airlock > 0;
    sectors[2]!.group.visible = pose.z < -21 || st.shutters > 0;
    for (const sec of sectors) if (sec.group.visible) sec.update(dt, time, st);
    updateLights(pose.z);
    for (const sc of screens) sc.tick(time);
    tux.update(dt, time, pose);
    sparks.update(dt);
    smoke.update(dt);
    updateFocus();
    if (bracket.visible) bracketMat.opacity = 0.55 + 0.35 * Math.sin(time * 5);
  };

  const render = (): void => {
    renderer.info.reset();
    if (composer) composer.render();
    else renderer.render(scene, camera);
    stat.calls = renderer.info.render.calls;
    stat.triangles = renderer.info.render.triangles;
  };

  // Retina resolution with bloom is fill-rate bound on integrated GPUs (M3: ~31 fps at ratio 2,
  // 60 at ratio 1). Drop to ratio 1 once the frame rate stays low; never raise it again, so the
  // picture does not pump.
  let slowFor = 0;
  const adaptResolution = (raw: number): void => {
    const ratio = renderer.getPixelRatio();
    if (ratio <= 1 || raw <= 0 || raw > 0.25 || document.hidden) {
      slowFor = 0; // nothing to lower, or a hitch / hidden tab that says nothing about render cost
      return;
    }
    slowFor = stat.fps < 50 ? slowFor + raw : 0;
    if (slowFor < 1.5) return;
    slowFor = 0;
    stat.fps = 60; // restart the average on the new resolution
    renderer.setPixelRatio(1); // measured in WKWebView: 1.5 and 1.25 gain little (46-48 fps), 1 reaches 60
    resize();
  };

  const frame = (now: number): void => {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    const raw = (now - last) / 1000;
    last = now;
    if (raw > 0) stat.fps += (1 / raw - stat.fps) * 0.08;
    adaptResolution(raw);
    step(Math.min(0.1, Math.max(0, raw)));
    render();
  };

  const teleport = (s: SectorId): void => {
    const sp = SPAWNS[s];
    const tm = TERMINALS[s];
    const p = lookPose(sp.x, sp.z, tm.x, 1.6, tm.z + 0.4);
    player.setPose({ x: p.x, z: p.z, yaw: p.yaw, pitch: 0 });
  };
  teleport(1);
  step(0);

  const viewpoint = (s: SectorId, name?: string): PlayerPose => {
    switch (`${s}:${name ?? ''}`) {
      case '1:airlock':
        return lookPose(0.5, -12.4, 0.2, 2.1, -18);
      case '1:keypad':
        return lookPose(0.1, -15.4, 2.45, 1.4, -18);
      case '1:bridge':
        return lookPose(-2.4, -9.2, -4.5, 1.8, -13.2);
      case '2:vault':
        return lookPose(2.6, -30.6, 8, 2.0, -31.8);
      case '2:shutters':
        return lookPose(1.3, -36.3, 1.3, 1.9, -40);
      case '3:reactor':
        return lookPose(4.6, -51.4, REACTOR.x, 3.2, REACTOR.z);
      case '3:backup':
        return lookPose(-5.3, -56.0, -9.2, 1.3, -57);
      case '3:rack':
        return lookPose(6.6, -55.2, 10.4, 1.3, -56.6);
      case '3:drone':
        if (st.drone >= 0.8) return lookPose(4.0, -59.6, DRONE_CRASH.x, 0.3, DRONE_CRASH.z);
        {
          // live drone: stand ~4.5 m outside its orbit (reactor glow behind it), clamped into the room
          const dp = sectors[2]!.dronePos;
          if (dp) {
            const dx = dp.x - REACTOR.x;
            const dz = dp.z - REACTOR.z;
            const len = Math.hypot(dx, dz) || 1;
            const cx = Math.max(-10, Math.min(10, dp.x + (dx / len) * 4.5));
            const cz = Math.max(-66.5, Math.min(-47.5, dp.z + (dz / len) * 4.5));
            return lookPose(cx, cz, dp.x, dp.y, dp.z);
          }
        }
        return lookPose(9.0, -48.6, -2.5, 4.4, -60);
      default:
        break;
    }
    if (s === 1) return lookPose(0, -1.3, 0, 1.75, -12);
    if (s === 2) return lookPose(0, -24.9, 0, 1.9, -34);
    return lookPose(0, -47.0, REACTOR.x, 3.0, REACTOR.z);
  };

  const world: World = {
    canvas,
    start() {
      if (running || disposed) return;
      running = true;
      last = performance.now();
      raf = requestAnimationFrame(frame);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      running = false;
      cancelAnimationFrame(raf);
      ro.disconnect();
      player.dispose();
      if (document.pointerLockElement === canvas) document.exitPointerLock();
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
        const mats = m.material ? (Array.isArray(m.material) ? m.material : [m.material]) : [];
        for (const mat of mats) {
          const map = (mat as THREE.MeshBasicMaterial).map;
          if (map) map.dispose();
          mat.dispose();
        }
      });
      for (const tex of Object.values(T)) tex.dispose();
      sparks.dispose();
      smoke.dispose();
      composer?.dispose();
      renderer.dispose();
      canvas.remove();
    },
    setAnalogInput(input) {
      player.setAnalog(input);
    },
    setControlsEnabled(enabled) {
      player.setEnabled(enabled);
    },
    requestPointerLock() {
      player.requestLock();
    },
    isPointerLocked() {
      return player.isLocked();
    },
    onPointerLockChange(cb) {
      player.onLockChange(cb);
    },
    fx(id) {
      if (applied.has(id) || !FX_DEF[id]) return;
      applied.add(id);
      anims.set(id, 0);
    },
    pulse(id) {
      const block = PULSE_BLOCK[id];
      if (!block || applied.has(block)) return;
      sectors[Number(id[1]) - 1]!.pulse?.(id);
    },
    applyInstant(ids) {
      for (const id of ids) {
        const def = FX_DEF[id];
        if (!def) continue;
        applied.add(id);
        anims.delete(id);
        st[def.key] = 1;
      }
      if (!disposed) step(0);
    },
    hasFx(id) {
      return applied.has(id);
    },
    reset() {
      applied.clear();
      anims.clear();
      Object.assign(st, freshState());
      sparks.clear();
      smoke.clear();
      for (const s of sectors) s.reset();
      if (!disposed) step(0);
    },
    teleportToSector(s) {
      teleport(s);
    },
    getCurrentSector() {
      return sectorOfZ(player.getPose().z);
    },
    onSectorChange(cb) {
      sectorCbs.push(cb);
    },
    getFocused() {
      return focused ? focused.item : null;
    },
    onFocusChange(cb) {
      focusCbs.push(cb);
    },
    setTuxTalking(talking) {
      tux.talking = talking;
    },
    debug: {
      getPose: () => player.getPose(),
      setPose(p) {
        player.setPose(p);
        // keep derived state (sector, focus, lights) in sync even between frames
        if (!disposed) step(0);
      },
      viewpoint,
      finishAnimations() {
        for (const id of anims.keys()) st[FX_DEF[id].key] = 1;
        anims.clear();
        if (!disposed) step(0);
      },
      stats: () => ({ calls: stat.calls, triangles: stat.triangles, fps: Math.round(stat.fps * 10) / 10 }),
      alexScan: () => tux.ready,
    },
  };
  return world;
}
