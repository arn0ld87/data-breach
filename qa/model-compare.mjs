// Renders turnaround + face sheets of GLB models for side-by-side review. Usage: node qa/model-compare.mjs name=url ...
import { chromium } from 'playwright';
const base = 'http://localhost:5173';
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
page.on('pageerror', (e) => console.error(String(e)));
for (const arg of process.argv.slice(2)) {
  const [name, url, yaw = '0'] = arg.split('=');
  for (const face of ['0', '1']) {
    await page.goto(`${base}/qa/model-compare.html?m=${encodeURIComponent(url)}&face=${face}&yaw=${yaw}`);
    await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 });
    const out = `qa/alex/cmp-${name}-${face === '1' ? 'face' : 'body'}.png`;
    await page.screenshot({ path: out }); console.log(out, JSON.stringify(await page.evaluate(() => window.__info)));
  }
}
await browser.close();
