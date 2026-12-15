// End-to-end run + screen recording of e2e/harness.html.
// Needs: vite dev server on :5173, tools/fake-obs.mjs on :4455 (password jafar-test), a y4m fake webcam.
// Usage: node e2e/record.mjs /tmp/actor.y4m /tmp/out-dir [seconds=24]
import { chromium } from 'playwright-core';
import { mkdirSync, writeFileSync } from 'node:fs';
import { localMediaPipe } from './routes.mjs';

const [cam, outDir = '/tmp/e2e/rec', secs = '24'] = process.argv.slice(2);
mkdirSync(`${outDir}/frames`, { recursive: true });
const B = 'http://localhost:5173';
const browser = await chromium.launch({
  executablePath: process.env.CHROME || '/usr/bin/google-chrome',
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
    '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${cam}`,
    '--autoplay-policy=no-user-gesture-required'],
});
const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
await ctx.grantPermissions(['camera'], { origin: B });
await localMediaPipe(ctx);
const log = [];
const page = await ctx.newPage();
page.on('pageerror', e => log.push('pageerror: ' + e.message));
await page.goto(B + '/');
await page.evaluate(() => localStorage.setItem('jafar-live-settings', JSON.stringify({ tracker: 'face', transport: 'obs', obsUrl: 'ws://127.0.0.1:4455', obsPassword: 'jafar-test', smoothing: 0.3, mouth: 3, head: 2, preview: false })));
await page.goto(B + '/e2e/harness.html');
await page.waitForTimeout(1500);

// screencast: JPEG frames with timestamps → constant-rate MP4 later
const cdp = await ctx.newCDPSession(page);
const frames = [];
cdp.on('Page.screencastFrame', async f => {
  const i = frames.length; frames.push({ t: f.metadata.timestamp, file: `${outDir}/frames/${String(i).padStart(5, '0')}.jpg` });
  writeFileSync(frames[i].file, Buffer.from(f.data, 'base64'));
  await cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
});
await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 82, everyNthFrame: 2 });
const mark = (name) => log.push(`${name} @ ${(Date.now() / 1000).toFixed(2)}`);
const tStart = Date.now() / 1000; mark('record start');

const studio = page.frameLocator('#studio');
await studio.getByRole('button', { name: 'Start camera' }).click();
await studio.getByText(/tracking/).first().waitFor({ timeout: 120000 }); mark('tracking');
const tTrack = Date.now() / 1000;
await page.waitForTimeout(300);
await studio.getByRole('button', { name: 'Calibrate' }).click();
const capField = studio.getByLabel('Test caption');
const say = async (text) => { await capField.pressSequentially(text, { delay: 25 }); await capField.press('Enter'); };
await page.waitForTimeout(1200);
await say('Salaam, everyone. Welcome back to the stream!');
await page.waitForTimeout(2500);
await say("Today: drive rush pressure in SF6.");
await page.waitForTimeout(3500);
await say('Watch for the DI, then punish.');
const remaining = Number(secs) - (Date.now() / 1000 - tTrack);
await page.waitForTimeout(Math.max(0, (remaining - 5) * 1000));
await studio.getByRole('button', { name: 'BRB freeze' }).click(); mark('brb');
await page.waitForTimeout(2500);
await studio.getByRole('button', { name: 'Back live' }).click(); mark('live');
await page.waitForTimeout(2500);
await cdp.send('Page.stopScreencast'); mark('stop');
const studioStatus = await studio.locator('text=/fps · face/').first().textContent().catch(() => '?');
const fakeObs = await (await fetch('http://127.0.0.1:4455/state')).json();
writeFileSync(`${outDir}/frames.json`, JSON.stringify({ frames, tStart, tTrack }));
writeFileSync(`${outDir}/log.json`, JSON.stringify({ log, studioStatus, fakeObs }, null, 1));
console.log(JSON.stringify({ frames: frames.length, trackDelay: (tTrack - tStart).toFixed(1), studioStatus, fakeObs, log: log.slice(-8) }, null, 1));
await browser.close();
