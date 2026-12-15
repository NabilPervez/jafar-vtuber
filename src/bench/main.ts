import '../styles.css';
import { FaceTracker, createHolistic, openCamera, cameraError } from '../track/faceTracker';

/** Sprint 0 budget bench (PRD Budgets): run on the streaming PC with SF6 + OBS open. Measures tracker fps and per-frame cost. */
const root = document.getElementById('root')!;
root.innerHTML = `<main class="mx-auto max-w-2xl space-y-4 p-6">
  <h1 class="font-display text-2xl font-bold">Jafar Live · <span class="text-magenta">budget bench</span></h1>
  <p class="text-sm text-muted">Start SF6 and OBS first. Each test runs 20 seconds. Target: 30+ fps, p95 under 25 ms.</p>
  <div class="flex gap-2"><button id="face" class="rounded-lg bg-magenta px-3 py-2 text-sm font-semibold text-navy-950">Face Landmarker</button>
  <button id="hol" class="rounded-lg border border-navy-700 bg-navy-800 px-3 py-2 text-sm">Holistic Landmarker</button></div>
  <video id="v" class="w-64 rounded-lg -scale-x-100" muted playsinline></video>
  <pre id="out" class="whitespace-pre-wrap rounded-lg bg-navy-900 p-3 text-xs"></pre></main>`;
const out = document.getElementById('out')!, video = document.getElementById('v') as HTMLVideoElement;
const log = (s: string) => { out.textContent += s + '\n'; };

async function run(kind: 'face' | 'holistic') {
  try {
    if (!video.srcObject) { video.srcObject = await openCamera(); await video.play(); }
    log(`${kind}: loading model…`);
    const t0 = performance.now();
    let detect: (now: number) => void;
    if (kind === 'face') { const f = new FaceTracker(); await f.init(); detect = now => { f.detect(video, now); }; }
    else { const h = await createHolistic(); let last = -1; detect = now => { if (video.currentTime !== last) { last = video.currentTime; h.detectForVideo(video, now); } }; }
    log(`${kind}: loaded in ${Math.round(performance.now() - t0)} ms, running 20 s…`);
    const costs: number[] = []; let frames = 0; let lastT = -1; const end = performance.now() + 20_000;
    await new Promise<void>(res => {
      const loop = (now: number) => {
        if (video.currentTime !== lastT) { lastT = video.currentTime; const a = performance.now(); detect(now); costs.push(performance.now() - a); frames++; }
        if (now < end) requestAnimationFrame(loop); else res();
      };
      requestAnimationFrame(loop);
    });
    costs.sort((a, b) => a - b);
    const p = (q: number) => costs[Math.min(costs.length - 1, Math.floor(q * costs.length))]?.toFixed(1);
    const fps = frames / 20;
    log(`${kind}: ${fps.toFixed(1)} fps · cost p50 ${p(0.5)} ms · p95 ${p(0.95)} ms → ${fps >= 30 && Number(p(0.95)) < 25 ? 'PASS' : 'CHECK'}\n`);
  } catch (e) { log(`${kind}: ${cameraError(e)}`); }
}
document.getElementById('face')!.onclick = () => void run('face');
document.getElementById('hol')!.onclick = () => void run('holistic');
