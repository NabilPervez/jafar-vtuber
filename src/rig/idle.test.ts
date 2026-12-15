import { describe, expect, it } from 'vitest';
import { Idle } from './idle';
import { neutralRig } from './state';

describe('idle fallback', () => {
  it('drifts a held pose back toward neutral', () => {
    const idle = new Idle(() => 0); let s = neutralRig(); s.yaw = 0.8; s.jaw = 1;
    for (let i = 0; i < 120; i++) s = idle.step(s, i / 60, 1 / 60);
    expect(Math.abs(s.yaw)).toBeLessThan(0.05); expect(s.jaw).toBeLessThan(0.01);
  });
  it('blinks on its own', () => {
    const idle = new Idle(() => 0); let s = neutralRig(); let maxBlink = 0;
    for (let i = 0; i < 300; i++) { s = idle.step(s, i / 60, 1 / 60); maxBlink = Math.max(maxBlink, s.blinkL); }
    expect(maxBlink).toBeGreaterThan(0.9);
  });
});
