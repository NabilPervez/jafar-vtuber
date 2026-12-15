import { describe, expect, it } from 'vitest';
import { OneEuro, RigSmoother } from './smooth';

describe('one-euro filter', () => {
  it('cuts jitter at rest', () => {
    const f = new OneEuro(1, 0.02); let maxDev = 0;
    for (let i = 0; i < 300; i++) { const noisy = (i % 2 ? 0.02 : -0.02); const v = f.filter(noisy, i / 30); if (i > 30) maxDev = Math.max(maxDev, Math.abs(v)); }
    expect(maxDev).toBeLessThan(0.01);
  });
  it('follows a big move within a few frames', () => {
    const f = new OneEuro(1, 0.5); let v = 0;
    for (let i = 0; i < 60; i++) v = f.filter(i < 10 ? 0 : 1, i / 30);
    expect(v).toBeGreaterThan(0.95);
  });
  it('smooths every listed field except skipped ones', () => {
    const sm = new RigSmoother(['a', 'b'] as const);
    sm.apply({ a: 0, b: 0 }, 0, 1);
    const r = sm.apply({ a: 1, b: 1 }, 1 / 30, 1, new Set(['b'] as const));
    expect(r.a).toBeLessThan(1); expect(r.b).toBe(1);
  });
});
