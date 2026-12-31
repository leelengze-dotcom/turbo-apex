// node playtest/trace.mjs <track> <s0> <s1> [lap] : trace every car through [s0,s1] on the given lap (fast sim)
import { chromium } from 'playwright-core';
const [track, s0, s1, lapArg] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--use-angle=metal'] });
const page = await browser.newPage({ viewport: { width: 640, height: 480 } });
await page.goto(`http://localhost:5198/?debug=race&track=${track}&auto=1&manualtick`);
await page.waitForFunction(() => window.__game, null, { timeout: 30000 });
await page.evaluate(async () => { for (let k = 0; k < 600 && !window.__game.state?.race; k++) { window.__game.tick(performance.now(), 1 / 60); await new Promise((r) => setTimeout(r, 5)); } });
const res = await page.evaluate(([a, b, lapN]) => {
  const r = window.__game.state.race;
  if (r.phase === 'intro') r.startCountdown();
  const lines = [];
  const last = new Map();
  for (let k = 0; k < 200 * 120; k++) {
    r.timeLeft = 99;
    r.fixedUpdate(1 / 120, null);
    r.events.length = 0;
    r.cars.forEach((c, idx) => {
      const p = c.phys;
      if (c.laps + 1 !== lapN) return;
      const s = p.pos.s;
      if (s < a || s > b) return;
      const prev = last.get(idx) ?? -1e9;
      if (s - prev < 12) return;
      last.set(idx, s);
      const ai = c.ai;
      lines.push(`#${idx}${c.isPlayer ? '*' : ''} ${c.spec?.id ?? ''} s=${s.toFixed(0)} d=${p.pos.d.toFixed(1)} v=${(p.speed * 3.6).toFixed(0)} st=${c.input.steer.toFixed(2)} th=${c.input.throttle.toFixed(2)} br=${c.input.brake.toFixed(2)} off=${p.offroad.toFixed(2)} dr=${p.drift ? 1 : 0} slip=${(p.slip * 57.3).toFixed(0)}`);
    });
    if (r.cars.every((c) => c.laps >= lapN || c.finished)) break;
  }
  return lines.join('\n');
}, [+s0, +s1, +(lapArg ?? 1)]);
console.log(res);
await browser.close();
