import { RIG_VERSION, decodeRig, encodeRig, type RigState } from '../rig/state';

/** Messages Chrome (studio) sends to the OBS pages. Wrapped with app:'jafar' so other obs-websocket clients can ignore them. */
export type Command = 'brb' | 'live' | 'hideCaptions' | 'showCaptions';
export type BridgeMsg =
  | { k: 'rig'; v: number; n: number; ts: number; s: number[] }
  | { k: 'cap'; n: number; ts: number; text: string; final: boolean }
  | { k: 'cmd'; n: number; ts: number; c: Command }
  | { k: 'ping'; n: number; ts: number }
  | { k: 'stat'; n: number; ts: number; from: 'output' | 'captions'; rate: number; dropped: number; p50: number; p95: number; fps?: number };
export type Envelope = BridgeMsg & { app: 'jafar' };

const COMMANDS: ReadonlySet<string> = new Set(['brb', 'live', 'hideCaptions', 'showCaptions']);
export const MAX_CAPTION = 300;

export function rigMsg(s: RigState, n: number, ts = Date.now()): Envelope {
  return { app: 'jafar', k: 'rig', v: RIG_VERSION, n, ts, s: encodeRig(s) };
}
export function capMsg(text: string, final: boolean, n: number, ts = Date.now()): Envelope {
  return { app: 'jafar', k: 'cap', n, ts, text: text.slice(0, MAX_CAPTION), final };
}
export function cmdMsg(c: Command, n: number, ts = Date.now()): Envelope {
  return { app: 'jafar', k: 'cmd', n, ts, c };
}

export function statMsg(from: 'output' | 'captions', st: LinkStats, n: number, ts = Date.now(), fps?: number): Envelope {
  return { app: 'jafar', k: 'stat', n, ts, from, rate: st.rate, dropped: st.dropped, p50: st.latencyP50, p95: st.latencyP95, ...(fps !== undefined && { fps }) };
}

/** Validate anything that arrives (other clients share the obs-websocket channel). Returns null for foreign or malformed data. */
export function parseEnvelope(d: unknown): (Envelope & { rig?: RigState }) | null {
  if (!d || typeof d !== 'object') return null;
  const m = d as Record<string, unknown>;
  if (m.app !== 'jafar' || typeof m.n !== 'number' || typeof m.ts !== 'number') return null;
  switch (m.k) {
    case 'rig': {
      if (m.v !== RIG_VERSION) return null;
      const rig = decodeRig(m.s);
      return rig ? { ...(m as unknown as Envelope), rig } : null;
    }
    case 'cap':
      return typeof m.text === 'string' && typeof m.final === 'boolean'
        ? { app: 'jafar', k: 'cap', n: m.n, ts: m.ts, text: m.text.slice(0, MAX_CAPTION), final: m.final } : null;
    case 'cmd':
      return typeof m.c === 'string' && COMMANDS.has(m.c) ? { app: 'jafar', k: 'cmd', n: m.n, ts: m.ts, c: m.c as Command } : null;
    case 'ping':
      return { app: 'jafar', k: 'ping', n: m.n, ts: m.ts };
    case 'stat': {
      const nums = ['rate', 'dropped', 'p50', 'p95'].every(f => typeof m[f] === 'number');
      return nums && (m.from === 'output' || m.from === 'captions')
        ? { app: 'jafar', k: 'stat', n: m.n, ts: m.ts, from: m.from, rate: m.rate as number, dropped: m.dropped as number, p50: m.p50 as number, p95: m.p95 as number, ...(typeof m.fps === 'number' && { fps: m.fps }) } : null;
    }
    default:
      return null;
  }
}

/** Receiver-side stats for the bridge proof: message rate, gaps in sequence numbers, latency (same machine, so Date.now is shared). */
export class LinkStats {
  received = 0; dropped = 0; private lastN = -1; private lat: number[] = []; private times: number[] = [];
  note(n: number, sentTs: number, now = Date.now()) {
    if (this.lastN >= 0 && n > this.lastN + 1) this.dropped += n - this.lastN - 1;
    if (n > this.lastN) this.lastN = n;
    this.received++;
    this.lat.push(now - sentTs); if (this.lat.length > 300) this.lat.shift();
    this.times.push(now); while (this.times.length && now - this.times[0] > 1000) this.times.shift();
  }
  get rate() { return this.times.length; }
  get latencyP50() { return pct(this.lat, 0.5); }
  get latencyP95() { return pct(this.lat, 0.95); }
}
function pct(a: number[], p: number) { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; }
