// Two-player online test: two headless browsers on one machine play an ONLINE VS race.
// Needs `npm run dev` (5198) and `npm run server` (8080).
// node playtest/online.mjs [base-url] [course-right-presses]
// Both cars drive themselves (?auto=1); the script checks the lobby, selection sync, the
// shared start, how closely each screen shows the other car, the finish and the rematch.
import { chromium } from 'playwright-core';

const base = process.argv[2] ?? 'http://localhost:5198/';
// SHORT=1: stop after the start and a few sync checks
const SHORT = !!process.env.SHORT;
setTimeout(() => { console.log('TIMEOUT'); process.exit(2); }, SHORT ? 150000 : 420000).unref();
const courseRight = Number(process.argv[3] ?? 0);
const shots = 'playtest/shots';
const args = ['--use-angle=metal', '--autoplay-policy=no-user-gesture-required', '--disable-renderer-backgrounding', '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows'];
const launch = () => chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args });
const [ba, bb] = await Promise.all([launch(), launch()]);
const A = await ba.newPage({ viewport: { width: 800, height: 600 } });
const B = await bb.newPage({ viewport: { width: 800, height: 600 } });
const logs = [];
for (const [n, p] of [['A', A], ['B', B]]) {
  p.on('console', (m) => { if (!m.text().includes('[vite]')) logs.push(`${n} [${m.type()}] ${m.text()}`); });
  p.on('pageerror', (e) => logs.push(`${n} [pageerror] ${e.message}`));
}
const sep = base.includes('?') ? '&' : '?';
await Promise.all([A.goto(`${base}${sep}debug=attract&auto=1`), B.goto(`${base}${sep}debug=attract&auto=1`)]);
await Promise.all([A.waitForFunction(() => window.__game), B.waitForFunction(() => window.__game)]);
await A.click('canvas');
await B.click('canvas');
const key = async (p, k, wait = 250) => { await p.keyboard.press(k, { delay: 50 }); await p.waitForTimeout(wait); };
const st = (p) => p.evaluate(() => { const g = window.__game; const r = g.state?.race; return `${g.state?.name}${g.state?.step ? '/' + g.state.step : ''}${g.state?.screen ? '/' + g.state.screen : ''}${r ? ' ' + r.phase + ' t=' + r.raceTime.toFixed(1) : ''} net=${g.net ? g.net.status + ':' + g.net.role + ':' + g.net.code + (g.net.peer ? '+peer' : '') : 'none'}`; });
const shot = async (name) => { await A.screenshot({ path: `${shots}/online-A-${name}.png` }); await B.screenshot({ path: `${shots}/online-B-${name}.png` }); console.log('shot', name, '|A', await st(A), '|B', await st(B)); };

// A: title -> mode select -> ONLINE VS -> create room
await key(A, 'Enter', 600);
await key(A, 'ArrowRight');
await shot('mode');
await key(A, 'Enter', 600);
await key(A, 'Enter', 1200);
const code = await A.evaluate(() => window.__game.net?.code);
console.log('room code', code);
await shot('waiting');
// B: join with the code
await key(B, 'Enter', 600);
await key(B, 'ArrowRight');
await key(B, 'Enter', 600);
await key(B, 'ArrowDown');
await key(B, 'Enter', 400);
await B.keyboard.type(code.toLowerCase(), { delay: 60 });
await B.waitForTimeout(200);
await shot('entry');
await key(B, 'Enter', 400);
await A.waitForFunction(() => window.__game.state?.name === 'select', null, { timeout: 10000 });
await B.waitForFunction(() => window.__game.state?.name === 'select', null, { timeout: 10000 });
// host picks the course; the guest's cursor follows
for (let i = 0; i < courseRight; i++) await key(A, 'ArrowRight', 300);
await A.waitForTimeout(400);
console.log('course cursor A/B', await A.evaluate(() => window.__game.state.course), await B.evaluate(() => window.__game.state.course));
await shot('course');
await key(A, 'Enter', 800);
await B.waitForFunction(() => window.__game.state?.step === 'car', null, { timeout: 5000 });
// B picks a different car and paint
await key(B, 'ArrowRight', 300);
await key(B, 'ArrowDown', 300);
await key(A, 'Enter', 500);
await key(A, 'Enter', 1600); // A ready, waits
await shot('wait-rival');
await key(B, 'Enter', 500);
await key(B, 'Enter', 400);
await A.waitForFunction(() => window.__game.state?.name === 'race', null, { timeout: 30000 });
await B.waitForFunction(() => window.__game.state?.name === 'race', null, { timeout: 30000 });
console.log('match', JSON.stringify(await A.evaluate(() => window.__game.match)));
const field = (p) => p.evaluate(() => window.__game.state.race.cars.map((c) => `${c.idx}:${c.spec.id}#${c.num}${c.isPlayer ? 'P' : ''}${c.remote ? 'R' : ''}`).join(' '));
console.log('field A', await field(A));
console.log('field B', await field(B));
await A.waitForFunction(() => window.__game.state.race.phase === 'countdown', null, { timeout: 30000 });
const tA = await A.evaluate(() => performance.now());
await B.waitForFunction(() => window.__game.state.race.phase === 'countdown', null, { timeout: 5000 });
console.log('countdown start offset ms (B after A, includes polling)', Math.round((await B.evaluate(() => performance.now())) - tA));
await shot('countdown');
await A.waitForFunction(() => window.__game.state.race.phase === 'racing', null, { timeout: 10000 });

