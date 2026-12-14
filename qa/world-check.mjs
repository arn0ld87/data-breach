// Visual + behavioural self-check of the 3D world module (needs `npx vite --port 5199 --strictPort`).
//   node qa/world-check.mjs [shots] [tests] [--q=low|high] [--only=<substring>]
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const OUT = join(here, 'screenshots', 'world');
mkdirSync(OUT, { recursive: true });
const args = process.argv.slice(2);
const opt = (k, d) => (args.find((a) => a.startsWith(`--${k}=`)) ?? `--${k}=${d}`).split('=')[1];
const Q = opt('q', 'low');
const ONLY = opt('only', '');
const doShots = args.includes('shots') || !args.some((a) => !a.startsWith('--'));
const doTests = args.includes('tests') || !args.some((a) => !a.startsWith('--'));
const URL = `http://127.0.0.1:5199/world-harness.html?hud=0&q=${Q}`;

const errors = [];
let failed = 0;
const ok = (cond, msg, extra = '') => {
  if (!cond) failed++;
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}${extra ? '  ' + extra : ''}`);
};

async function launch() {
  const variants = [[], ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']];
  for (const extra of variants) {
    const browser = await chromium.launch({ args: extra });
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(`console: ${m.text()}`);
    });
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    await page.goto(URL);
    const good = await page
      .waitForFunction(() => !!window.world, null, { timeout: 20000 })
      .then(() => true)
      .catch(() => false);
    if (good) {
      console.log(`webgl ok with args [${extra.join(' ')}] quality=${Q}`);
      return { browser, page };
    }
    console.log(`no world with args [${extra.join(' ')}]: ${errors.join(' | ')}`);
    errors.length = 0;
    await browser.close();
  }
  throw new Error('could not get a WebGL context');
}

const frames = (page, n = 3) =>
  page.evaluate(
    (n) =>
      new Promise((res) => {
        const tick = () => (n-- <= 0 ? res() : requestAnimationFrame(tick));
        requestAnimationFrame(tick);
      }),
    n,
  );
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pose = (page) => page.evaluate(() => window.world.debug.getPose());

async function shot(page, name, sector, vp, settle = 400) {
  if (ONLY && !name.includes(ONLY)) return;
  await page.evaluate(([s, v]) => window.world.debug.setPose(window.world.debug.viewpoint(s, v)), [sector, vp]);
  await sleep(settle);
  await frames(page, 3);
  await page.screenshot({ path: join(OUT, `${Q}-${name}.png`) });
  const st = await page.evaluate(() => window.world.debug.stats());
  console.log(`shot ${Q}-${name}.png  calls=${st.calls} tris=${st.triangles} fps=${st.fps}`);
}

const VIEWS = [
  [1, undefined, 's1-overview'],
  [1, 'airlock', 's1-airlock'],
  [1, 'bridge', 's1-bridge'],
  [2, undefined, 's2-overview'],
  [2, 'vault', 's2-vault'],
  [2, 'shutters', 's2-shutters'],
  [3, undefined, 's3-overview'],
  [3, 'reactor', 's3-reactor'],
  [3, 'rack', 's3-rack'],
  [3, 'drone', 's3-drone'],
  [3, 'backup', 's3-backup'],
];
const FX_VIEWS = [
  ['S1_CODE_ACCEPTED', 1, 'airlock'],
  ['S1_POWER_ON', 1, 'bridge', [1, undefined]],
  ['S1_AIRLOCK_OPEN', 1, 'airlock'],
  ['S2_FRAGMENT_1', 2, 'vault'],
  ['S2_FRAGMENT_2', 2, 'vault'],
  ['S2_FRAGMENT_3', 2, 'vault'],
  ['S2_VAULT_OPEN', 2, 'vault'],
  ['S2_SCRIPT_ARMED', 2, 'shutters'],
  ['S2_SHUTTERS_OPEN', 2, 'shutters'],
  ['S3_DRONE_TAGGED', 3, 'drone'],
  ['S3_DRONE_DOWN', 3, 'drone'],
  ['S3_MINER_DOWN', 3, 'rack'],
  ['S3_DISK_FREED', 3, 'backup'],
  ['S3_BACKUP_RESTORED', 3, 'backup'],
  ['S3_REACTOR_STABLE', 3, 'reactor', [3, undefined]],
];
// [pulse, sector, viewpoint, ms after trigger, effects applied beforehand]
const PULSE_VIEWS = [
  ['S1_KEYPAD_DENIED', 1, 'keypad', 100, []],
  ['S2_VAULT_DENIED', 2, 'vault', 100, ['S2_FRAGMENT_1']],
  ['S3_DRONE_AGITATED', 3, 'drone', 300, ['S3_DRONE_TAGGED']],
  ['S3_RACK_SURGE', 3, 'rack', 300, []],
  ['S3_REACTOR_SURGE', 3, 'reactor', 300, []],
];
const ALL_FX = ['S1_CODE_ACCEPTED', 'S1_POWER_ON', 'S1_AIRLOCK_OPEN', 'S2_FRAGMENT_1', 'S2_FRAGMENT_2', 'S2_FRAGMENT_3', 'S2_VAULT_OPEN', 'S2_SCRIPT_ARMED', 'S2_SHUTTERS_OPEN', 'S3_DRONE_TAGGED', 'S3_DRONE_DOWN', 'S3_MINER_DOWN', 'S3_DISK_FREED', 'S3_BACKUP_RESTORED', 'S3_REACTOR_STABLE'];
const NEW_FX = ['S2_SCRIPT_ARMED', 'S3_DRONE_TAGGED', 'S3_DISK_FREED'];
const PULSE_BLOCK = { S1_KEYPAD_DENIED: 'S1_AIRLOCK_OPEN', S2_VAULT_DENIED: 'S2_VAULT_OPEN', S3_DRONE_AGITATED: 'S3_DRONE_DOWN', S3_RACK_SURGE: 'S3_MINER_DOWN', S3_REACTOR_SURGE: 'S3_REACTOR_STABLE' };

async function shots(page) {
  await page.evaluate(() => window.world.reset());
  for (const [s, v, name] of VIEWS) await shot(page, `00-initial-${name}`, s, v);
  // pulses (state is still the initial one here)
  let pi = 1;
  for (const [pulse, s, v, delay, pre] of PULSE_VIEWS) {
    const name = `P${pi++}-${pulse}`;
    if (!ONLY || name.includes(ONLY)) {
      await page.evaluate((pre) => window.world.applyInstant(pre), pre);
      await page.evaluate(([s, v]) => window.world.debug.setPose(window.world.debug.viewpoint(s, v)), [s, v]);
      await sleep(300);
      await page.evaluate((p) => window.world.pulse(p), pulse);
      await sleep(delay);
      // the drone keeps moving: re-aim at it right before the shot
      if (v === 'drone') await page.evaluate(([s, v]) => window.world.debug.setPose(window.world.debug.viewpoint(s, v)), [s, v]);
      await page.screenshot({ path: join(OUT, `${Q}-${name}.png`) });
      console.log(`shot ${Q}-${name}.png (+${delay}ms)`);
      await sleep(3300 - delay);
      if (v === 'vault') {
        await frames(page, 3);
        await page.screenshot({ path: join(OUT, `${Q}-${name}-after.png`) });
      }
    }
    await page.evaluate(() => window.world.reset());
  }
  let i = 1;
  for (const [fx, s, v, extra] of FX_VIEWS) {
    const n = String(i++).padStart(2, '0');
    if (ONLY && !`${n}-${fx}`.includes(ONLY) && !ONLY.startsWith('mid')) {
      await page.evaluate((fx) => window.world.applyInstant([fx]), fx);
      continue;
    }
    await page.evaluate(([s, v]) => window.world.debug.setPose(window.world.debug.viewpoint(s, v)), [s, v]);
    await page.evaluate((fx) => window.world.fx(fx), fx);
    // mid-animation frame (particles etc.)
    const t0 = Date.now();
    await page.waitForFunction(() => true, null, { timeout: 1000 });
    await sleep(Q === 'low' ? 1500 : 1700);
    if (v === 'drone') await page.evaluate(([s, v]) => window.world.debug.setPose(window.world.debug.viewpoint(s, v)), [s, v]);
    await sleep(100);
    await page.screenshot({ path: join(OUT, `${Q}-${n}-${fx}-mid.png`) });
    console.log(`shot ${Q}-${n}-${fx}-mid.png (+${Date.now() - t0}ms)`);
    await page.evaluate(() => window.world.debug.finishAnimations());
    await shot(page, `${n}-${fx}-done`, s, v, 500);
    if (extra) await shot(page, `${n}-${fx}-done-overview`, extra[0], extra[1], 300);
  }
  // corridor + tux talking + end state overviews
  await page.evaluate(() => window.world.setTuxTalking(true));
  for (const [s, v, name] of VIEWS) await shot(page, `99-final-${name}`, s, v);
  await page.evaluate(() => {
    window.world.setTuxTalking(false);
    window.world.debug.setPose({ x: 0, z: -21, yaw: 0, pitch: 0 });
  });
  await sleep(400);
  if (!ONLY || 'corridor'.includes(ONLY)) await page.screenshot({ path: join(OUT, `${Q}-99-final-corridor1.png`) });
  const st = await page.evaluate(() => window.world.debug.stats());
  console.log('stats (final state, corridor):', JSON.stringify(st));
}

/** Hold a key until the pose stops changing (or timeout). Returns the final pose. */
async function walk(page, key, maxMs = 12000) {
  await page.keyboard.down(key);
  let prev = await pose(page);
  let still = 0;
  const t0 = Date.now();
  while (Date.now() - t0 < maxMs) {
    await sleep(250);
    const p = await pose(page);
    if (Math.hypot(p.x - prev.x, p.z - prev.z) < 0.004) {
      if (++still >= 3) break;
    } else still = 0;
    prev = p;
  }
  await page.keyboard.up(key);
  await sleep(150);
  return pose(page);
}
const setPose = (page, p) => page.evaluate((p) => window.world.debug.setPose(p), p);

async function tests(page) {
  const w = (fn, arg) => page.evaluate(fn, arg);
  await w(() => window.world.reset());
  await w(() => window.world.teleportToSector(1));
  const sp = await pose(page);
  ok(Math.abs(sp.y - 1.65) < 1e-6 && Math.abs(sp.z + 2) < 1e-6, 'spawn sector 1 at eye height', JSON.stringify(sp));

  // --- walls of sector 1 (W = forward along yaw) ---
  const R = 0.35;
  const wall = async (name, start, check) => {
    await setPose(page, start);
    const p = await walk(page, 'w');
    ok(check(p), `collision: ${name}`, `-> x=${p.x.toFixed(3)} z=${p.z.toFixed(3)}`);
  };
  await wall('S1 back wall (+Z)', { x: 0, z: -3, yaw: Math.PI, pitch: 0 }, (p) => p.z <= -R + 0.01 && p.z > -1);
  await wall('S1 west wall / shelf', { x: -5, z: -11.6, yaw: Math.PI / 2, pitch: 0 }, (p) => p.x >= -8 + R - 0.01 && p.x < -6.5);
  await wall('S1 east wall', { x: 5, z: -11.6, yaw: -Math.PI / 2, pitch: 0 }, (p) => p.x <= 8 - R + 0.01 && p.x > 6.5);
  await wall('S1 closed airlock', { x: 0, z: -14, yaw: 0, pitch: 0 }, (p) => p.z >= -18 + R - 0.01 && p.z < -17);
  await wall('S1 closed airlock (diagonal slide)', { x: -1.2, z: -15, yaw: -0.5, pitch: 0 }, (p) => p.z >= -18 + R - 0.01);
  await wall('S1 corner run (shift)', { x: 6, z: -16, yaw: -Math.PI / 4, pitch: 0 }, (p) => p.z >= -18 + R - 0.01 && p.x <= 8 - R + 0.01);
  ok((await w(() => window.world.getCurrentSector())) === 1, 'still in sector 1 with closed airlock');
  // run with shift against the airlock
  await setPose(page, { x: 0.3, z: -10, yaw: 0, pitch: 0 });
  await page.keyboard.down('ShiftLeft');
  let p = await walk(page, 'ArrowUp');
  await page.keyboard.up('ShiftLeft');
  ok(p.z >= -18 + R - 0.01 && p.z < -17, 'collision: running (Shift+ArrowUp) into closed airlock', `z=${p.z.toFixed(3)}`);
  // terminal console collider
  await wall('S1 terminal console', { x: 2.4, z: -5, yaw: 0, pitch: 0 }, (p) => p.z >= -8.2 + 0.4 + R - 0.02 && p.z < -7);

  // --- controls disabled => no movement ---
  await setPose(page, { x: 0, z: -5, yaw: 0, pitch: 0 });
  await w(() => window.world.setControlsEnabled(false));
  await page.keyboard.down('w');
  await sleep(700);
  await page.keyboard.up('w');
  p = await pose(page);
  ok(Math.abs(p.z + 5) < 1e-3, 'controls disabled: W ignored');
  await w(() => window.world.setControlsEnabled(true));
  // key events from inputs are ignored
  await w(() => {
    const i = document.createElement('input');
    i.id = 'probe';
    document.body.appendChild(i);
    i.focus();
  });
  await page.keyboard.down('w');
  await sleep(600);
  await page.keyboard.up('w');
  p = await pose(page);
  ok(Math.abs(p.z + 5) < 1e-3, 'W typed into an <input> is ignored');
  await w(() => document.getElementById('probe').remove());

  // --- focus ids ---
  const focusCases = [
    ['s1-terminal', { x: 2.4, z: -6.2, yaw: 0, pitch: -0.05 }],
    ['s1-bridge', { x: -4.5, z: -10.8, yaw: 0, pitch: 0 }],
    ['s1-airlock', { x: 0, z: -16, yaw: 0, pitch: 0 }],
    ['s1-airlock', { x: 2.45, z: -16.4, yaw: 0, pitch: -0.15 }],
    ['s2-terminal', { x: -2.2, z: -28.6, yaw: 0, pitch: -0.05 }],
    ['s2-vault', { x: 5.2, z: -32, yaw: -Math.PI / 2, pitch: 0 }],
    ['s2-shutters', { x: 0, z: -38, yaw: 0, pitch: 0 }],
    ['s3-terminal', { x: -2.6, z: -50.5, yaw: 0, pitch: -0.05 }],
    ['s3-rack', { x: 8.2, z: -56.55, yaw: -Math.PI / 2, pitch: -0.1 }],
    ['s3-backup', { x: -7.0, z: -57, yaw: Math.PI / 2, pitch: 0 }],
    ['s3-reactor', { x: 0, z: -52.6, yaw: 0, pitch: 0.2 }],
  ];
  for (const [id, ps] of focusCases) {
    await setPose(page, ps);
    await frames(page, 2);
    const f = await w(() => window.world.getFocused());
    ok(f && f.id === id, `focus ${id}`, f ? `${f.id} / ${f.kind} / ${f.label}` : 'null');
  }
  await setPose(page, { x: 0, z: -9, yaw: 0, pitch: 0 });
  await frames(page, 2);
  ok((await w(() => window.world.getFocused())) === null, 'focus null when nothing in range (airlock 9 m away)');
  const flog = await w(() => window.focusLog);
  ok(flog.every((v, i) => i === 0 || v !== flog[i - 1]), 'onFocusChange fires only on change', `${flog.length} events`);

  // --- airlock: open and walk through ---
  await w(() => window.world.reset());
  await w(() => (window.sectorLog.length = 0));
  await setPose(page, { x: 0, z: -15, yaw: 0, pitch: 0 });
  await w(() => window.world.fx('S1_AIRLOCK_OPEN'));
  ok(await w(() => window.world.hasFx('S1_AIRLOCK_OPEN')), 'hasFx after fx()');
  p = await walk(page, 'w', 5000); // door still opening while we push against it
  await w(() => window.world.debug.finishAnimations());
  p = await walk(page, 'w', 25000);
  ok(p.z < -24 && p.z >= -40 + R - 0.01, 'walked through open airlock, stopped by closed shutters', `z=${p.z.toFixed(3)}`);
  let log = await w(() => window.sectorLog.slice());
  ok(log.length === 1 && log[0] === 2, 'onSectorChange fired once with 2', JSON.stringify(log));
  ok((await w(() => window.world.getCurrentSector())) === 2, 'getCurrentSector === 2');

  // --- sector 2 walls ---
  await wall('S2 west lockers / laser grid', { x: -4, z: -32, yaw: Math.PI / 2, pitch: 0 }, (p) => p.x >= -6.8 + R - 0.01);
  await wall('S2 vault (east)', { x: 4, z: -32, yaw: -Math.PI / 2, pitch: 0 }, (p) => p.x <= 6.7 - R + 0.01);
  await wall('S2 east wall', { x: 4, z: -38.6, yaw: -Math.PI / 2, pitch: 0 }, (p) => p.x <= 8 - R + 0.01);
  await wall('S2 closed shutters', { x: 0.2, z: -36, yaw: 0, pitch: 0 }, (p) => p.z >= -40 + R - 0.01 && p.z < -39);

  // --- shutters: mid-animation still blocked, then passable ---
  await setPose(page, { x: 0, z: -38, yaw: 0, pitch: 0 });
  await w(() => window.world.fx('S2_SHUTTERS_OPEN'));
  await w(() => window.world.debug.finishAnimations());
  p = await walk(page, 'w', 30000);
  // the reactor platform (circle) deflects the player; he must end inside sector 3 bounds
  ok(p.z < -46 && p.z >= -68 + R - 0.01 && Math.abs(p.x) <= 11 - R + 0.01, 'walked through open shutters into sector 3', `x=${p.x.toFixed(2)} z=${p.z.toFixed(2)}`);
  log = await w(() => window.sectorLog.slice());
  ok(log.length === 2 && log[1] === 3, 'onSectorChange fired with 3', JSON.stringify(log));
  const d = Math.hypot(p.x - 0, p.z + 57);
  ok(d >= 3.5 + R - 0.02, 'player kept off the reactor platform', `dist=${d.toFixed(2)}`);

  // --- sector 3 walls ---
  await wall('S3 reactor platform (head-on)', { x: 0, z: -50, yaw: 0, pitch: 0 }, (p) => Math.hypot(p.x, p.z + 57) >= 3.5 + R - 0.02);
  await wall('S3 far wall', { x: 5.5, z: -60, yaw: 0, pitch: 0 }, (p) => p.z >= -68 + R - 0.01 && p.z < -66);
  await wall('S3 east racks', { x: 6, z: -57, yaw: -Math.PI / 2, pitch: 0 }, (p) => p.x <= 10.45 - 0.5 - R + 0.02);
  await wall('S3 west wall', { x: -6, z: -50.5, yaw: Math.PI / 2, pitch: 0 }, (p) => p.x >= -11 + R - 0.01);
  await wall('S3 backup pillar', { x: -6, z: -57, yaw: Math.PI / 2, pitch: 0 }, (p) => p.x >= -8.65 + R - 0.02);

  // --- effects: idempotent, instant, reset, sounds ---
  await w(() => window.world.reset());
  ok(!(await w(() => window.world.hasFx('S1_AIRLOCK_OPEN'))), 'reset clears hasFx');
  await setPose(page, { x: 0, z: -14, yaw: 0, pitch: 0 });
  p = await walk(page, 'w');
  ok(p.z >= -18 + R - 0.01, 'airlock solid again after reset', `z=${p.z.toFixed(3)}`);
  await w(() => window.world.applyInstant(['S1_CODE_ACCEPTED', 'S1_POWER_ON', 'S1_AIRLOCK_OPEN', 'S2_SHUTTERS_OPEN']));
  ok(await w(() => window.world.hasFx('S2_SHUTTERS_OPEN')), 'applyInstant sets hasFx');
  await setPose(page, { x: 0, z: -17, yaw: 0, pitch: 0 });
  p = await walk(page, 'w', 30000);
  ok(p.z < -46, 'applyInstant opened both doors (walked 1 -> 3)', `z=${p.z.toFixed(2)}`);
  await w(() => (window.sounds.length = 0));
  await setPose(page, await w(() => window.world.debug.viewpoint(3, 'drone')));
  await w(() => {
    window.world.fx('S3_DRONE_DOWN');
    window.world.fx('S3_DRONE_DOWN');
  });
  await page.waitForFunction(() => window.sounds.includes('explosion'), null, { timeout: 60000 }).catch(() => undefined);
  const snd = await w(() => window.sounds.slice());
  ok(snd.filter((s) => s === 'explosion').length === 1, 'drone impact fires onSound("explosion") exactly once', JSON.stringify(snd));
  await setPose(page, { x: 0, z: -48, yaw: Math.PI, pitch: 0 });
  await w(() => (window.sounds.length = 0));
  p = await walk(page, 's', 4000);
  ok((await w(() => window.sounds.filter((s) => s === 'footstep').length)) >= 1, 'footstep sound while walking');
  ok(p.z < -48, 'S (backwards) moves the player', `z=${p.z.toFixed(2)}`);

  // --- bounds fuzz: random walking for a while, pose must always stay inside the facility ---
  await w(() => window.world.reset());
  await w(() => window.world.applyInstant(['S1_AIRLOCK_OPEN', 'S2_SHUTTERS_OPEN']));
  await w(() => window.world.teleportToSector(2));
  const keys = ['w', 'a', 's', 'd', 'ArrowUp', 'ArrowLeft'];
  let inside = true;
  let worst = '';
  for (let i = 0; i < 26; i++) {
    await setPose(page, { yaw: Math.random() * 6.28 });
    const k = keys[i % keys.length];
    await page.keyboard.down('ShiftLeft');
    await page.keyboard.down(k);
    await sleep(500);
    await page.keyboard.up(k);
    await page.keyboard.up('ShiftLeft');
    const q = await pose(page);
    const inS1 = q.x >= -8 + R - 0.02 && q.x <= 8 - R + 0.02 && q.z <= -R + 0.02 && q.z >= -18;
    const inC = Math.abs(q.x) <= 2 - R + 0.02 && ((q.z <= -18 && q.z >= -24) || (q.z <= -40 && q.z >= -46));
    const inS2 = q.x >= -8 + R - 0.02 && q.x <= 8 - R + 0.02 && q.z <= -24 && q.z >= -40;
    const inS3 = Math.abs(q.x) <= 11 - R + 0.02 && q.z <= -46 && q.z >= -68 + R - 0.02;
    if (!(inS1 || inC || inS2 || inS3) || Math.abs(q.y - 1.65) > 1e-6) {
      inside = false;
      worst = JSON.stringify(q);
    }
  }
  ok(inside, 'random run fuzz: pose always inside facility, y constant', worst);
  const st = await w(() => window.world.debug.stats());
  ok(st.calls > 0 && st.triangles > 0, 'debug.stats', JSON.stringify(st));

  // --- new persistent effects: idempotent, covered by hasFx / applyInstant / reset / finishAnimations ---
  await w(() => window.world.reset());
  for (const id of NEW_FX) {
    ok(!(await w((id) => window.world.hasFx(id), id)), `${id}: not applied after reset`);
    await w((id) => {
      window.world.fx(id);
      window.world.fx(id);
    }, id);
    ok(await w((id) => window.world.hasFx(id), id), `${id}: hasFx after fx() (called twice, idempotent)`);
    await w(() => window.world.debug.finishAnimations());
    await w((id) => window.world.fx(id), id);
    ok(await w((id) => window.world.hasFx(id), id), `${id}: still applied after finishAnimations + fx() again`);
    await w(() => window.world.reset());
    ok(!(await w((id) => window.world.hasFx(id), id)), `${id}: reset clears hasFx`);
    await w((ids) => window.world.applyInstant(ids), [id]);
    ok(await w((id) => window.world.hasFx(id), id), `${id}: applyInstant sets hasFx`);
    await w(() => window.world.reset());
  }
  await w((ids) => window.world.applyInstant(ids), ['S3_DRONE_DOWN', 'S3_DRONE_TAGGED']);
  await frames(page, 3);
  ok((await w(() => window.world.hasFx('S3_DRONE_TAGGED'))) && (await w(() => window.world.hasFx('S3_DRONE_DOWN'))), 'S3_DRONE_TAGGED after S3_DRONE_DOWN (instant) is accepted');
  await w(() => window.world.reset());
  // viewpoint names the game uses for its camera cuts
  const vps = await w(() => [
    window.world.debug.viewpoint(2, 'shutters'),
    window.world.debug.viewpoint(3, 'drone'),
    window.world.debug.viewpoint(3, 'backup'),
  ]);
  ok(vps.every((p) => Object.values(p).every((v) => Number.isFinite(v)) && p.z < -30), 'viewpoints 2/shutters, 3/drone, 3/backup resolve to finite poses', JSON.stringify(vps.map((p) => [p.x, p.z].map((v) => +v.toFixed(1)))));

  // --- pulses: no state, restartable, no-op after their effect ---
  await w(() => window.world.reset());
  const snap = () => w((ids) => ids.map((id) => window.world.hasFx(id)), ALL_FX);
  await w(() => window.world.applyInstant(['S2_FRAGMENT_1', 'S2_FRAGMENT_2']));
  const before = await snap();
  for (const pulse of Object.keys(PULSE_BLOCK)) {
    await w((p) => {
      window.world.pulse(p);
      window.world.pulse(p); // restart while running
    }, pulse);
    await sleep(250);
    const mid = await snap();
    await w(() => window.world.debug.finishAnimations());
    await sleep(3300);
    const after = await snap();
    ok(JSON.stringify(mid) === JSON.stringify(before) && JSON.stringify(after) === JSON.stringify(before), `pulse ${pulse}: hasFx unchanged for all ${ALL_FX.length} ids (running and finished)`);
  }
  await w(() => window.world.reset());
  for (const [pulse, block] of Object.entries(PULSE_BLOCK)) {
    await w((b) => window.world.applyInstant([b]), block);
    const r = await w((p) => {
      try {
        window.world.pulse(p);
        window.world.pulse(p);
        return 'ok';
      } catch (e) {
        return String(e);
      }
    }, pulse);
    await frames(page, 5);
    ok(r === 'ok' && (await w((b) => window.world.hasFx(b), block)), `pulse ${pulse}: no-op (no exception) once ${block} is applied`);
    await w(() => window.world.reset());
  }
  // pulse running while its blocking effect arrives, and a pulse right after reset
  await w(() => {
    window.world.pulse('S3_DRONE_AGITATED');
    window.world.pulse('S2_VAULT_DENIED');
    window.world.pulse('S1_KEYPAD_DENIED');
    window.world.pulse('S3_RACK_SURGE');
    window.world.pulse('S3_REACTOR_SURGE');
    window.world.applyInstant(['S3_DRONE_DOWN', 'S2_VAULT_OPEN', 'S1_AIRLOCK_OPEN', 'S3_MINER_DOWN', 'S3_REACTOR_STABLE']);
    window.world.reset();
    window.world.pulse('S3_REACTOR_SURGE');
    window.world.pulse('nonsense');
  });
  await sleep(2500);
  await w(() => window.world.reset());
  ok(true, 'pulses survive being overtaken by their effect / reset / unknown ids');
}

const { browser, page } = await launch();
try {
  await sleep(1200);
  if (doShots) await shots(page);
  if (doTests) await tests(page);
} finally {
  ok(errors.length === 0, 'zero console errors / page errors', errors.slice(0, 5).join(' | '));
  await browser.close();
}
console.log(failed ? `\n${failed} FAILED` : '\nALL PASSED');
process.exit(failed ? 1 : 0);
