// Headless audio smoke test. Requires: `npx vite --port 5198 --strictPort` and qa/audio-harness.html.
import { chromium } from 'playwright';

const URL = 'http://127.0.0.1:5198/qa/audio-harness.html';
const SFX = ['key','enter','error','success','unlock','door','powerup','spark','explosion','vault','tux','footstep','ui-open','ui-close','sector','victory'];
const MODES = ['tense', 'calm', 'victory', 'off'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const failures = [];
const fail = (m) => { failures.push(m); console.error('FAIL', m); };

const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(String(e)));

await page.goto(URL);
await page.waitForFunction(() => window.harnessReady === true, null, { timeout: 15000 });

// before init: everything must be a safe no-op
await page.evaluate(() => { window.audio.play('key'); window.audio.setAlarm(true); window.audio.setAmbient('tense'); window.audio.setMuted(true); window.audio.setMuted(false); });

await page.evaluate(() => window.audio.init());
await page.evaluate(() => window.audio.init()); // idempotent

for (const n of SFX) { await page.evaluate((x) => window.audio.play(x), n); await sleep(120); }
// stress: rate limit + voice cap
await page.evaluate(() => { for (let i = 0; i < 200; i++) { window.audio.play('key'); window.audio.play('footstep'); window.audio.play('spark'); } });
await sleep(300);
await page.evaluate(() => window.audio.setAlarm(true)); await sleep(1500);
await page.evaluate(() => window.audio.setAlarm(false)); await sleep(500);
for (const m of MODES) { await page.evaluate((x) => window.audio.setAmbient(x), m); await sleep(700); }
await page.evaluate(() => window.audio.setAmbient('calm'));
await page.evaluate(() => window.audio.setMuted(true)); await sleep(300);
const muted = await page.evaluate(() => window.audio.isMuted());
if (!muted) fail('isMuted() should be true');
await page.evaluate(() => window.audio.setMuted(false)); await sleep(300);
await sleep(3000);

const ctxInfo = await page.evaluate(() => ({ count: window.__ctxs.length, state: window.__ctxs[0]?.state }));
console.log('AudioContext instances:', ctxInfo.count, 'state:', ctxInfo.state);
if (ctxInfo.count !== 1) fail('expected exactly 1 AudioContext, got ' + ctxInfo.count);
if (ctxInfo.state !== 'running') fail('AudioContext state is ' + ctxInfo.state);

// Offline render peaks
const peaks = {};
const durations = { door: 2, powerup: 1.8, explosion: 1.8, vault: 1.2, victory: 5.5, sector: 1.4, unlock: 0.8, success: 0.9, tux: 0.5, error: 0.3, key: 0.1, enter: 0.15, spark: 0.3, footstep: 0.2, 'ui-open': 0.3, 'ui-close': 0.3 };
for (const n of SFX) {
  const r = await page.evaluate(([x, d]) => window.renderPeak(x, d), [n, durations[n]]);
  peaks[n] = r;
  const bad = !(r.peak > 0.01 && r.peak < 1.0);
  console.log(`${bad ? 'FAIL' : 'ok  '} ${n.padEnd(9)} peak=${r.peak.toFixed(3)} rms=${r.rms.toFixed(4)}`);
  if (bad) fail(`${n} peak out of range: ${r.peak}`);
}
for (const m of ['tense', 'calm', 'victory']) {
  const r = await page.evaluate((x) => window.renderPeak(null, 6, x), m);
  const bad = !(r.peak > 0.005 && r.peak < 1.0);
  console.log(`${bad ? 'FAIL' : 'ok  '} ambient:${m.padEnd(7)} peak=${r.peak.toFixed(3)} rms=${r.rms.toFixed(4)}`);
  if (bad) fail(`ambient ${m} peak out of range: ${r.peak}`);
}

{
  const r = await page.evaluate(() => window.renderPeak('alarm', 4));
  const bad = !(r.peak > 0.01 && r.peak < 1.0);
  console.log(`${bad ? 'FAIL' : 'ok  '} alarm     peak=${r.peak.toFixed(3)} rms=${r.rms.toFixed(4)}`);
  if (bad) fail('alarm peak out of range: ' + r.peak);
}

if (errors.length) fail('console/page errors: ' + errors.join(' | '));
await browser.close();
if (failures.length) { console.error(`\n${failures.length} failure(s)`); process.exit(1); }
console.log('\naudio-check: all OK');
