// Sprint 2 smoke test (R4/R8): no camera at all, only Chrome's fake mic (a periodic beep). The studio must keep sending
// a moving mouth with vowels, and the OBS page must draw it, i.e. a lost face never freezes Jafar. Needs `npm run dev`.
import { chromium } from 'playwright-core';
const B = 'http://localhost:5173';
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome',
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
const ctx = await browser.newContext();
await ctx.grantPermissions(['microphone', 'camera'], { origin: B });
const errors = [], results = [];
const check = (name, ok, d = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${d ? ' · ' + d : ''}`); };
const studio = await ctx.newPage(); studio.on('pageerror', e => errors.push('studio: ' + e.message));
await studio.goto(B + '/');
await studio.evaluate(() => localStorage.setItem('jafar-live-settings', JSON.stringify({ transport: 'local', micGate: -50 })));
await studio.reload();
const out = await ctx.newPage(); out.on('pageerror', e => errors.push('output: ' + e.message));
await out.goto(B + '/output.html?bridge=local');
await studio.bringToFront();
await studio.getByRole('button', { name: 'Start mic' }).click();
await studio.waitForTimeout(1500);
check('mic starts', (await studio.getByTestId('mic-status').textContent()).includes('on'));
let maxJaw = 0, closed = 0, vowels = new Set(), samples = 0;
for (let i = 0; i < 60; i++) {
  await out.waitForTimeout(100);
  const s = await out.evaluate(() => window.__shown?.());
  if (!s) continue; samples++;
  maxJaw = Math.max(maxJaw, s.jaw); if (s.jaw < 0.05) closed++; if (s.vowel) vowels.add(s.vowel);
}
const snap = await studio.evaluate(() => window.__engine.debugSnapshot());
check('face is lost (no camera started)', snap.rig.face === 0);
check('mic opens the mouth on the OBS page with no face', maxJaw > 0.2, `max jaw ${maxJaw.toFixed(2)}`);
check('mouth also closes between beeps (gate works)', closed > 3, `${closed}/${samples} closed samples`);
check('mic picks vowel shapes', vowels.size >= 1, [...vowels].join(','));
await studio.getByRole('checkbox', { name: /Mic moves the mouth/ }).uncheck();
await studio.waitForTimeout(800);
let after = 0; for (let i = 0; i < 15; i++) { await out.waitForTimeout(100); after = Math.max(after, (await out.evaluate(() => window.__shown().jaw))); }
check('turning mic mouth off closes it', after < 0.05, after.toFixed(3));
check('no page errors', errors.length === 0, errors.join(' | '));
await browser.close(); process.exit(results.every(Boolean) ? 0 : 1);
