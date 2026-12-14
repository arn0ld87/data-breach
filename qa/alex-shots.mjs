// Renders contact sheets of the Alex model (body, face, motion) into qa/alex/ (qa/screenshots/ is wiped by every QA run).
// Usage: node qa/alex-shots.mjs [baseUrl]   (dev server must be running)
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';

const base = process.argv[2] ?? 'http://localhost:5173';
mkdirSync('qa/alex', { recursive: true });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
const errors = [];
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
page.on('pageerror', (e) => errors.push(String(e)));
for (const sheet of ['body', 'face', 'motion']) {
  await page.goto(`${base}/qa/alex-preview.html?sheet=${sheet}`);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 30000 });
  await page.screenshot({ path: `qa/alex/${sheet}.png` });
  console.log('scanned model:', await page.evaluate(() => window.__scan));
  console.log(`qa/alex/${sheet}.png`);
}
await browser.close();
if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}
