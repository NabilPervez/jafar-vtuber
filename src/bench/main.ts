import '../styles.css';
import { createTracker, openCamera, cameraError, type Tracker, type TrackerKind } from '../track/tracker';

/** Budget bench (PRD Budgets): run on the streaming PC with SF6 + OBS open. Measures tracker fps and per-frame cost.
 *  Angle check (S1): runs both trackers on the same frames and compares head angles, since Holistic's are rebuilt from landmarks. */
const root = document.getElementById('root')!;
root.innerHTML = `<main class="mx-auto max-w-2xl space-y-4 p-6">
  <h1 class="font-display text-2xl font-bold">Jafar Live · <span class="text-magenta">budget bench</span></h1>
  <p class="text-sm text-muted">Start SF6 and OBS first. Each speed test runs 20 seconds. Target: 30+ fps, p95 under 25 ms.</p>
  <div class="flex flex-wrap gap-2"><button id="face" class="rounded-lg bg-magenta px-3 py-2 text-sm font-semibold text-navy-950">Face Landmarker</button>
  <button id="hol" class="rounded-lg border border-navy-700 bg-navy-800 px-3 py-2 text-sm">Holistic Landmarker</button>
  <button id="ang" class="rounded-lg border border-navy-700 bg-navy-800 px-3 py-2 text-sm">Head angle check (15 s)</button></div>
  <p class="text-xs text-muted">Angle check: slowly turn your head left and right, nod, and tilt it while it runs.</p>
  <video id="v" class="w-64 rounded-lg -scale-x-100" muted playsinline></video>
  <pre id="out" class="whitespace-pre-wrap rounded-lg bg-navy-900 p-3 text-xs"></pre></main>`;
const out = document.getElementById('out')!, video = document.getElementById('v') as HTMLVideoElement;
const log = (s: string) => { out.textContent += s + '\n'; };
const buttons = [...document.querySelectorAll('button')];

async function camera() { if (!video.srcObject) { video.srcObject = await openCamera(); await video.play(); } }
async function load(kind: TrackerKind) {
  log(`${kind}: loading model…`);
  const t0 = performance.now(); const t = createTracker(kind); await t.init();
  log(`${kind}: loaded in ${Math.round(performance.now() - t0)} ms (${t.delegate}, models ${t.source})`);
  return t;
}
/** Calls `each` once per new camera frame for `ms`. */
function forFrames(ms: number, each: (now: number) => void) {
  let lastT = -1; const end = performance.now() + ms;
  return new Promise<void>(res => {
    const loop = (now: number) => {
      if (video.readyState >= 2 && video.currentTime !== lastT) { lastT = video.currentTime; each(now); }
      if (now < end) requestAnimationFrame(loop); else res();
    };
    requestAnimationFrame(loop);
  });
}

async function speed(kind: TrackerKind) {
  await camera(); const t = await load(kind);
  log(`${kind}: running 20 s…`);
  const costs: number[] = [];
  await forFrames(20_000, now => { const a = performance.now(); t.detect(video, now); costs.push(performance.now() - a); });
  t.close();
  costs.sort((a, b) => a - b);
  const p = (q: number) => costs[Math.min(costs.length - 1, Math.floor(q * costs.length))]?.toFixed(1);
  const fps = costs.length / 20;
  log(`${kind}: ${fps.toFixed(1)} fps · cost p50 ${p(0.5)} ms · p95 ${p(0.95)} ms → ${fps >= 30 && Number(p(0.95)) < 25 ? 'PASS' : 'CHECK'}\n`);
}

/** Pearson correlation; a negative value means one tracker's axis is flipped. */
function corr(a: number[], b: number[]) {
  const n = a.length, ma = a.reduce((s, x) => s + x, 0) / n, mb = b.reduce((s, x) => s + x, 0) / n;
  let sab = 0, saa = 0, sbb = 0;
  for (let i = 0; i < n; i++) { const da = a[i] - ma, db = b[i] - mb; sab += da * db; saa += da * da; sbb += db * db; }
  return saa && sbb ? sab / Math.sqrt(saa * sbb) : 0;
}

async function angles() {
  await camera();
  const face: Tracker = await load('face'), hol: Tracker = await load('holistic');
  log('angle check: running 15 s, move your head…');
  const A = { yaw: [[], []], pitch: [[], []], roll: [[], []] } as Record<'yaw' | 'pitch' | 'roll', [number[], number[]]>;
  await forFrames(15_000, now => {
    // detect() skips a frame it has already seen, so each tracker gets its own timestamp for the same frame
    const f = face.detect(video, now), h = hol.detect(video, now + 0.5);
    if (!f?.face || !h?.face) return;
    for (const k of ['yaw', 'pitch', 'roll'] as const) { A[k][0].push(f.face.angles[k]); A[k][1].push(h.face.angles[k]); }
  });
  face.close(); hol.close();
  const n = A.yaw[0].length;
  if (n < 30) { log(`angle check: only ${n} frames with a face from both trackers. Retry facing the camera.\n`); return; }
  for (const k of ['yaw', 'pitch', 'roll'] as const) {
    const [a, b] = A[k]; const r = corr(a, b);
    const range = (x: number[]) => Math.max(...x) - Math.min(...x);
    const gain = range(a) ? range(b) / range(a) : 0;
    log(`${k}: r = ${r.toFixed(2)} · Holistic range ${(gain * 100).toFixed(0)}% of Face → ${r > 0.8 ? 'PASS' : r < -0.5 ? 'FLIPPED (tell Claude)' : range(a) < 0.15 ? 'move more' : 'CHECK'}`);
  }
  log(`(${n} frames)\n`);
}

const run = (f: () => Promise<void>) => async () => {
  buttons.forEach(b => (b.disabled = true));
  try { await f(); } catch (e) { log(cameraError(e)); }
  buttons.forEach(b => (b.disabled = false));
};
document.getElementById('face')!.onclick = run(() => speed('face'));
document.getElementById('hol')!.onclick = run(() => speed('holistic'));
document.getElementById('ang')!.onclick = run(angles);
