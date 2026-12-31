// node playtest/view.mjs <track> <name> "<js returning {x,y,z,lx,ly,lz,fov}>" [wait]
import { chromium } from 'playwright-core';
const [track, name, camExpr, wait = '4'] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--use-angle=metal'] });
const page = await browser.newPage({ viewport: { width: 1024, height: 768 } });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto(`http://localhost:5198/?debug=race&track=${track}`);
await page.waitForFunction(() => window.__game?.state?.race, null, { timeout: 30000 });
await page.evaluate(`(() => { const tr = __game.state.race.world.track; const terrain = __game.state.race.world.terrain; __game.debugCam = (${camExpr}); })()`);
await page.waitForTimeout(Number(wait) * 1000);
await page.screenshot({ path: `playtest/shots/view-${name}.png` });
console.log('ok', name);
await browser.close();
