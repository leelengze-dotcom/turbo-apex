// Screenshots in widescreen mode at 1280x720: node playtest/wide.mjs <query> <prefix> "t1,t2"
import { chromium } from 'playwright-core';
const [query, prefix, times] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--use-angle=metal'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
await ctx.addInitScript(() => {
  const k = 'turboapex98.settings.v1';
  const s = JSON.parse(localStorage.getItem(k) || '{}');
  s.aspect = 'wide';
  localStorage.setItem(k, JSON.stringify(s));
});
const page = await ctx.newPage();
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto(`http://localhost:5198/?${query}`);
let last = 0;
for (const t of times.split(',').map(Number)) {
  await page.waitForTimeout((t - last) * 1000);
  last = t;
  await page.screenshot({ path: `playtest/shots/${prefix}-${t}.png` });
  console.log('shot', t);
}
await browser.close();
