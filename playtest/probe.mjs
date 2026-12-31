import { chromium } from 'playwright-core';
const [id, expr] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
const page = await browser.newPage();
await page.goto(`http://localhost:5198/playtest/layout.html?track=${id}`);
await page.waitForFunction(() => window.__tr, null, { timeout: 15000 });
console.log(await page.evaluate(expr));
await browser.close();
