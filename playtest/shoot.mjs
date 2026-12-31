// Usage: node playtest/shoot.mjs "<query>" <prefix> <t1,t2,...> [keys-script.json]
// Loads the game in headless Chrome, takes screenshots at the given seconds,
// prints console output and a JSON probe of game state at each shot.
import { chromium } from 'playwright-core';

const [query = '', prefix = 'shot', times = '3', w = '1024', h = '768'] = process.argv.slice(2);
const url = `http://localhost:5198/${query.startsWith('?') ? query : '?' + query}`;
const shots = times.split(',').map(Number);
const browser = await chromium.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
  args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=metal', '--autoplay-policy=no-user-gesture-required'],
});
const page = await browser.newPage({ viewport: { width: Number(w), height: Number(h) } });
const logs = [];
page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`));
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}\n${e.stack}`));
const t0 = Date.now();
await page.goto(url);
for (const t of shots) {
  const wait = t * 1000 - (Date.now() - t0);
  if (wait > 0) await page.waitForTimeout(wait);
  const probe = await page.evaluate(() => {
    const g = window.__game;
    if (!g) return null;
    const s = g.state;
    const out = { state: s?.name, fps: Math.round(g.fps) };
    const race = s?.race;
    if (race) {
      const p = race.player ?? race.cars[0];
      out.phase = race.phase;
      out.timeLeft = +race.timeLeft.toFixed(1);
      out.kmh = Math.round(p.phys.kmh);
      out.s = Math.round(p.phys.pos.s);
      out.d = +p.phys.pos.d.toFixed(1);
      out.lap = p.laps;
      out.place = p.place;
      out.gear = p.phys.gear;
      out.offroad = +p.phys.offroad.toFixed(2);
      out.drift = p.phys.drift;
      out.closure = +race.track.closureError.toFixed(2);
      out.len = Math.round(race.track.length);
    }
    return out;
  });
  const file = `playtest/shots/${prefix}-${String(t).padStart(3, '0')}.png`;
  await page.screenshot({ path: file });
  console.log(`${file}  ${JSON.stringify(probe)}`);
}
console.log('--- console ---');
for (const l of logs.slice(0, 80)) console.log(l);
await browser.close();
