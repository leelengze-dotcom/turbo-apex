// node playtest/offroad.mjs <track> : where does each car leave the road? (fast sim, histogram by 50 m)
import { chromium } from 'playwright-core';
const [track] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--use-angle=metal'] });
const page = await browser.newPage({ viewport: { width: 640, height: 480 } });
await page.goto(`http://localhost:5198/?debug=race&track=${track}&auto=1&manualtick`);
await page.waitForFunction(() => window.__game, null, { timeout: 30000 });
await page.evaluate(async () => { for (let k = 0; k < 600 && !window.__game.state?.race; k++) { window.__game.tick(performance.now(), 1 / 60); await new Promise((r) => setTimeout(r, 5)); } });
const res = await page.evaluate(() => {
  const r = window.__game.state.race;
  if (r.phase === 'intro') r.startCountdown();
  const hist = {};
  const tr = r.track;
  for (let k = 0; k < 150 * 120; k++) {
    r.timeLeft = 99;
    r.fixedUpdate(1 / 120, null);
    r.events.length = 0;
    for (const c of r.cars) {
      if (c.phys.offroad > 0.5) {
        const b = Math.floor(c.phys.pos.s / 50) * 50;
        const key = b + (c.phys.pos.d < 0 ? 'L' : 'R') + (c.isPlayer ? '*' : '');
        hist[key] = (hist[key] || 0) + 1 / 120;
      }
    }
    if (r.cars.every((c) => c.finished)) break;
  }
  return Object.entries(hist).sort((a, b) => b[1] - a[1]).slice(0, 14).map(([k, v]) => `${k}:${v.toFixed(1)}s`).join('  ');
});
console.log(track, res);
await browser.close();
