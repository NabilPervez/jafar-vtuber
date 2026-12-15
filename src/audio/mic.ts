import { BAND_EDGES, type Bands } from '../rig/mouth';

/** Microphone in the studio tab: loudness and voice bands for lip-sync (R4), and the stream captions read (R5).
 *  One getUserMedia call, shared, so Chrome only asks once and both features hear the same mic. */
export class Mic {
  stream?: MediaStream; ctx?: AudioContext;
  private analyser?: AnalyserNode; private time?: Float32Array<ArrayBuffer>; private freq?: Float32Array<ArrayBuffer>;
  get running() { return !!this.stream && this.stream.getAudioTracks().some(t => t.readyState === 'live'); }

  async start(deviceId?: string) {
    this.stop();
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { deviceId: deviceId ? { exact: deviceId } : undefined, echoCancellation: false, noiseSuppression: true, autoGainControl: false, channelCount: 1 },
      video: false,
    });
    this.ctx = new AudioContext();
    const src = this.ctx.createMediaStreamSource(this.stream);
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
