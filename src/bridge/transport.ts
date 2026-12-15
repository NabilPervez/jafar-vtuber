import OBSWebSocket, { EventSubscription } from 'obs-websocket-js';
import { parseEnvelope, type Envelope } from './protocol';

export type LinkStatus = 'idle' | 'connecting' | 'connected' | 'retrying' | 'error';
export type Received = NonNullable<ReturnType<typeof parseEnvelope>>;

export interface Transport {
  readonly kind: 'obs' | 'local';
  send(m: Envelope): void;
  /** Twitch closed captions (OBS only, works while streaming). */
  streamCaption?(text: string): Promise<void>;
  onMessage(fn: (m: Received) => void): () => void;
  onStatus(fn: (s: LinkStatus, detail?: string) => void): () => void;
  close(): void;
}

/** Same-browser transport for testing without OBS: studio and output open as tabs in one Chrome profile. */
export class LocalTransport implements Transport {
  readonly kind = 'local' as const;
  private ch = new BroadcastChannel('jafar-vtuber');
  private subs = new Set<(m: Received) => void>();
  constructor() {
    this.ch.onmessage = e => { const m = parseEnvelope(e.data); if (m) this.subs.forEach(f => f(m)); };
  }
  send(m: Envelope) { this.ch.postMessage(m); }
  onMessage(fn: (m: Received) => void) { this.subs.add(fn); return () => this.subs.delete(fn); }
  onStatus(fn: (s: LinkStatus, d?: string) => void) { fn('connected', 'local test channel'); return () => {}; }
  close() { this.ch.close(); }
}

/** obs-websocket v5 transport (PRD R6, R7). Rig state rides BroadcastCustomEvent; every connected client gets CustomEvent.
 *  Reconnects with backoff, so restarting OBS never needs a page reload. Sends while disconnected are dropped (state is live, not queued). */
export class ObsTransport implements Transport {
  readonly kind = 'obs' as const;
  private obs = new OBSWebSocket();
  private subs = new Set<(m: Received) => void>();
  private statusSubs = new Set<(s: LinkStatus, d?: string) => void>();
  private status: LinkStatus = 'idle';
  private closed = false; private retry = 0; private lastWhy = ''; private timer?: ReturnType<typeof setTimeout>;
  private inFlight = 0;

  constructor(private url: string, private password?: string) {
    this.obs.on('CustomEvent', d => { const m = parseEnvelope(d); if (m) this.subs.forEach(f => f(m)); });
    this.obs.on('ConnectionClosed', e => { if (!this.closed) this.scheduleRetry(e.message || 'closed'); });
    void this.connect();
  }
  private set(s: LinkStatus, d?: string) { this.status = s; this.statusSubs.forEach(f => f(s, d)); }
  private async connect() {
    clearTimeout(this.timer);
    this.set(this.retry ? 'retrying' : 'connecting', this.retry ? this.lastWhy : this.url);
    try {
      await this.obs.connect(this.url, this.password || undefined, { eventSubscriptions: EventSubscription.General });
      this.retry = 0; this.set('connected', this.url);
    } catch (e) {
      this.scheduleRetry((e as Error).message);
    }
  }
  private scheduleRetry(why: string) {
    if (this.closed) return;
    this.retry++; this.lastWhy = why;
    const wait = Math.min(10_000, 500 * 2 ** Math.min(5, this.retry));
    this.set('retrying', `${why} — retry in ${Math.round(wait / 1000)} s`);
    clearTimeout(this.timer); this.timer = setTimeout(() => void this.connect(), wait);
  }
  send(m: Envelope) {
    if (this.status !== 'connected') return;
    // never queue: if OBS is slow, drop rig frames instead of building lag
    if (m.k === 'rig' && this.inFlight > 2) return;
    this.inFlight++;
    this.obs.call('BroadcastCustomEvent', { eventData: m as unknown as Record<string, never> })
      .catch(() => {}).finally(() => { this.inFlight--; });
  }
  async streamCaption(text: string) {
    if (this.status !== 'connected' || !text.trim()) return;
    try { await this.obs.call('SendStreamCaption', { captionText: text }); } catch { /* only works while live; ignore */ }
  }
  onMessage(fn: (m: Received) => void) { this.subs.add(fn); return () => this.subs.delete(fn); }
  onStatus(fn: (s: LinkStatus, d?: string) => void) { this.statusSubs.add(fn); fn(this.status, this.url); return () => this.statusSubs.delete(fn); }
  close() { this.closed = true; clearTimeout(this.timer); void this.obs.disconnect(); }
}

/** Page URL params shared by studio links and OBS pages: ?bridge=local | ?obs=ws://127.0.0.1:4455&pw=… */
export function transportFromParams(q: URLSearchParams): Transport {
  if (q.get('bridge') === 'local') return new LocalTransport();
  return new ObsTransport(q.get('obs') || 'ws://127.0.0.1:4455', q.get('pw') || undefined);
}
