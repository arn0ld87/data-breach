#!/usr/bin/env node
/**
 * Opens the game in a visible Chromium window and films the page while someone (or an
 * automation tool sending real key presses) plays it. Playwright records the page itself,
 * so no macOS screen-recording permission is needed.
 *
 *   node qa/record-run.mjs          # films until qa/recording/STOP exists
 *
 * While it runs it writes qa/recording/state.json (game state + player pose) about twice a
 * second. No screenshots: in a visible Chromium they make the window flicker. The video ends up as qa/recording/run.webm.
 * It only watches, except for the ASSIST file described below.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'qa', 'recording');
const PORT = Number(process.env.QA_PORT ?? 5189);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

const vite = spawn('npx', ['vite', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1', '--bypass-lock'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
let log = '';
vite.stdout.on('data', (d) => (log += d));
vite.stderr.on('data', (d) => (log += d));
for (let i = 0; i < 100 && !/Local:/.test(log); i++) await sleep(150);

const browser = await chromium.launch({
  headless: false,
  args: ['--force-renderer-accessibility', '--autoplay-policy=no-user-gesture-required', '--window-size=1280,800', '--window-position=60,60'],
});
const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, recordVideo: { dir: OUT, size: { width: 1280, height: 720 } } });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'load' });
console.log('recording');

const started = Date.now();
while (!existsSync(path.join(OUT, 'STOP')) && Date.now() - started < 40 * 60 * 1000) {
  try {
    const st = await page.evaluate(() => {
      const kb = window.__kb;
      if (!kb) return null;
      const s = kb.game.debugState();
      return {
        mode: s.mode,
        sector: s.sector,
        current: s.current,
        done: s.done.length,
        terminalOpen: s.terminalOpen,
        evidence: s.evidence,
        pose: kb.world.debug.getPose(),
        focus: document.activeElement?.className ?? '',
        input: document.querySelector('.term-input')?.value ?? '',
        tail: (document.querySelector('.term-out')?.innerText ?? '').split('\n').slice(-6),
        victory: !!document.querySelector('.victory:not(.hidden)'),
        menu: !!document.querySelector('.menu:not(.hidden)'),
      };
    });
    writeFileSync(path.join(OUT, 'state.json'), JSON.stringify({ t: Math.round((Date.now() - started) / 1000), errors, ...st }, null, 1));
    // Keys the outside tool cannot deliver to a background window (AltGr characters, Ctrl chords):
    // qa/recording/ASSIST holds one line, "type:<text>", "press:<key>" or "hold:<key>:<ms>", typed here instead.
    const assist = path.join(OUT, 'ASSIST');
    if (existsSync(assist)) {
      const line = readFileSync(assist, 'utf8').trim();
      rmSync(assist);
      if (line.startsWith('type:')) await page.keyboard.type(line.slice(5));
      else if (line.startsWith('press:')) await page.keyboard.press(line.slice(6));
      else if (line.startsWith('hold:')) {
        // "hold:<key>:<ms>": walking needs a key held down, which single key taps cannot do
        const [, key, ms] = line.split(':');
        await page.keyboard.down(key);
        await sleep(Math.min(3000, Number(ms) || 500));
        await page.keyboard.up(key);
      }
    }
  } catch {
    /* page busy: try again next tick */
  }
  await sleep(400);
}

await context.close();
await browser.close();
vite.kill();
const video = readdirSync(OUT).find((f) => f.endsWith('.webm'));
if (video) renameSync(path.join(OUT, video), path.join(OUT, 'run.webm'));
console.log(video ? 'saved qa/recording/run.webm' : 'no video written');
