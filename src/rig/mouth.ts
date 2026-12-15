/** Lip-sync (PRD R4): pick Jafar's mouth from camera blendshapes and the mic, and keep it moving on mic alone when the face is lost (R8).
 *  Pure, so it's tested without a camera or microphone. */
import { Vowel } from './state';
import type { Blendshapes } from './faceMap';

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const avg = (a?: number, b?: number) => ((a ?? 0) + (b ?? 0)) / 2;

/** Vowel shape from the camera. `jaw` is the mapped 0..1 mouth opening. */
export function vowelFromBlendshapes(bs: Blendshapes, jaw: number): Vowel {
  const pucker = Math.max(bs.mouthPucker ?? 0, bs.mouthFunnel ?? 0);
  const wide = avg(bs.mouthStretchLeft, bs.mouthStretchRight) + avg(bs.mouthSmileLeft, bs.mouthSmileRight) * 0.5;
  if (pucker > 0.35) return jaw > 0.3 ? Vowel.O : Vowel.U;
  if (jaw < 0.08) return Vowel.None;
  if (wide > 0.3) return jaw > 0.25 ? Vowel.E : Vowel.I;
  return jaw > 0.15 ? Vowel.A : Vowel.None;
}

/** Mic loudness (dBFS) → mouth opening. Nothing below the gate; fully open `range` dB above it. */
export function micOpen(db: number, gateDb: number, range = 30) {
  return clamp01((db - gateDb) / range);
}

/** Energy in 4 voice bands: [250–700, 700–1200, 1200–2500, 2500–4000] Hz. */
export type Bands = [number, number, number, number];
export const BAND_EDGES = [250, 700, 1200, 2500, 4000] as const;

/** Rough vowel guess from where the voice's energy sits. Front vowels (I, E) carry more high energy; rounded ones (U, O) sit low.
 *  It's a guess, so the camera's read wins whenever the face is tracked. */
export function vowelFromBands(b: Bands, open: number): Vowel {
  if (open < 0.08) return Vowel.None;
  const total = b[0] + b[1] + b[2] + b[3];
  if (total <= 0) return Vowel.A;
  const low = b[0] / total, high = (b[2] + b[3]) / total;
  if (high > 0.5) return Vowel.I;
  if (high > 0.35) return Vowel.E;
  if (low > 0.6) return open > 0.5 ? Vowel.O : Vowel.U;
  return Vowel.A;
}

export interface MouthRead { jaw: number; vowel: Vowel }

/** Combine camera and mic. Face tracked: camera shape, mic can only open it further (fast speech the camera misses).
 *  Face lost: mic only. Neither: closed. */
export function mixMouth(camera: MouthRead | null, mic: MouthRead | null): MouthRead {
  if (camera && mic) {
    const jaw = Math.max(camera.jaw, mic.jaw * 0.85);
    return { jaw, vowel: camera.vowel !== Vowel.None ? camera.vowel : jaw > 0.08 ? mic.vowel : Vowel.None };
  }
  if (camera) return camera;
  if (mic) return { jaw: mic.jaw * 0.9, vowel: mic.vowel };
  return { jaw: 0, vowel: Vowel.None };
}

/** Fast attack, slower release, so the mouth snaps open on a syllable and closes naturally between words. */
export class Envelope {
  value = 0;
  constructor(private attack = 0.6, private release = 0.18) {}
  step(target: number, dt: number) {
    const k = target > this.value ? this.attack : this.release;
    this.value += (target - this.value) * (1 - Math.pow(1 - k, dt * 60));
    return this.value;
  }
}

/** Holds a discrete value until a new one has been seen `need` times in a row. Stops vowels flickering frame to frame. */
export class Stable<T> {
  private candidate: T; private count = 0;
  constructor(public value: T, private need = 2) { this.candidate = value; }
  push(v: T): T {
    if (v === this.value) { this.count = 0; return v; }
    if (v === this.candidate) this.count++; else { this.candidate = v; this.count = 1; }
    if (this.count >= this.need) { this.value = v; this.count = 0; }
    return this.value;
  }
}
