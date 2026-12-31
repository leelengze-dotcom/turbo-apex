// Scripted full arcade flow with real key presses.
// node playtest/flow.mjs <prefix> <steps-json>
// steps: [["wait",ms],["down","KeyW"],["up","KeyW"],["shot","name"],["eval","expr"]]
import { chromium } from 'playwright-core';
const [prefix, stepsJson, query = ''] = process.argv.slice(2);
const steps = JSON.parse(stepsJson);
const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--use-angle=metal', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 1024, height: 768 } });
const logs = [];
page.on('console', (m) => { if (!m.text().includes('[vite]')) logs.push(`[${m.type()}] ${m.text()}`); });
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}\n${e.stack}`));
await page.goto(`http://localhost:5198/${query}`);
await page.waitForFunction(() => window.__game, null, { timeout: 20000 });
await page.click('canvas');
const st = () => page.evaluate(() => { const g = window.__game; const r = g.state?.race; return `${g.state?.name}${r ? ' ' + r.phase + ' t=' + r.timeLeft.toFixed(1) + ' kmh=' + Math.round((r.player ?? r.cars[0]).phys.kmh) + ' s=' + Math.round((r.player ?? r.cars[0]).phys.pos.s) + ' d=' + (r.player ?? r.cars[0]).phys.pos.d.toFixed(1) + ' drift=' + (r.player ?? r.cars[0]).phys.drift + ' slip=' + Math.round((r.player ?? r.cars[0]).phys.slip * 57.3) + ' off=' + (r.player ?? r.cars[0]).phys.offroad.toFixed(2) + ' place=' + (r.player ?? r.cars[0]).place : ''}`; });
for (const [op, a, b] of steps) {
  if (op === 'wait') await page.waitForTimeout(a);
  else if (op === 'key') { await page.keyboard.press(a, { delay: 60 }); await page.waitForTimeout(b ?? 120); }
  else if (op === 'down') await page.keyboard.down(a);
  else if (op === 'up') await page.keyboard.up(a);
  else if (op === 'shot') { await page.screenshot({ path: `playtest/shots/${prefix}-${a}.png` }); console.log('shot', a, await st()); }
  else if (op === 'eval') console.log('eval', JSON.stringify(await page.evaluate(a)));
  else if (op === 'state') console.log('state', await st());
  else if (op === 'until') { try { await page.waitForFunction(a, null, { timeout: b ?? 60000, polling: 16 }); } catch { console.log('until TIMEOUT', a); } }
  else if (op === 'trace') { for (let k = 0; k < a; k++) { console.log('t' + k, await st()); await page.waitForTimeout(b); } }
}
console.log('--- console ---');
for (const l of logs.slice(0, 60)) console.log(l);
await browser.close();
