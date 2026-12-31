// node playtest/gprobe.mjs "<query>" "<js expression evaluated in page once state is race>"
import { chromium } from 'playwright-core';
const [query, expr] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--use-angle=metal'] });
const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto(`http://localhost:5198/?${query}`);
await page.waitForFunction(() => window.__game?.state?.race, null, { timeout: 30000 });
console.log(await page.evaluate(expr));
await browser.close();
