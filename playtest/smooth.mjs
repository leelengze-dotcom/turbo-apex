// Frame-to-frame smoothness of a remote car vs a locally simulated one, during an online race.
// Run while two pages race (used by online-smooth flow): node playtest/smooth.mjs
import { chromium } from 'playwright-core';
const args = ['--use-angle=metal', '--disable-renderer-backgrounding', '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows'];
const launch = () => chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args });
const [ba, bb] = await Promise.all([launch(), launch()]);
const A = await ba.newPage({ viewport: { width: 640, height: 480 } });
const B = await bb.newPage({ viewport: { width: 640, height: 480 } });
await Promise.all([A.goto('http://localhost:5198/?debug=attract&auto=1'), B.goto('http://localhost:5198/?debug=attract&auto=1')]);
await Promise.all([A.waitForFunction(() => window.__game), B.waitForFunction(() => window.__game)]);
await A.click('canvas'); await B.click('canvas');
const key = async (p, k, w = 300) => { await p.keyboard.press(k); await p.waitForTimeout(w); };
await key(A, 'Enter', 600); await key(A, 'ArrowRight'); await key(A, 'Enter', 600); await key(A, 'Enter', 1200);
const code = await A.evaluate(() => window.__game.net.code);
await key(B, 'Enter', 600); await key(B, 'ArrowRight'); await key(B, 'Enter', 600); await key(B, 'ArrowDown'); await key(B, 'Enter', 400);
await B.keyboard.type(code.toLowerCase()); await key(B, 'Enter', 2500);
await key(A, 'ArrowRight', 300); await key(A, 'Enter', 900);
for (const p of [A, B]) { await key(p, 'Enter', 500); await key(p, 'Enter', 300); }
const st = (p) => p.evaluate(() => { const g = window.__game; return g.state?.name + '/' + (g.state?.step ?? g.state?.screen ?? g.state?.race?.phase) + ' net=' + (g.net ? g.net.status + (g.net.peer ? '+peer' : '') : 'none'); });
setTimeout(() => { console.log('TIMEOUT'); process.exit(2); }, 150000).unref();
console.log('A', await st(A), 'B', await st(B));
await B.waitForFunction(() => window.__game.state?.race?.phase === 'racing', null, { timeout: 60000 }).catch(async () => console.log('no race: A', await st(A), 'B', await st(B)));
await B.waitForTimeout(8000);
// sample rendered (model) positions every frame on B: car 6 is remote there, car 7 is B's own
const rec = await B.evaluate(() => new Promise((res) => {
  const r = window.__game.state.race; const out = [];
  const f = () => { const t = performance.now(); out.push([t, ...[6, 7, 2].flatMap((i) => [r.cars[i].model.root.position.x, r.cars[i].model.root.position.z])]); if (out.length < 240) requestAnimationFrame(f); else res(out); };
  requestAnimationFrame(f);
}));
const jerk = (k) => {
  // deviation of each frame's step from the average of its neighbours (m), i.e. visible judder
  const d = [];
  for (let i = 1; i < rec.length - 1; i++) {
    const ax = rec[i][k] - rec[i - 1][k], az = rec[i][k + 1] - rec[i - 1][k + 1];
    const bx = rec[i + 1][k] - rec[i][k], bz = rec[i + 1][k + 1] - rec[i][k + 1];
    d.push(Math.hypot(bx - ax, bz - az));
  }
  d.sort((a, b) => a - b);
  return `median ${d[d.length >> 1].toFixed(3)}m p95 ${d[Math.floor(d.length * 0.95)].toFixed(3)}m max ${d[d.length - 1].toFixed(3)}m`;
};
const fps = (rec.length - 1) / ((rec[rec.length - 1][0] - rec[0][0]) / 1000);
console.log(`B ${fps.toFixed(0)} fps; rival (remote) ${jerk(1)}`);
console.log(`B own car (local)   ${jerk(3)}`);
console.log(`AI car (remote on B) ${jerk(5)}`);
await Promise.all([ba.close(), bb.close()]);
