import { BAND_EDGES, type Bands } from '../rig/mouth';

/** 100 ms chunks of 16 kHz audio for captions. Runs on the audio thread; inlined so there's no extra file to serve. */
const TAP = `class Tap extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Float32Array(1600); this.n = 0; }
  process(inputs) { const ch = inputs[0] && inputs[0][0]; if (ch) for (let i = 0; i < ch.length; i++) {
    this.buf[this.n++] = ch[i]; if (this.n === 1600) { this.port.postMessage(this.buf, [this.buf.buffer]); this.buf = new Float32Array(1600); this.n = 0; } }
    return true; } }
registerProcessor('jafar-tap', Tap);`;

/** Microphone in the studio tab: loudness and voice bands for lip-sync (R4), and the stream captions read (R5).
 *  One getUserMedia call, shared, so Chrome only asks once and both features hear the same mic. */
export class Mic {
  stream?: MediaStream; ctx?: AudioContext;
  /** Receives 100 ms chunks of 16 kHz mono audio (captions). */
  onChunk?: (chunk: Float32Array) => void;
  private analyser?: AnalyserNode; private time?: Float32Array<ArrayBuffer>; private freq?: Float32Array<ArrayBuffer>;
  get running() { return !!this.stream && this.stream.getAudioTracks().some(t => t.readyState === 'live'); }

  async start(deviceId?: string) {
    this.stop();
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { deviceId: deviceId ? { exact: deviceId } : undefined, echoCancellation: false, noiseSuppression: true, autoGainControl: false, channelCount: 1 },
      video: false,
    });
    // 16 kHz is what Moonshine wants; Chrome resamples the mic for us. The analyser's bands stop at 4 kHz, under its 8 kHz limit.
    this.ctx = new AudioContext({ sampleRate: 16000 });
    const src = this.ctx.createMediaStreamSource(this.stream);
    try {
      await this.ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([TAP], { type: 'text/javascript' })));
      const tap = new AudioWorkletNode(this.ctx, 'jafar-tap'), mute = this.ctx.createGain(); mute.gain.value = 0;
      tap.port.onmessage = e => this.onChunk?.(e.data as Float32Array);
      src.connect(tap).connect(mute).connect(this.ctx.destination); // pulled by the graph, but silent
    } catch { /* no AudioWorklet: lip-sync still works, captions can't */ }
    this.analyser = this.ctx.createAnalyser(); this.analyser.fftSize = 2048; this.analyser.smoothingTimeConstant = 0.3;
    src.connect(this.analyser);
    this.time = new Float32Array(this.analyser.fftSize); this.freq = new Float32Array(this.analyser.frequencyBinCount);
    if (this.ctx.state === 'suspended') await this.ctx.resume();
  }

  /** Loudness in dBFS (about -100 silent .. 0 clipping) and energy per voice band. */
  read(): { db: number; bands: Bands } | null {
    const a = this.analyser, ctx = this.ctx; if (!a || !ctx || !this.time || !this.freq) return null;
    a.getFloatTimeDomainData(this.time);
    let sum = 0; for (const v of this.time) sum += v * v;
    const db = 10 * Math.log10(sum / this.time.length + 1e-10);
    a.getFloatFrequencyData(this.freq);
    const hz = ctx.sampleRate / a.fftSize, bands: Bands = [0, 0, 0, 0];
    for (let b = 0; b < 4; b++) {
      for (let i = Math.floor(BAND_EDGES[b] / hz); i < Math.ceil(BAND_EDGES[b + 1] / hz) && i < this.freq.length; i++) bands[b] += 10 ** (this.freq[i] / 10);
    }
    return { db, bands };
  }

  stop() {
    this.stream?.getTracks().forEach(t => t.stop()); void this.ctx?.close();
    this.stream = undefined; this.ctx = undefined; this.analyser = undefined;
  }
}

export function micError(e: unknown) {
  const n = (e as Error)?.name;
  return n === 'NotAllowedError' ? 'Mic permission denied. Allow it in Chrome and retry.'
    : n === 'NotFoundError' ? 'No microphone found.'
    : n === 'NotReadableError' ? 'Mic busy in another app.'
    : (e as Error)?.message || String(e);
}
