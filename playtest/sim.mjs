// Headless fast race simulation (no rendering): node playtest/sim.mjs <track> <seconds> [extraQuery]
// Player is on autopilot; time limit is disabled so the whole race can be measured.
import { chromium } from 'playwright-core';
const [track, secs = '200', extra = ''] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--use-angle=metal'] });
const page = await browser.newPage({ viewport: { width: 640, height: 480 } });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto(`http://localhost:5198/?debug=race&track=${track}&auto=1&manualtick${extra}`);
await page.waitForFunction(() => window.__game, null, { timeout: 30000 });
await page.evaluate(async () => {
  for (let k = 0; k < 600 && !window.__game.state?.race; k++) {
    window.__game.tick(performance.now(), 1 / 60);
    await new Promise((r) => setTimeout(r, 5));
  }
});
const realClock = !!process.env.REAL;
const res = await page.evaluate(([seconds, realClock]) => {
  const r = window.__game.state.race;
  if (r.phase === 'intro') r.startCountdown();
  const st = r.cars.map(() => ({ drifts: 0, driftT: 0, hits: 0, bigHits: 0, offT: 0, wasDrift: false, minKmh: 999 }));
  const segs = [];
  let lastGate = r.player.gate;
  let lastT = 0;
  let minLeft = 999;
  const dt = 1 / 120;
  const t0 = performance.now();
  let steps = 0;
  for (let k = 0; k < seconds * 120; k++) {
    if (!realClock) r.timeLeft = 99;
    r.fixedUpdate(dt, null);
    if (r.phase === 'racing') minLeft = Math.min(minLeft, r.timeLeft);
    steps++;
    for (const e of r.events) {
      if (e.type === 'impact') {
        const j = r.cars.findIndex((c) => Math.hypot(c.phys.x - e.x, c.phys.z - e.z) < 3);
        if (j >= 0) { st[j].hits++; if (e.strength > 9) st[j].bigHits++; }
      }
    }
    r.events.length = 0;
    if (r.player.gate !== lastGate) {
      segs.push(+(r.raceTime - lastT).toFixed(2));
      lastT = r.raceTime;
      lastGate = r.player.gate;
    }
    r.cars.forEach((c, j) => {
      const s = st[j];
      if (c.phys.drift && !s.wasDrift) s.drifts++;
      if (c.phys.drift) s.driftT += dt;
      s.wasDrift = c.phys.drift;
      if (c.phys.offroad > 0.5) s.offT += dt;
    });
    if (r.cars.every((c) => c.finished)) break;
  }
  const ms = performance.now() - t0;
  return {
    simSeconds: steps / 120,
    segs,
    minLeft: +minLeft.toFixed(2),
    phase: r.phase,
    timeLeft: +r.timeLeft.toFixed(2),
    msPerSimSecond: +(ms / (steps / 120)).toFixed(1),
    cars: r.cars.map((c, j) => ({
      car: c.spec.id + (c.isPlayer ? '*' : ''),
      drifter: c.ai?.drifter,
      place: c.place,
      laps: c.laps,
      fin: c.finished ? +c.finishTime.toFixed(2) : null,
      laps_t: c.lapTimes.map((x) => +x.toFixed(2)),
      drifts: st[j].drifts,
      driftT: +st[j].driftT.toFixed(1),
      hits: st[j].hits,
      bigHits: st[j].bigHits,
      offT: +st[j].offT.toFixed(1),
    })),
  };
}, [Number(secs), realClock]);
console.log(`sim ${res.simSeconds}s at ${res.msPerSimSecond} ms/sim-s`);
console.log('player gate segments (s):', JSON.stringify(res.segs), 'phase', res.phase, 'minLeft', res.minLeft, 'timeLeft', res.timeLeft);
for (const c of res.cars.sort((a, b) => a.place - b.place)) console.log(JSON.stringify(c));
await browser.close();
