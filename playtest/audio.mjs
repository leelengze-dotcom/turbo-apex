// Checks that the Web Audio graph runs: context state, music stepping, engine sound params, SFX calls without errors.
import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--use-angle=metal', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(`[${m.type()}] ${m.text()}`); });
await page.goto('http://localhost:5198/?debug=race&track=midnight&auto=1');
await page.waitForFunction(() => window.__game?.state?.race, null, { timeout: 30000 });
await page.click('canvas');
await page.waitForFunction(() => window.__game.state.race.phase === 'racing', null, { timeout: 30000 });
await page.waitForTimeout(4000);
const r1 = await page.evaluate(() => {
  const g = window.__game;
  const m = g.music;
  return { ctx: g.audio?.ctx.state, t: +g.audio?.ctx.currentTime.toFixed(2), song: m?.current, step: m?.stepIdx, sampleRate: g.audio?.ctx.sampleRate };
});
await page.waitForTimeout(2000);
const r2 = await page.evaluate(() => {
  const g = window.__game;
  const a = g.audio;
  // fire every one-shot once to make sure none throws
  const calls = ['cursor', 'confirm', 'cancel', 'tick', 'backfire', 'checkpoint', 'extend', 'fanfare', 'gameOverJingle', 'whoosh'];
  const bad = [];
  for (const c of calls) { try { a[c](); } catch (e) { bad.push(c + ': ' + e.message); } }
  try { a.beep(false); a.beep(true); a.shift(true); a.crash(0.8); a.cheer(0.5, 1); } catch (e) { bad.push('misc: ' + e.message); }
  return { step: g.music?.stepIdx, t: +a.ctx.currentTime.toFixed(2), bad };
});
console.log('audio', JSON.stringify(r1), '->', JSON.stringify(r2));
console.log('errors:', errs.length ? errs.join('\n') : 'none');
await browser.close();
