// Serve MediaPipe wasm + models locally during tests (CDN and Google storage may be unreachable in CI/sandboxes).
// MP_FACE_MODEL=/path/face_landmarker.task  (optional; without it the real Google URL is used)
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('..', import.meta.url));
export async function localMediaPipe(ctx) {
  await ctx.route(/cdn\.jsdelivr\.net\/npm\/@mediapipe\/tasks-vision@[^/]+\/wasm\/(.+)$/, route => {
    const name = route.request().url().split('/wasm/')[1].split('?')[0];
    const p = `${root}node_modules/@mediapipe/tasks-vision/wasm/${name}`;
    if (!/^[\w.-]+$/.test(name) || !existsSync(p)) return route.fulfill({ status: 404 });
    route.fulfill({ body: readFileSync(p), contentType: name.endsWith('.wasm') ? 'application/wasm' : 'text/javascript' });
  });
  if (process.env.MP_FACE_MODEL) {
    await ctx.route(/face_landmarker\.task$/, route => route.fulfill({ body: readFileSync(process.env.MP_FACE_MODEL), contentType: 'application/octet-stream' }));
  }
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/, route => route.abort()); // offline: fall back to system fonts
}
