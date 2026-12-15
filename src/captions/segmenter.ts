/** Splits the mic stream into spoken lines (PRD R5). Pure: time comes from the sample count, so it's deterministic in tests.
 *  While you talk it asks for a partial transcript every `partialMs`; after `hangMs` of quiet (or `maxMs` of talking) it closes the line. */
export const SR = 16000;

export interface SegmenterOptions { gateDb: number; hangMs: number; maxMs: number; partialMs: number; preRollMs: number; minSpeechMs: number }
export const SEG_DEFAULTS: SegmenterOptions = { gateDb: -45, hangMs: 550, maxMs: 9000, partialMs: 700, preRollMs: 300, minSpeechMs: 250 };
export type SegEvent = { type: 'partial' | 'final'; id: number; audio: Float32Array; endMs: number };

export const chunkDb = (x: Float32Array) => { let s = 0; for (const v of x) s += v * v; return 10 * Math.log10(s / Math.max(1, x.length) + 1e-10); };

export class Segmenter {
  opts: SegmenterOptions;
  private pre: Float32Array[] = []; private preLen = 0;
  private cur: Float32Array[] = []; private curLen = 0;
  private speaking = false; private voicedMs = 0; private lastVoiceMs = 0; private lastPartialMs = 0; private startMs = 0;
  private clockMs = 0; private nextId = 1; private id = 0;

  constructor(opts: Partial<SegmenterOptions> = {}) { this.opts = { ...SEG_DEFAULTS, ...opts }; }
  get active() { return this.speaking; }

  push(chunk: Float32Array): SegEvent[] {
    const o = this.opts, ms = chunk.length / SR * 1000, out: SegEvent[] = [];
    this.clockMs += ms;
    const voiced = chunkDb(chunk) > o.gateDb;
    if (!this.speaking) {
      // keep up to preRollMs of audio before the first voiced chunk, so the first syllable isn't clipped
      while (this.pre.length && this.preLen - this.pre[0].length >= o.preRollMs / 1000 * SR - 1) this.preLen -= this.pre.shift()!.length;
      this.pre.push(chunk); this.preLen += chunk.length;
      if (voiced) {
        this.speaking = true; this.id = this.nextId++;
        this.cur = this.pre; this.curLen = this.preLen; this.pre = []; this.preLen = 0;
        this.voicedMs = ms; this.lastVoiceMs = this.startMs = this.lastPartialMs = this.clockMs;
      }
      return out;
    }
    this.cur.push(chunk); this.curLen += chunk.length;
    if (voiced) { this.voicedMs += ms; this.lastVoiceMs = this.clockMs; }
    const quiet = this.clockMs - this.lastVoiceMs >= o.hangMs, long = this.clockMs - this.startMs >= o.maxMs;
    if (quiet || long) {
      if (this.voicedMs >= o.minSpeechMs) out.push({ type: 'final', id: this.id, audio: this.audio(), endMs: this.clockMs });
      this.speaking = false; this.cur = []; this.curLen = 0;
      if (long && !quiet) { // still talking: start the next line straight away
        this.speaking = true; this.id = this.nextId++; this.voicedMs = 0; this.startMs = this.lastPartialMs = this.clockMs;
      }
    } else if (this.clockMs - this.lastPartialMs >= o.partialMs && this.voicedMs >= o.minSpeechMs) {
      this.lastPartialMs = this.clockMs;
      out.push({ type: 'partial', id: this.id, audio: this.audio(), endMs: this.clockMs });
    }
    return out;
  }

  private audio() {
    const a = new Float32Array(this.curLen); let o = 0;
    for (const c of this.cur) { a.set(c, o); o += c.length; }
    return a;
  }
}