// how far each screen's copy of a car is from where its owner has it
const measure = async () => {
  const q = (p) => p.evaluate(() => { const r = window.__game.state.race; return { t: r.raceTime, cars: r.cars.map((c) => [c.phys.x, c.phys.z, c.phys.speed, c.remote]) }; });
  const [a, b] = await Promise.all([q(A), q(B)]);
  const err = [];
  for (let i = 0; i < 8; i++) {
    const own = a.cars[i][3] ? b : a; // owner's view
    const copy = a.cars[i][3] ? a : b;
    const dt = copy.t - own.t; // correct for the two reads not being simultaneous
    const sp = own.cars[i][2];
    const e = Math.hypot(copy.cars[i][0] - own.cars[i][0], copy.cars[i][1] - own.cars[i][1]);
    err.push({ i, e: +e.toFixed(2), sp: +sp.toFixed(1), dt: +dt.toFixed(3), adj: +Math.max(0, e - Math.abs(dt) * sp).toFixed(2) });
  }
  return err;
};
const errs = [];
for (let k = 0; k < 8; k++) {
  await A.waitForTimeout(3000);
  const m = await measure();
  errs.push(...m);
  console.log('sync', m.map((x) => `${x.i}:${x.adj}m@${x.sp}`).join(' '));
  if (k === 2) await shot('racing');
}
if (SHORT) { console.log('short run done'); await Promise.all([ba.close(), bb.close()]); process.exit(0); }
const adj = errs.map((x) => x.adj).sort((a, b) => a - b);
console.log('copy error after read-time correction: median', adj[adj.length >> 1], 'p90', adj[Math.floor(adj.length * 0.9)], 'max', adj[adj.length - 1]);
// view from B's cockpit-less chase cam, close to the rival
await shot('racing2');

// finish
await A.waitForFunction(() => window.__game.state?.name === 'results', null, { timeout: 240000, polling: 500 });
await B.waitForFunction(() => window.__game.state?.name === 'results', null, { timeout: 60000, polling: 500 });
await A.waitForTimeout(1500);
await shot('results');
const res = (p) => p.evaluate(() => window.__game.state.res.standings.map((s) => `${s.name}${s.player ? '*' : ''}:${s.finished ? s.time.toFixed(2) : '-'}`).join(' '));
console.log('results A', await res(A));
console.log('results B', await res(B));
// rematch: both back to the online selection
await A.waitForFunction(() => window.__game.state?.name === 'select', null, { timeout: 20000 });
await B.waitForFunction(() => window.__game.state?.name === 'select', null, { timeout: 20000 });
await A.waitForTimeout(800);
await shot('rematch');
// guest quits: host should be told and fall back to waiting in its room
await B.evaluate(() => { window.__game.net.close(); });
await A.waitForFunction(() => window.__game.state?.name === 'lobby', null, { timeout: 5000 });
await A.waitForTimeout(500);
await shot('rival-left');
console.log('--- console ---');
for (const l of logs.slice(0, 40)) console.log(l);
await Promise.all([ba.close(), bb.close()]);
