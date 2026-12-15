import { Puppet2D, loadImage } from '../render/puppet2d';
import { loadHands, pickArt } from '../render/art';
import { Idle } from '../rig/idle';
import { RIG_FIELDS, neutralRig, type RigState } from '../rig/state';
import { LinkStats, statMsg } from '../bridge/protocol';
import { transportFromParams } from '../bridge/transport';

/** OBS Browser Source: draws only what the studio sends (PRD R6). No camera or mic access needed here.
 *  URL params: ?obs=ws://127.0.0.1:4455&pw=… | ?bridge=local · &bg=green · &debug · &art=v1 */
const q = new URLSearchParams(location.search);
if (q.get('bg') === 'green') document.body.classList.add('green');
const debug = q.has('debug'), debugHidden = q.get('debug') === 'hidden';
const dbg = document.getElementById('debug')!;
if (debug && !debugHidden) dbg.style.display = 'block';

const canvas = document.getElementById('stage') as HTMLCanvasElement;
const art = pickArt(q);
const puppet = new Puppet2D(canvas, await loadImage(art.url), art.rig, await loadHands());
const fit = () => puppet.resize(innerWidth, innerHeight);
addEventListener('resize', fit); fit();

const link = transportFromParams(q);
const stats = new LinkStats();
let target: RigState = neutralRig(), shown: RigState = neutralRig();
let lastRigAt = -1e9, frozen = false, linkStatus = 'idle', seq = 0;

link.onStatus((s, d) => { linkStatus = `${s}${d ? ` (${d})` : ''}`; });
link.onMessage(m => {
  if (m.k === 'rig' && m.rig) {
    stats.note(m.n, m.ts);
    if (!frozen) { target = m.rig; lastRigAt = performance.now(); }
  } else if (m.k === 'cmd') {
    if (m.c === 'brb') frozen = true;
    if (m.c === 'live') frozen = false;
  }
});
setInterval(() => { if (stats.received) link.send(statMsg('output', stats, seq++, Date.now(), draws.length)); }, 1000);

const idle = new Idle();
let prev = performance.now();
const draws: number[] = [];
function frame(now: number) {
  const t = now / 1000, dt = Math.min(0.1, (now - prev) / 1000); prev = now;
  // R8: only idle here when the studio itself goes quiet or BRB is on. A lost face is handled in the studio
  // (idle head + mic mouth), so its updates keep drawing: covering the camera never freezes Jafar's mouth.
  const lost = frozen || now - lastRigAt > 500;
  if (lost) {
    shown = idle.step(shown, t, dt);
  } else {
    // studio sends ~30 Hz; ease toward the latest state so 60 fps output stays smooth (blinks stay snappy)
    const a = 1 - Math.pow(1 - 0.55, dt * 60), ab = 1 - Math.pow(1 - 0.85, dt * 60);
    const next = { ...shown };
    for (const f of RIG_FIELDS) next[f] = shown[f] + (target[f] - shown[f]) * (f.startsWith('blink') ? ab : a);
    next.vowel = target.vowel; next.handL = target.handL; next.handR = target.handR; next.expr = target.expr; next.face = target.face;
    shown = next;
  }
  puppet.draw(shown, t);
  draws.push(now); while (draws.length && now - draws[0] > 1000) draws.shift();
  if (debug) dbg.textContent = `link ${linkStatus} · draw ${draws.length} fps\nrig ${stats.rate}/s · dropped ${stats.dropped} · latency p50 ${stats.latencyP50} ms p95 ${stats.latencyP95} ms\n${lost ? (frozen ? 'BRB (frozen)' : 'idle') : 'live'}`;
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
(window as unknown as { __shown: () => RigState; __frozen: () => boolean }).__shown = () => shown; // test hooks
(window as unknown as { __frozen: () => boolean }).__frozen = () => frozen;
