// Sprint 3 E2E: a synthetic voice (e2e/make_speech.py) plays as Chrome's fake mic; the studio runs Moonshine Tiny in its worker;
// we read what lands on the captions page. Needs `npm run dev` and `npm run models` (Moonshine files).
// Usage: node e2e/s3-captions.mjs /tmp/speech.wav [seconds=30]
import { chromium } from 'playwright-core';
const [wav = '/tmp/speech.wav', secs = '30'] = process.argv.slice(2);
const B = 'http://localhost:5173';
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome',
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream',
    `--use-file-for-fake-audio-capture=${wav}`, '--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext();
await ctx.grantPermissions(['microphone', 'camera'], { origin: B });
const errors = [];
const studio = await ctx.newPage(); studio.on('pageerror', e => errors.push('studio: ' + e.message));
studio.on('console', m => { if (m.type() === 'error') errors.push('studio console: ' + m.text()); });
await studio.goto(B + '/');
await studio.evaluate(() => localStorage.setItem('jafar-live-settings', JSON.stringify({ transport: 'local', capBlocked: 'tight' })));
await studio.reload();
const cap = await ctx.newPage(); cap.on('pageerror', e => errors.push('captions: ' + e.message));
await cap.goto(B + '/captions.html?bridge=local');
await studio.bringToFront();
const t0 = Date.now();
await studio.getByRole('button', { name: 'Start captions' }).click();
for (let i = 0; i < 240 && !/listening|error|crashed/.test((await studio.getByTestId('cap-status').textContent()) ?? ''); i++) await studio.waitForTimeout(500);
console.log('status:', await studio.getByTestId('cap-status').textContent(), `(${((Date.now() - t0) / 1000).toFixed(1)} s)`);
const finals = new Set(), partials = new Set();
const end = Date.now() + Number(secs) * 1000;
while (Date.now() < end) {
  const s = await cap.evaluate(() => [...document.querySelectorAll('#cap .line')].map(e => [e.classList.contains('partial'), e.textContent]));
  for (const [p, t] of s) (p ? partials : finals).add(t);
  await cap.waitForTimeout(150);
}
console.log('status:', await studio.getByTestId('cap-status').textContent());
console.log(`partial lines seen: ${partials.size}`);
console.log('final lines:'); for (const f of finals) console.log('  ' + f);
console.log(errors.length ? 'errors: ' + errors.join(' | ') : 'no page errors');
await browser.close();
