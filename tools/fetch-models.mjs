// Self-host MediaPipe (PRD R1): copy the wasm out of node_modules and download the official models into public/,
// so the studio works offline and doesn't depend on a CDN mid-stream. Runs before `npm run dev` and `npm run build`.
// Never fails the build: if a download can't happen (offline), the studio falls back to the official URLs at runtime.
import { copyFileSync, createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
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

// 1b) ONNX Runtime wasm for the caption worker (S3), from its npm package
const ortSrc = `${root}node_modules/onnxruntime-web/dist`, ortDst = `${pub}/ort`;
mkdirSync(ortDst, { recursive: true });
for (const f of readdirSync(ortSrc).filter(f => /^ort-wasm-simd-threaded\.(wasm|mjs)$/.test(f))) copyFileSync(`${ortSrc}/${f}`, `${ortDst}/${f}`);
console.log('[models] onnx runtime wasm copied');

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

// 3) Moonshine Tiny (captions, S3): the official quantized ONNX files ship inside Moonshine's own npm package (MIT),
//    so they come from the npm registry, not Hugging Face. Pinned version; files extracted from the tarball.
const MOONSHINE = { pkg: '@moonshine-ai/moonshine-js', version: '0.1.29', files: ['encoder_model.onnx', 'decoder_model_merged.onnx'] };
const mDir = `${pub}/models/moonshine-tiny`;
mkdirSync(mDir, { recursive: true });
if (MOONSHINE.files.every(f => existsSync(`${mDir}/${f}`)) && !force) console.log('[models] moonshine-tiny present');
else {
  try {
    const url = `https://registry.npmjs.org/${MOONSHINE.pkg}/-/moonshine-js-${MOONSHINE.version}.tgz`;
    const res = await fetch(url, { signal: AbortSignal.timeout(180_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const tar = gunzipSync(Buffer.from(await res.arrayBuffer()));
    // minimal tar reader: 512-byte headers, name at 0..100, octal size at 124..136
    for (let off = 0; off + 512 <= tar.length;) {
      const name = tar.toString('utf8', off, off + 100).replace(/\0.*$/s, ''); if (!name) break;
      const size = parseInt(tar.toString('utf8', off + 124, off + 136).replace(/\0.*$/s, '').trim() || '0', 8);
      const m = name.match(/dist\/model\/tiny\/quantized\/(.+\.onnx)$/);
      if (m && MOONSHINE.files.includes(m[1])) {
        const buf = tar.subarray(off + 512, off + 512 + size);
        writeFileSync(`${mDir}/${m[1]}`, buf);
        console.log(`[models] moonshine-tiny/${m[1]} ${(size / 1e6).toFixed(1)} MB, sha256 ${createHash('sha256').update(buf).digest('hex')}`);
      }
      off += 512 + Math.ceil(size / 512) * 512;
    }
  } catch (e) { console.warn(`[models] couldn't fetch Moonshine (${e.message}); captions stay off until \`npm run models\` succeeds`); }
}
