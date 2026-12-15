#!/usr/bin/env node
/**
 * End-to-end QA for Data Breach.
 *
 * Starts the Vite dev server, drives the game in headless Chromium like a player would
 * (real key presses in the terminal, real WASD walking through opened doors), asserts the
 * win conditions and 3D reactions, checks for console errors and writes screenshots to
 * qa/screenshots/.
 *
 *   npm run qa                 # full run, high quality rendering
 *   QA_QUALITY=low npm run qa  # faster software rendering
 */
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = path.join(ROOT, 'qa', 'screenshots');
const PORT = Number(process.env.QA_PORT ?? 5187);
const QUALITY = process.env.QA_QUALITY ?? 'high';
const URL = `http://127.0.0.1:${PORT}/${QUALITY === 'low' ? '?quality=low' : ''}`;

const results = [];
const problems = [];
function ok(name, cond, detail = '') {
  results.push({ name, pass: !!cond, detail });
  console.log(`${cond ? '  ✓' : '  ✗'} ${name}${detail ? ` — ${detail}` : ''}`);
  if (!cond) problems.push(name + (detail ? ` (${detail})` : ''));
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function startServer() {
  const proc = spawn('npx', ['vite', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1', '--bypass-lock'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  proc.stdout.on('data', (d) => (out += d));
  proc.stderr.on('data', (d) => (out += d));
  for (let i = 0; i < 100; i++) {
    if (/Local:/.test(out)) return proc;
    if (proc.exitCode !== null) throw new Error(`vite exited: ${out}`);
    await sleep(150);
  }
  throw new Error(`vite did not start: ${out}`);
}

/** Solutions typed by the "player", per sector. Entries may be [command, password]. */
const SOLUTIONS = {
  1: [
    ['s1-pwd', 'pwd'],
    ['s1-ls', 'ls'],
    ['s1-cat', 'cat README.txt'],
    ['s1-cd', 'cd /srv/storage'],
    ['s1-hidden', 'ls -la maintenance'],
    ['s1-code', 'cat maintenance/.access_code', 'S1_CODE_ACCEPTED'],
    ['s1-mkdir', 'mkdir /srv/airlock/config'],
    ['s1-cp', 'cp /opt/backup/airlock.conf.bak /srv/airlock/config/'],
    ['s1-mv', 'mv /srv/airlock/config/airlock.conf.bak /srv/airlock/config/airlock.conf', 'S1_POWER_ON'],
    ['s1-open', 'airlock open 7391', 'S1_AIRLOCK_OPEN'],
  ],
  2: [
    ['s2-grep', 'grep KEYFRAG_A /var/log/security/auth.log', 'S2_FRAGMENT_1'],
    ['s2-find', 'find / -name "*.frag"'],
    ['s2-fragb', 'cat /usr/share/misc/.cache/beta.frag', 'S2_FRAGMENT_2'],
    ['s2-pipe', 'grep -r KEYFRAG_C /var/log | tail -n 1', 'S2_FRAGMENT_3'],
    ['s2-vault', 'vault unlock K9X-7QM-T4Z', 'S2_VAULT_OPEN'],
    ['s2-head', 'head /opt/vault/repair_shutters.sh'],
    ['s2-chmod', 'chmod +x /opt/vault/repair_shutters.sh'],
    ['s2-run', '/opt/vault/repair_shutters.sh', 'S2_SHUTTERS_OPEN'],
  ],
  3: [
    ['s3-tailf', 'tail -f /var/log/reactor.log'],
    ['s3-ps', 'ps aux'],
    ['s3-kill', 'kill -9 6660', 'S3_DRONE_DOWN'],
    ['s3-sudo', 'sudo kill -9 7421', 'S3_MINER_DOWN', 'kernel09'],
    ['s3-df', 'df -h'],
    ['s3-du', 'du -sh /var/*'],
    ['s3-rm', 'sudo rm /var/crash/rogue_daemon.core'],
    ['s3-wc', 'wc -l /backup/MANIFEST.txt'],
    ['s3-tar', 'tar -xzf /backup/core_backup.tar.gz -C /opt/reactor', 'S3_BACKUP_RESTORED'],
    ['s3-restart', 'sudo systemctl restart reactor', 'S3_REACTOR_STABLE'],
  ],
};

async function main() {
  rmSync(SHOTS, { recursive: true, force: true });
  mkdirSync(SHOTS, { recursive: true });
  const server = await startServer();
  const browser = await chromium.launch({
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--mute-audio'],
  });
  const consoleErrors = [];
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    page.on('console', (m) => {
      if (m.type() === 'error') consoleErrors.push(m.text());
    });
    page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message}`));
    page.on('requestfailed', (r) => consoleErrors.push(`requestfailed: ${r.url()}`));
    page.on('response', (r) => {
      if (r.status() >= 400) consoleErrors.push(`http ${r.status()}: ${r.url()}`);
    });

    const shot = async (name) => {
      await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
    };
    const state = () => page.evaluate(() => window.__kb.game.debugState());
    const hasFx = (id) => page.evaluate((i) => window.__kb.world.hasFx(i), id);
    const pose = () => page.evaluate(() => window.__kb.world.debug.getPose());
    const setView = (sector, name) => page.evaluate(([s, n]) => window.__kb.world.debug.setPose(window.__kb.world.debug.viewpoint(s, n)), [sector, name]);
    const waitFor = async (fn, arg, timeout = 15000) => {
      try {
        await page.waitForFunction(fn, arg, { timeout });
        return true;
      } catch {
        return false;
      }
    };
    const waitCine = () => waitFor(() => !document.querySelector('.cine:not(.hidden)'), null, 20000);
    const termText = () => page.evaluate(() => document.querySelector('.term-out')?.innerText ?? '');
    const typeLine = async (line) => {
      await page.keyboard.type(line, { delay: 4 });
      await page.keyboard.press('Enter');
      await sleep(60);
    };

    // ------------------------------------------------------------ start screen
    console.log('\n[1] Start screen');
    await page.goto(URL, { waitUntil: 'load' });
    ok('game boots (window.__kb present)', await waitFor(() => !!window.__kb, null, 30000));
    await sleep(1500);
    await shot('01-startscreen');
    ok('menu visible with title', await page.evaluate(() => document.querySelector('.logo')?.textContent === 'DATABREACH'));
    ok('no "Fortsetzen" without savegame', (await page.locator('.menu .btn', { hasText: 'Fortsetzen' }).count()) === 0);

    // ---------------------------------------------------------------- sector 1
    console.log('\n[2] Sector 1 – Storage Bay');
    await page.locator('.menu .btn', { hasText: 'Neues Spiel' }).click();
    await sleep(2600); // rogue_daemon is the second followed line (700 ms apart); leave room for a slow headless frame rate
    let s = await state();
    ok('new game starts in sector 1', s.mode === 'play' && s.sector === 1 && s.current === 's1-pwd', JSON.stringify({ mode: s.mode, sector: s.sector, current: s.current }));
    await shot('02-sector1-spawn');
    for (const vp of ['airlock', 'bridge']) {
      await setView(1, vp);
      await sleep(500);
      await shot(`02-sector1-${vp}-before`);
    }

    // collision: walk into the closed airlock
    await setView(1, 'airlock');
    const before = await pose();
    await page.keyboard.down('w');
    await sleep(4500);
    await page.keyboard.up('w');
    const after = await pose();
    s = await state();
    ok('walking moves the player', Math.hypot(after.x - before.x, after.z - before.z) > 0.5, `moved ${Math.hypot(after.x - before.x, after.z - before.z).toFixed(2)} m`);
    ok('closed airlock blocks the player (still sector 1)', s.sector === 1, `z=${after.z.toFixed(2)}`);
    ok('player stays on the floor', Math.abs(after.y - before.y) < 0.3, `y=${after.y.toFixed(2)}`);

    // focus + [E] on the terminal
    await page.evaluate(() => window.__kb.world.teleportToSector(1));
    await sleep(300);
    const focusId = await page.evaluate(() => {
      const w = window.__kb.world;
      w.debug.setPose({}); // refresh focus after the teleport
      // spawn faces the terminal by contract: step closer until it is focused
      for (let i = 0; i < 80 && w.getFocused()?.id !== 's1-terminal'; i++) {
        const p = w.debug.getPose();
        w.debug.setPose({ x: p.x - Math.sin(p.yaw) * 0.25, z: p.z - Math.cos(p.yaw) * 0.25 });
      }
      return w.getFocused()?.id ?? null;
    });
    await sleep(400);
    ok('terminal can be focused from spawn direction', focusId === 's1-terminal', String(focusId));
    await shot('02-sector1-terminal-focus');
    await page.keyboard.press('e');
    await sleep(500);
    s = await state();
    ok('[E] opens the terminal', s.terminalOpen === true);
    if (s.terminalOpen) await page.keyboard.press('Escape');
    await sleep(400);
    s = await state();
    ok('ESC closes the terminal', s.terminalOpen === false && s.mode === 'play');

    // controller: a fake standard-mapping pad behind navigator.getGamepads (DualShock 4 layout)
    await page.evaluate(() => {
      const pad = { index: 0, id: 'QA Pad', connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0], buttons: Array.from({ length: 18 }, () => ({ pressed: false, touched: false, value: 0 })) };
      window.__pad = pad;
      navigator.getGamepads = () => [pad];
    });
    const padAxes = (axes) => page.evaluate((a) => { window.__pad.axes = a; }, axes);
    const padButton = async (i) => {
      await page.evaluate((n) => { window.__pad.buttons[n] = { pressed: true, touched: true, value: 1 }; }, i);
      await sleep(250);
      await page.evaluate((n) => { window.__pad.buttons[n] = { pressed: false, touched: false, value: 0 }; }, i);
      await sleep(350);
    };
    const padStart = await pose();
    await padAxes([0, 1, 0, 0]); // left stick back
    await sleep(900);
    await padAxes([0, 0, 0, 0]);
    await sleep(300);
    const padMoved = await pose();
    ok('controller: left stick walks', Math.hypot(padMoved.x - padStart.x, padMoved.z - padStart.z) > 0.5, JSON.stringify(padMoved));
    await padAxes([0, 0, 1, 0]); // right stick right
    await sleep(600);
    await padAxes([0, 0, 0, 0]);
    const padTurned = await pose();
    ok('controller: right stick turns', Math.abs(padTurned.yaw - padMoved.yaw) > 0.3, String(padTurned.yaw - padMoved.yaw));
    await padButton(5); // R1
    ok('controller: R1 opens the cyber deck', (await state()).terminalOpen === true);
    await padAxes([0, 1, 0, 0]);
    await sleep(500);
    await padAxes([0, 0, 0, 0]);
    const padTyping = await pose();
    ok('controller: sticks do not move the player while the terminal is open', Math.hypot(padTyping.x - padTurned.x, padTyping.z - padTurned.z) < 0.05);
    await padButton(1); // Circle
    ok('controller: Circle closes it', (await state()).terminalOpen === false);
    await padButton(3); // Triangle
    ok('controller: Triangle opens the cheatsheet', await page.evaluate(() => window.__kb.ui.isCheatsOpen()));
    await padButton(1);
    ok('controller: Circle closes the cheatsheet', !(await page.evaluate(() => window.__kb.ui.isCheatsOpen())));
    await page.evaluate((p) => window.__kb.world.debug.setPose(p), padStart);
    await sleep(200);

    // cyber deck via TAB, real typing
    await page.keyboard.press('Tab');
    await sleep(500);
    s = await state();
    ok('[TAB] opens the cyber deck', s.terminalOpen === true);
    await typeLine('pwd');
    ok('pwd prints the home directory', (await termText()).includes('/home/operator'));
    await typeLine('nosuchcmd');
    ok('unknown command gives a bash-like error', /nosuchcmd: command not found/.test(await termText()));
    await typeLine('cat /nope');
    ok('realistic error for missing file', /No such file or directory/.test(await termText()));
    await page.keyboard.type('cat REA');
    await page.keyboard.press('Tab');
    const completed = await page.evaluate(() => document.querySelector('.term-input').value);
    ok('TAB autocompletes file names', completed.startsWith('cat README.txt'), completed);
    await page.keyboard.press('Control+c');
    await page.keyboard.press('ArrowUp');
    const hist = await page.evaluate(() => document.querySelector('.term-input').value);
    ok('arrow-up recalls history', hist === 'cat /nope', hist);
    await page.keyboard.press('Control+c');
    await typeLine('man ls');
    ok('man pages work', /NAME/.test(await termText()) && /SYNOPSIS/.test(await termText()));
    await typeLine('hint');
    ok('hint command answers', /ALEX:/.test(await termText()));
    await typeLine('clear');
    await shot('03-terminal-open');

    // Failed attempts must reach the 3D world as a pulse: spy on the real world object the game calls.
    // Installed again after every page reload (the save/load checks reload in between).
    const spyPulses = () =>
      page.evaluate(() => {
        if (window.__pulses) return;
        const w = window.__kb.world;
        const orig = w.pulse.bind(w);
        window.__pulses = [];
        w.pulse = (id) => { window.__pulses.push(id); orig(id); };
      });
    const WRONG_FIRST = {
      's1-open': ['airlock open 0000', 'S1_KEYPAD_DENIED'],
      's2-vault': ['vault unlock AAA-BBB-CCC', 'S2_VAULT_DENIED'],
      's3-kill': ['kill 6660', 'S3_DRONE_AGITATED'],
      's3-sudo': ['kill -9 7421', 'S3_RACK_SURGE'],
      's3-restart': ['systemctl restart reactor', 'S3_REACTOR_SURGE'],
    };

    const runSector = async (sector) => {
      for (const [id, cmd, fx, pw] of SOLUTIONS[sector]) {
        await waitCine();
        if (WRONG_FIRST[id]) {
          const [wrong, pulse] = WRONG_FIRST[id];
          await spyPulses();
          await typeLine(wrong);
          await sleep(250);
          ok(`  failed attempt "${wrong}" pulses ${pulse} in the world`, await page.evaluate((p) => window.__pulses.includes(p), pulse));
          ok(`  ...and does not solve ${id}`, !(await state()).done.includes(id));
        }
        await typeLine(cmd);
        if (pw) {
          const isPw = await page.evaluate(() => document.querySelector('.term-input').type === 'password');
          if (isPw) await typeLine(pw);
        }
        if (cmd.startsWith('tail -f')) {
          // rogue_daemon is the second followed line (700 ms apart); wait for it instead of guessing the frame rate
          const streamed = await waitFor(() => /rogue_daemon/.test((document.querySelector('.term-out')?.innerText ?? '').split('tail -f').pop()), null, 8000);
          ok('tail -f streams lines live', streamed);
          await page.keyboard.press('Control+c');
          await sleep(100);
        }
        const done = await waitFor((i) => window.__kb.game.debugState().done.includes(i), id, 8000);
        ok(`step ${id} solved by: ${cmd}`, done, done ? '' : (await termText()).split('\n').slice(-4).join(' / '));
        if (fx) {
          const applied = await waitFor((f) => window.__kb.world.hasFx(f), fx, 12000);
          ok(`  3D effect ${fx} triggered`, applied);
          if (applied) {
            await sleep(2600);
            await shot(`fx-${fx}`);
          }
        }
      }
      await waitCine();
    };

    await typeLine('grep RW-1042 /var/log/update.log');
    await sleep(600);
    s = await state();
    ok('evidence: update log names the account behind RW-1042', s.evidence.includes('ev-timo'), s.evidence.join(','));
    ok('Alex comments on the evidence (companion box)', await page.evaluate(() => !document.querySelector('.tux').classList.contains('hidden') && document.querySelector('.tux-name').textContent === 'ALEX'));
    await shot('03-radio-alex');
    await runSector(1);
    s = await state();
    ok('sector 1 complete, cheatsheet unlocked basics', ['pwd', 'ls', 'cd', 'cat', 'mkdir', 'cp', 'mv'].every((k) => s.unlocked.includes(k)), s.unlocked.join(','));
    await shot('03-terminal-after-sector1');
    await page.keyboard.press('Escape');
    await sleep(500);

    // cheatsheet
    await page.keyboard.press('h');
    await sleep(500);
    ok('[H] opens the cheatsheet', await page.evaluate(() => !document.querySelector('.cheats').classList.contains('hidden')));
    await shot('04-cheatsheet');
    await page.keyboard.press('h');
    await sleep(300);

    const walkToNext = async (fromSector, viewName) => {
      await page.evaluate(() => window.__kb.world.debug.finishAnimations());
      await setView(fromSector, viewName);
      await sleep(400);
      await shot(`0${fromSector + 1}-sector${fromSector}-${viewName}-open`);
      // aim straight down the corridor (-Z) on the door axis and walk
      await page.evaluate(() => window.__kb.world.debug.setPose({ x: 0, yaw: 0, pitch: 0 }));
      await page.keyboard.down('w');
      await page.keyboard.down('Shift');
      const arrived = await waitFor((n) => window.__kb.game.debugState().sector === n, fromSector + 1, 30000);
      await page.keyboard.up('Shift');
      await page.keyboard.up('w');
      ok(`walked through the opened door into sector ${fromSector + 1}`, arrived, JSON.stringify(await pose()));
      if (!arrived) await page.evaluate((n) => window.__kb.world.teleportToSector(n), fromSector + 1);
      await sleep(600);
    };

    // ---------------------------------------------------------------- sector 2
    console.log('\n[3] Sector 2 – Security Hub');
    await walkToNext(1, 'airlock');
    await page.evaluate(() => window.__kb.world.teleportToSector(2));
    await sleep(1200);
    await shot('05-sector2-spawn');
    for (const vp of ['vault', 'shutters']) {
      await setView(2, vp);
      await sleep(500);
      await shot(`05-sector2-${vp}-before`);
    }
    await page.evaluate(() => window.__kb.world.teleportToSector(2));
    await page.keyboard.press('Tab');
    await sleep(500);
    ok('deck connects to the sec-hub station', (await page.evaluate(() => document.querySelector('.term-prompt').textContent)).includes('sec-hub'));
    await typeLine('/opt/vault/repair_shutters.sh');
    ok('script not present before vault opens', /No such file/.test(await termText()));
    await typeLine('cat ~/freigaben/RW-1042.txt');
    await sleep(400);
    ok('evidence: Margit\'s approval covers 9.4.0 only', (await state()).evidence.includes('ev-freigabe'));
    await runSector(2);
    await typeLine('ls -l /opt/vault');
    ok('ls -l shows the x bit after chmod', /-rwxr.xr.x/.test(await termText()), (await termText()).split('\n').slice(-3).join(' / '));
    await page.keyboard.press('Escape');
    await sleep(500);

    // ------------------------------------------------------- save / load cycle
    console.log('\n[4] Save & load');
    const savedBefore = await state();
    await page.reload({ waitUntil: 'load' });
    await waitFor(() => !!window.__kb, null, 30000);
    await sleep(1200);
    ok('menu offers "Fortsetzen" after reload', (await page.locator('.menu .btn', { hasText: 'Fortsetzen' }).count()) === 1);
    await shot('06-menu-with-save');
    await page.locator('.menu .btn', { hasText: 'Fortsetzen' }).click();
    await sleep(2600); // rogue_daemon is the second followed line (700 ms apart); leave room for a slow headless frame rate
    s = await state();
    ok('progress restored from localStorage', s.done.length === savedBefore.done.length && s.unlocked.length === savedBefore.unlocked.length, `${s.done.length} steps, ${s.unlocked.length} commands`);
    ok('world effects restored', (await hasFx('S1_AIRLOCK_OPEN')) && (await hasFx('S2_SHUTTERS_OPEN')));
    await page.keyboard.press('Tab');
    await sleep(400);
    await typeLine('ls /opt/vault');
    ok('station filesystem restored (script still in vault dir)', /repair_shutters\.sh/.test(await termText()));
    await page.keyboard.press('Escape');
    await sleep(400);

    // ---------------------------------------------------------------- sector 3
    console.log('\n[5] Sector 3 – Core Reactor');
    await page.evaluate(() => window.__kb.world.teleportToSector(2));
    await walkToNext(2, 'shutters');
    await page.evaluate(() => window.__kb.world.teleportToSector(3));
    await sleep(1200);
    await shot('07-sector3-spawn');
    for (const vp of ['reactor', 'rack', 'drone']) {
      await setView(3, vp);
      await sleep(500);
      await shot(`07-sector3-${vp}-before`);
    }
    await page.evaluate(() => window.__kb.world.teleportToSector(3));
    await page.keyboard.press('Tab');
    await sleep(500);
    await typeLine('kill 6660');
    await typeLine('ps aux');
    ok('rogue_daemon ignores plain kill (SIGTERM)', /rogue_daemon/.test((await termText()).split('kill 6660').pop()));
    await typeLine('kill -9 7421');
    ok('killing a root process without sudo is refused', /Operation not permitted/.test(await termText()));
    await typeLine('systemctl restart reactor');
    ok('restart without sudo is denied', /Access denied/.test(await termText()));
    await typeLine('clear');
    await typeLine('cat /var/log/change.log');
    await sleep(400);
    await runSector(3);
    s = await state();
    ok('evidence: all three pieces kept across save/load', ['ev-timo', 'ev-freigabe', 'ev-nadia'].every((e) => s.evidence.includes(e)), s.evidence.join(','));
    ok('all steps done, game won', s.won === true && s.current === null, `${s.done.length} steps`);
    const victory = await waitFor(() => !document.querySelector('.victory').classList.contains('hidden'), null, 20000);
    ok('victory screen appears', victory);
    ok('victory screen counts the evidence', await page.evaluate(() => document.querySelector('.victory').textContent.includes('3/3')));
    await sleep(1500);
    await shot('08-victory');
    await page.locator('.victory .btn', { hasText: 'erkunden' }).click();
    await sleep(600);
    await page.evaluate(() => window.__kb.world.debug.finishAnimations());
    for (const vp of ['reactor', 'rack', 'drone']) {
      await setView(3, vp);
      await sleep(600);
      await shot(`09-sector3-${vp}-after`);
    }

    // ----------------------------------------------------------------- sandbox
    console.log('\n[6] Sandbox');
    await page.reload({ waitUntil: 'load' });
    await waitFor(() => !!window.__kb, null, 30000);
    await sleep(1000);
    await page.locator('.menu .btn', { hasText: 'Sandbox-Terminal' }).click();
    await sleep(600);
    await typeLine('mkdir -p ~/projekt/src ~/projekt/docs && tree ~/projekt');
    await typeLine('grep "Failed password" /var/log/auth.log | wc -l');
    await typeLine('chmod +x ~/bin/hallo.sh && ~/bin/hallo.sh');
    await typeLine('echo eins > ~/n.txt; echo zwei >> ~/n.txt; wc -l ~/n.txt');
    const sb = await termText();
    ok('sandbox: mkdir -p && tree', /2 directories/.test(sb), '');
    ok('sandbox: grep | wc -l gives a number', /\n\d+\n/.test(sb));
    ok('sandbox: chmod +x && run script', /Hallo aus der Sandbox/.test(sb));
    ok('sandbox: redirects > and >>', /2 .*n\.txt/.test(sb));
    await shot('10-sandbox');
    await page.keyboard.press('Escape');
    await sleep(400);
    ok('ESC in sandbox returns to menu', await page.evaluate(() => !document.querySelector('.menu').classList.contains('hidden')));

    // -------------------------------------------------------------- responsive
    console.log('\n[7] UI scaling');
    for (const [w, h] of [
      [1024, 640],
      [1920, 1080],
      [820, 1180],
    ]) {
      await page.setViewportSize({ width: w, height: h });
      await page.evaluate(() => localStorage.removeItem('data-breach.save.v1'));
      await page.reload({ waitUntil: 'load' });
      await waitFor(() => !!window.__kb, null, 30000);
      await sleep(800);
      await shot(`11-menu-${w}x${h}`);
      await page.locator('.menu .btn', { hasText: 'Neues Spiel' }).click();
      await sleep(1500);
      await shot(`11-hud-${w}x${h}`);
      await page.keyboard.press('Tab');
      await sleep(400);
      await typeLine('ls -la /');
      await shot(`11-terminal-${w}x${h}`);
      const overflow = await page.evaluate(() => {
        const bad = [];
        for (const sel of ['.term', '.objective', '.tux']) {
          const e = document.querySelector(sel);
          if (!e || e.classList.contains('hidden') || getComputedStyle(e).display === 'none') continue;
          const r = e.getBoundingClientRect();
          if (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) bad.push(sel);
        }
        const a = document.querySelector('.term')?.getBoundingClientRect();
        const b = document.querySelector('.objective');
        if (a && b && getComputedStyle(b).display !== 'none') {
          const r = b.getBoundingClientRect();
          if (!(r.left >= a.right || r.right <= a.left || r.top >= a.bottom || r.bottom <= a.top)) bad.push('terminal overlaps objective');
        }
        return bad;
      });
      ok(`layout fits at ${w}x${h}`, overflow.length === 0, overflow.join(', '));
    }

    const stats = await page.evaluate(() => window.__kb.world.debug.stats());
    console.log(`\nrenderer: ${JSON.stringify(stats)}`);
    ok('no console errors / failed requests during the whole run', consoleErrors.length === 0, consoleErrors.slice(0, 5).join(' | '));
  } finally {
    await browser.close();
    server.kill('SIGTERM');
  }

  const passed = results.filter((r) => r.pass).length;
  console.log(`\n${passed}/${results.length} checks passed`);
  if (problems.length) {
    console.log('FAILED:\n - ' + problems.join('\n - '));
    process.exitCode = 1;
  }
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
