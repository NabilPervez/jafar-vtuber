// Sprint 4 soak + hotkeys + OBS restart, all through tools/fake-obs.mjs (real obs-websocket v5 protocol).
// Studio on localhost; puppet + captions pages on 127.0.0.1 (separate renderer processes, like OBS). Demo motion + live captions
// from a looping test voice run the whole time. Needs `npx vite --host` on :5173 and `npm run models` (Moonshine).
// Usage: node e2e/s4-soak.mjs /tmp/speech.wav [minutes=8]
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
const [wav = '/tmp/speech.wav', mins = '8'] = process.argv.slice(2);
const PW = 'jafar-test', OBS = 'http://127.0.0.1:4455';
const obs = spawn(process.execPath, ['tools/fake-obs.mjs', '4455', PW], { stdio: 'ignore' });
await new Promise(r => setTimeout(r, 800));
const obsGet = async p => (await fetch(OBS + p)).text();
const obsState = async () => JSON.parse(await obsGet('/state'));

const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome',
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream',
    `--use-file-for-fake-audio-capture=${wav}`, '--autoplay-policy=no-user-gesture-required', '--enable-precise-memory-info', '--js-flags=--expose-gc'] });
const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
await ctx.grantPermissions(['microphone', 'camera'], { origin: 'http://localhost:5173' });
const errors = [], results = [];
const check = (name, ok, d = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${d ? ' · ' + d : ''}`); };
const page = async (url, tag) => { const p = await ctx.newPage(); p.on('pageerror', e => errors.push(`${tag}: ${e.message}`)); await p.goto(url); return p; };

const studio = await page('http://localhost:5173/', 'studio');
await studio.evaluate(pw => localStorage.setItem('jafar-live-settings', JSON.stringify({ transport: 'obs', obsUrl: 'ws://127.0.0.1:4455', obsPassword: pw, preview: false, capBlocked: 'tight' })), PW);
await studio.reload();
const q = `obs=${encodeURIComponent('ws://127.0.0.1:4455')}&pw=${PW}`;
const out = await page(`http://127.0.0.1:5173/output.html?${q}&debug=hidden`, 'output');
const cap = await page(`http://127.0.0.1:5173/captions.html?${q}`, 'captions');
await studio.bringToFront();
await studio.getByRole('button', { name: 'Start demo motion' }).click();
await studio.getByRole('button', { name: 'Start captions' }).click();
for (let i = 0; i < 120 && !/listening/.test(await studio.getByTestId('cap-status').textContent()); i++) await studio.waitForTimeout(500);

const remote = () => studio.evaluate(() => window.__engine.remote.output);
// collect garbage first, so the number is what's really kept alive
const heap = p => p.evaluate(() => { globalThis.gc?.(); return Math.round((performance.memory?.usedJSHeapSize ?? 0) / 1e6); });
const lastTrigger = async () => (await studio.getByTestId('last-trigger').textContent().catch(() => '')) ?? '';
const capOn = () => cap.evaluate(() => document.getElementById('cap').classList.contains('on'));
const wait = ms => studio.waitForTimeout(ms);

// ---- hotkeys through OBS ----
await wait(8000);
await obsGet('/scene?name=BRB'); await wait(700);
check('OBS scene "BRB" freezes Jafar', /brb/i.test(await lastTrigger()) && await out.evaluate(() => window.__frozen()), (await lastTrigger()).trim());
await obsGet('/scene?name=Gameplay'); await wait(700);
check('leaving BRB goes back live', /live/.test(await lastTrigger()) && !(await out.evaluate(() => window.__frozen())));
await obsGet('/toggle?source=Jafar%20Captions&enabled=0'); await wait(500);
const ccBefore = (await obsState()).captions; await wait(10000);
const ccHidden = (await obsState()).captions - ccBefore, hiddenOn = await capOn();
check('hiding the captions source hides captions and pauses Twitch CC', !hiddenOn && ccHidden === 0, `CC lines while hidden: ${ccHidden}`);
await obsGet('/toggle?source=Jafar%20Captions&enabled=1'); await wait(9000);
check('showing it again resumes CC', (await obsState()).captions > ccBefore + ccHidden);
await obsGet('/toggle?source=Jafar%20Recalibrate&enabled=0'); await wait(500);
check('toggling "Jafar Recalibrate" recalibrates', /calibrate/.test(await lastTrigger()));

// ---- soak, with an OBS restart in the middle ----
const total = Number(mins) * 60_000, t0 = Date.now(), samples = [];
let restarted = false, restartAt = 0, recoveredMs = -1;
console.log('min  rate  dropped  p95ms  studioMB  outputMB  CC');
while (Date.now() - t0 < total) {
  await wait(30_000);
  const r = await remote() ?? {}, s = { min: ((Date.now() - t0) / 60000).toFixed(1), rate: r.rate ?? 0, dropped: r.dropped ?? 0, p95: r.p95 ?? 0,
    studio: await heap(studio), output: await heap(out), cc: (await obsState()).captions };
  samples.push(s); console.log(`${s.min.padStart(4)}  ${String(s.rate).padStart(4)}  ${String(s.dropped).padStart(7)}  ${String(s.p95).padStart(5)}  ${String(s.studio).padStart(8)}  ${String(s.output).padStart(8)}  ${s.cc}`);
  if (!restarted && Date.now() - t0 > total / 2) {
    restarted = true; await obsGet('/restart'); restartAt = Date.now();
    for (let i = 0; i < 60; i++) { await wait(500); const rr = await remote(); if (rr && rr.at > restartAt + 500 && rr.rate > 10) { recoveredMs = Date.now() - restartAt; break; } }
    console.log(`  OBS restarted → updates flowing again after ${recoveredMs} ms`);
  }
}
const first = samples[1] ?? samples[0], last = samples.at(-1);
check('reconnects by itself after OBS restarts', recoveredMs >= 0 && recoveredMs < 15000, `${recoveredMs} ms`);
check('puppet still receiving updates at the end', last.rate >= 8, `${last.rate}/s`);
check('studio memory stable (< +40% after warm-up)', last.studio <= first.studio * 1.4 + 3, `${first.studio} → ${last.studio} MB`);
check('puppet page memory stable', last.output <= first.output * 1.4 + 5, `${first.output} → ${last.output} MB`);
check('captions kept flowing to Twitch CC', last.cc > first.cc + 5, `${first.cc} → ${last.cc}`);
const finalStatus = await studio.getByTestId('cap-status').textContent();
check('caption worker still listening', /listening/.test(finalStatus), finalStatus);
check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close(); obs.kill();
process.exit(results.every(Boolean) ? 0 : 1);
