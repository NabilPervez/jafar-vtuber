import type { RigState } from './state';

/** Keeps Jafar alive when tracking drops (PRD R8): drift to neutral, auto-blink. Deterministic given an rng. */
export class Idle {
  private nextBlink = 2; private blinkT = -1;
  constructor(private rng: () => number = Math.random) {}
  step(s: RigState, tSec: number, dt: number): RigState {
    const o = { ...s };
    const decay = Math.pow(0.9, dt * 60);
    for (const k of ['yaw', 'pitch', 'roll', 'jaw', 'gazeX', 'gazeY', 'smile', 'brow', 'lean', 'shoulderTilt'] as const) o[k] *= decay;
    o.yaw += Math.sin(tSec * 0.4) * 0.002 * dt * 60; // gentle sway, settles near ±0.02 rad
    o.vowel = 0;
    if (this.blinkT < 0 && tSec > this.nextBlink) this.blinkT = 0;
    if (this.blinkT >= 0) {
      this.blinkT += dt;
      const c = this.blinkT < 0.08 ? this.blinkT / 0.08 : Math.max(0, 1 - (this.blinkT - 0.08) / 0.1);
      o.blinkL = o.blinkR = c;
      if (this.blinkT > 0.2) { this.blinkT = -1; this.nextBlink = tSec + 2.5 + this.rng() * 3; }
    } else o.blinkL = o.blinkR = 0;
    return o;
  }
}
