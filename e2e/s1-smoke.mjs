// Sprint 1 smoke test: studio + puppet over the local bridge, demo motion drives the new body/hand fields,
// asset resolution prefers self-hosted files, and a tracker that can't load fails with a readable message.
// Needs `npm run dev` on :5173. Usage: node e2e/s1-smoke.mjs   (CHROME=/path/to/chrome to override)
import { chromium } from 'playwright-core';

const B = 'http://localhost:5173';
const browser = await chromium.launch({
  executablePath: process.env.CHROME || '/usr/bin/google-chrome',
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
});
const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
await ctx.grantPermissions(['camera'], { origin: B });
const errors = [];
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` · ${detail}` : ''}`); };

const studio = await ctx.newPage();
studio.on('pageerror', e => errors.push('studio: ' + e.message));
await studio.goto(B + '/');
await studio.evaluate(() => localStorage.setItem('jafar-live-settings', JSON.stringify({ transport: 'local', tracker: 'holistic', preview: true })));
await studio.reload();
const out = await ctx.newPage();
out.on('pageerror', e => errors.push('output: ' + e.message));
await out.goto(B + '/output.html?bridge=local');
await studio.bringToFront();

// 1) asset resolution: wasm self-hosted, missing model → official URL
const assets = await studio.evaluate(async () => (await import('/src/track/tracker.ts')).resolveAssets('holistic'));
check('wasm served locally', assets.wasm.endsWith('/mediapipe/wasm'), assets.wasm);
check('missing model falls back to the official URL', assets.model.startsWith('https://storage.googleapis.com/'), assets.source);

// 2) demo motion: body and hand fields reach the puppet page
await studio.getByRole('button', { name: 'Start demo motion' }).click();
const seen = { tilt: 0, lean: 0, poses: new Set(), sides: new Set() };
for (let i = 0; i < 44; i++) { // ~22 s, enough for every pose on both hands
  await out.waitForTimeout(500);
  const s = await out.evaluate(() => window.__shown?.());
  if (!s) continue;
  seen.tilt = Math.max(seen.tilt, Math.abs(s.shoulderTilt)); seen.lean = Math.max(seen.lean, Math.abs(s.lean));
  if (s.handL) { seen.poses.add(s.handL); seen.sides.add('L'); }
  if (s.handR) { seen.poses.add(s.handR); seen.sides.add('R'); }
}
check('shoulder tilt reaches OBS page', seen.tilt > 0.05, seen.tilt.toFixed(3));
check('lean reaches OBS page', seen.lean > 0.1, seen.lean.toFixed(3));
check('all 4 hand poses reach OBS page', seen.poses.size === 4, [...seen.poses].join(','));
check('both hands reach OBS page', seen.sides.size === 2, [...seen.sides].join(','));
await studio.getByRole('button', { name: 'Stop demo motion' }).click();

// 3) tracker controls exist; Face only persists across reload
await studio.getByRole('button', { name: 'Face only' }).click();
await studio.reload();
const tr = await studio.evaluate(() => JSON.parse(localStorage.getItem('jafar-live-settings')).tracker);
check('tracker choice survives reload', tr === 'face', tr);
await studio.getByRole('button', { name: 'Face + body + hands' }).click();
const bodySlider = await studio.getByText('Shoulders + lean').count();
check('body slider shown for Holistic', bodySlider === 1);

// 4) camera start: in a sandbox without the models it must fail politely, never hang or throw
await studio.getByRole('button', { name: /Start camera/ }).click();
let cam = '';
for (let i = 0; i < 60; i++) {
  await studio.waitForTimeout(1000);
  cam = (await studio.getByTestId('cam-status').textContent()) ?? '';
  if (cam && !/^(loading|starting|Holistic failed)/.test(cam)) break;
}
const ok = /^tracking/.test(cam) || /^(Couldn|Camera)/.test(cam);
check('camera start ends in tracking or a readable error', ok, cam.slice(0, 160));

await studio.screenshot({ path: process.env.SHOT || '/tmp/s1-studio.png' });
check('no page errors', errors.length === 0, errors.join(' | '));
await browser.close();
process.exit(results.every(r => r.ok) ? 0 : 1);
