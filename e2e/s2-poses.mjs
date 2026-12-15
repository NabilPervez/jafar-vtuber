// Renders e2e/poses.html (10 test moves) to a PNG. Needs `npm run dev`. Usage: node e2e/s2-poses.mjs [out.png]
import { chromium } from 'playwright-core';
const out = process.argv[2] || '/tmp/s2-poses.png';
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1556, height: 700 } });
const errors = []; page.on('pageerror', e => errors.push(e.message)); page.on('console', m => m.type() === 'error' && errors.push(m.text()));
await page.goto('http://localhost:5173/e2e/poses.html');
await page.waitForFunction(() => window.__done, null, { timeout: 30000 });
await page.screenshot({ path: out, fullPage: true });
console.log(errors.length ? 'errors: ' + errors.join(' | ') : 'ok', out);
await browser.close();
process.exit(errors.length ? 1 : 0);
