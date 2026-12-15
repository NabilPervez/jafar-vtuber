// Self-host MediaPipe (PRD R1): copy the wasm out of node_modules and download the official models into public/,
// so the studio works offline and doesn't depend on a CDN mid-stream. Runs before `npm run dev` and `npm run build`.
// Never fails the build: if a download can't happen (offline), the studio falls back to the official URLs at runtime.
import { copyFileSync, createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, unlinkSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const root = fileURLToPath(new URL('..', import.meta.url));
const pub = `${root}public`;
const MODELS = {
  'face_landmarker.task': 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
  'holistic_landmarker.task': 'https://storage.googleapis.com/mediapipe-models/holistic_landmarker/holistic_landmarker/float16/latest/holistic_landmarker.task',
};

// 1) wasm: always refresh from the installed npm package so it matches the JS API version
const src = `${root}node_modules/@mediapipe/tasks-vision/wasm`, dst = `${pub}/mediapipe/wasm`;
mkdirSync(dst, { recursive: true });
for (const f of readdirSync(src).filter(f => f.startsWith('vision_wasm_internal'))) copyFileSync(`${src}/${f}`, `${dst}/${f}`);
console.log(`[models] wasm copied (${readdirSync(dst).length} files)`);

// 2) models: download once; --force re-downloads
mkdirSync(`${pub}/models`, { recursive: true });
const force = process.argv.includes('--force');
for (const [name, url] of Object.entries(MODELS)) {
  const out = `${pub}/models/${name}`;
  if (existsSync(out) && statSync(out).size > 100_000 && !force) { console.log(`[models] ${name} present`); continue; }
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(120_000) });
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
    await pipeline(Readable.fromWeb(res.body), createWriteStream(`${out}.part`));
    const buf = readFileSync(`${out}.part`);
    if (buf[0] !== 0x50 || buf[1] !== 0x4b) throw new Error('not a .task bundle (expected a zip)'); // e.g. a proxy error page
    renameSync(`${out}.part`, out);
    console.log(`[models] ${name} downloaded, ${(buf.length / 1e6).toFixed(1)} MB, sha256 ${createHash('sha256').update(buf).digest('hex')}`);
  } catch (e) {
    try { unlinkSync(`${out}.part`); } catch { /* nothing to clean */ }
    console.warn(`[models] couldn't download ${name} (${e.message}); the studio will load it from Google at runtime`);
  }
}
