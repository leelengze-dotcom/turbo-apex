import { chromium } from 'playwright-core';
const browser = await chromium.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: process.argv[2] !== 'headed',
  args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=metal'],
});
const page = await browser.newPage();
await page.goto('about:blank');
const info = await page.evaluate(() => {
  const c = document.createElement('canvas');
  const gl = c.getContext('webgl2');
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  return { vendor: gl.getParameter(ext.UNMASKED_VENDOR_WEBGL), renderer: gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) };
});
console.log(JSON.stringify(info));
await browser.close();
