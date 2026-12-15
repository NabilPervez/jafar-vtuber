import { Segmenter, SR, type SegEvent } from './segmenter';
import { cleanCaption, isJunk, parseBlocked, parseReplaceList } from './replace';
import type { FromWorker, ToWorker } from './stt.worker';

export interface CaptionStats { state: string; lastMs: number; lagMs: number; lines: number }

/** Main-thread side of live captions: mic chunks → segmenter → worker → cleaned lines.
 *  Partials are skipped while the worker is busy (only the newest matters); finals always run, in order. */
export class Captioner {
  stats: CaptionStats = { state: 'off', lastMs: 0, lagMs: 0, lines: 0 };
  onLine?: (text: string, final: boolean) => void;
  onStats?: () => void;
  /** The worker died (out of memory, wasm fault). The engine restarts captions. */
  onCrash?: () => void;
  private worker?: Worker; private seg = new Segmenter();
  private running = false; private ready = false; private inflight = 0; private pendingPartial?: SegEvent;
  private finalized = new Set<number>(); private sentAt = new Map<number, number>();
  private rules = parseReplaceList(''); private blocked: RegExp | null = null;

  configure(o: { gateDb: number; replace: string; blocked: string }) {
    this.seg.opts.gateDb = o.gateDb; this.rules = parseReplaceList(o.replace); this.blocked = parseBlocked(o.blocked);
  }

  async start(base: string) {
    if (this.worker) return;
    this.set('loading caption model…');
    this.worker = new Worker(new URL('./stt.worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = (e: MessageEvent<FromWorker>) => this.receive(e.data);
    this.worker.onerror = e => { this.set(`caption worker crashed (${e.message}), restarting…`); this.stop(false); this.onCrash?.(); };
    this.running = true;
    this.send({ type: 'init', base });
  }
  stop(report = true) { this.worker?.terminate(); this.worker = undefined; this.running = this.ready = false; this.inflight = 0; this.pendingPartial = undefined; if (report) this.set('off'); }
  get on() { return this.running; }

  /** Feed 16 kHz mono audio from the mic. */
  push(chunk: Float32Array) {
    if (!this.running || !this.ready) return;
    for (const ev of this.seg.push(chunk)) {
      if (ev.type === 'final') { this.finalized.add(ev.id); this.pendingPartial = undefined; this.run(ev); }
      else if (this.inflight === 0) this.run(ev); else this.pendingPartial = ev;
    }
  }

  private run(ev: SegEvent) {
    this.inflight++; this.sentAt.set(ev.id * 2 + (ev.type === 'final' ? 1 : 0), performance.now());
    // copy, not transfer: the segmenter's buffer is rebuilt anyway and this keeps the worker message simple
    this.send({ type: 'run', id: ev.id, final: ev.type === 'final', audio: ev.audio });
  }
  private send(m: ToWorker) { this.worker?.postMessage(m); }

  private receive(m: FromWorker) {
    if (m.type === 'ready') { this.ready = true; this.set(`listening (model ${m.loadMs} ms, warm-up ${m.warmMs} ms)`); return; }
    if (m.type === 'error') { this.inflight = Math.max(0, this.inflight - 1); this.set(`caption error: ${m.message}`); return; }
    this.inflight = Math.max(0, this.inflight - 1);
    // a partial that comes back after its line was finalized is stale: drop it
    const stale = !m.final && this.finalized.has(m.id);
    const text = cleanCaption(m.text, this.rules, this.blocked);
    if (!stale && !isJunk(text)) {
      this.onLine?.(text, m.final);
      if (m.final) this.stats.lines++;
    }
    this.stats.lastMs = m.ms;
    if (m.final) {
      // lag from end of speech: the segmenter's hang time plus the time the worker took
      this.stats.lagMs = Math.round(this.seg.opts.hangMs + (performance.now() - (this.sentAt.get(m.id * 2 + 1) ?? performance.now())));
      if (this.finalized.size > 200) this.finalized.clear();
    }
    this.sentAt.delete(m.id * 2 + (m.final ? 1 : 0));
    if (this.inflight === 0 && this.pendingPartial) { const p = this.pendingPartial; this.pendingPartial = undefined; if (!this.finalized.has(p.id)) this.run(p); }
    this.onStats?.();
  }
  private set(state: string) { this.stats = { ...this.stats, state }; this.onStats?.(); }
}

export { SR };
