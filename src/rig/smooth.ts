/** One-euro filter (Casiez et al. 2012): little smoothing when moving fast, lots when still. Kills jitter at rest without lag on big moves. */
export class OneEuro {
  private x?: number; private dx = 0; private t?: number;
  constructor(public minCutoff = 1.2, public beta = 0.02, public dCutoff = 1) {}
  private static alpha(cutoff: number, dt: number) { const tau = 1 / (2 * Math.PI * cutoff); return 1 / (1 + tau / dt); }
  reset() { this.x = undefined; this.t = undefined; this.dx = 0; }
  filter(value: number, tSec: number): number {
    if (this.x === undefined || this.t === undefined || tSec <= this.t) { this.x = value; this.t = tSec; return value; }
    const dt = tSec - this.t; this.t = tSec;
    const rawDx = (value - this.x) / dt;
    this.dx += OneEuro.alpha(this.dCutoff, dt) * (rawDx - this.dx);
    const cutoff = this.minCutoff + this.beta * Math.abs(this.dx);
    this.x += OneEuro.alpha(cutoff, dt) * (value - this.x);
    return this.x;
  }
}

/** A one-euro filter per field. `strength` 0..1 maps onto minCutoff (0 = raw, 1 = very smooth). */
export class RigSmoother<K extends string> {
  private f = new Map<K, OneEuro>();
  constructor(private keys: readonly K[]) {}
  /** Forget history for these keys, so a value that reappears (a hand coming back into frame) jumps instead of gliding in. */
  reset(keys: readonly K[]) { for (const k of keys) this.f.get(k)?.reset(); }
  apply(values: Record<K, number>, tSec: number, strength: number, skip: ReadonlySet<K> = new Set()) {
    const minCutoff = 0.4 + (1 - Math.min(1, Math.max(0, strength))) * 6;
    for (const k of this.keys) {
      if (skip.has(k)) continue;
      let e = this.f.get(k); if (!e) { e = new OneEuro(); this.f.set(k, e); }
      e.minCutoff = minCutoff;
      values[k] = e.filter(values[k], tSec);
    }
    return values;
  }
}
