// node playtest/perf.mjs <track> [seconds] [w h] : samples fps, draw calls, triangles and JS frame time during an autopilot race
import { chromium } from 'playwright-core';
const [track, secs = '20', w = '1280', h = '960'] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--use-angle=metal'] });
const page = await browser.newPage({ viewport: { width: Number(w), height: Number(h) } });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto(`http://localhost:5198/?debug=race&track=${track}&auto=1`);
await page.waitForFunction(() => window.__game?.state?.race?.phase === 'racing', null, { timeout: 60000 });
await page.evaluate(() => {
  const g = window.__game;
  const orig = g.tick.bind(g);
  window.__perf = { frames: [], js: [] };
  let lastNow = 0;
  g.tick = (now, forced) => {
    const t0 = performance.now();
    orig(now, forced);
    const t1 = performance.now();
    window.__perf.js.push(t1 - t0);
    if (lastNow) window.__perf.frames.push(now - lastNow);
    lastNow = now;
  };
});
const samples = [];
for (let k = 0; k < Number(secs); k++) {
  await page.waitForTimeout(1000);
  samples.push(await page.evaluate(() => {
    const g = window.__game;
    const info = g.renderer.renderer.info;
    const r = g.state.race;
    return { fps: Math.round(g.fps), calls: info.render.calls, tris: info.render.triangles, s: Math.round(r?.player?.phys.pos.s ?? 0) };
  }));
}
const stats = await page.evaluate(() => {
  const { frames, js } = window.__perf;
  const pct = (a, p) => { const b = a.slice().sort((x, y) => x - y); return b[Math.floor(b.length * p)]; };
  return { n: frames.length, frameMed: pct(frames, 0.5), frameP95: pct(frames, 0.95), frameMax: Math.max(...frames), jsMed: pct(js, 0.5), jsP95: pct(js, 0.95), jsMax: Math.max(...js) };
});
console.log(track, JSON.stringify(stats, (k, v) => (typeof v === 'number' ? +v.toFixed(2) : v)));
console.log('calls/tris per second:', samples.map((x) => `${x.fps}fps ${x.calls}c ${Math.round(x.tris / 1000)}kt @${x.s}`).join(' | '));
await browser.close();
