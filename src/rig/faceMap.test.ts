import { describe, expect, it } from 'vitest';
import { anglesFromMatrix, mapFace } from './faceMap';

const ident = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const rotY = (a: number) => [Math.cos(a), 0, -Math.sin(a), 0, 0, 1, 0, 0, Math.sin(a), 0, Math.cos(a), 0, 0, 0, 0, 1];
const cal = { yaw: 0, pitch: 0, roll: 0, jaw: 0 };
const set = { head: 1, mouth: 1.6, blink: 0.45, mirror: true };

describe('face mapping', () => {
  it('reads zero angles from an identity matrix', () => {
    const a = anglesFromMatrix(ident);
    expect(a.yaw).toBeCloseTo(0); expect(a.pitch).toBeCloseTo(0); expect(a.roll).toBeCloseTo(0);
  });
  it('reads yaw from a Y rotation', () => {
    expect(anglesFromMatrix(rotY(0.3)).yaw).toBeCloseTo(0.3, 5);
  });
  it('subtracts calibration and mirrors yaw', () => {
    const m = mapFace({}, { yaw: 0.3, pitch: 0, roll: 0 }, { ...cal, yaw: 0.1 }, set);
    expect(m.yaw).toBeCloseTo(-0.2);
    expect(mapFace({}, { yaw: 0.3, pitch: 0, roll: 0 }, cal, { ...set, mirror: false }).yaw).toBeCloseTo(0.3);
  });
  it('scales and clamps the jaw', () => {
    expect(mapFace({ jawOpen: 0.25 }, { yaw: 0, pitch: 0, roll: 0 }, cal, set).jaw).toBeCloseTo(0.4);
    expect(mapFace({ jawOpen: 0.9 }, { yaw: 0, pitch: 0, roll: 0 }, cal, set).jaw).toBe(1);
  });
  it('closes an eye past the blink threshold and swaps sides when mirrored', () => {
    const m = mapFace({ eyeBlinkLeft: 0.9, eyeBlinkRight: 0 }, { yaw: 0, pitch: 0, roll: 0 }, cal, set);
    expect(m.blinkL).toBe(1); expect(m.blinkR).toBe(0);
    const u = mapFace({ eyeBlinkLeft: 0.9, eyeBlinkRight: 0 }, { yaw: 0, pitch: 0, roll: 0 }, cal, { ...set, mirror: false });
    expect(u.blinkR).toBe(1);
  });
});
