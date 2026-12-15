import { describe, expect, it } from 'vitest';
import { RIG_FIELDS, clampRig, decodeRig, encodeRig, neutralRig, Vowel } from './state';

describe('rig state', () => {
  it('round-trips through the wire format', () => {
    const s = neutralRig(); s.yaw = 0.12345; s.jaw = 0.5; s.vowel = Vowel.O; s.face = 1;
    const back = decodeRig(encodeRig(s))!;
    expect(back.yaw).toBeCloseTo(0.123, 3); expect(back.jaw).toBe(0.5); expect(back.vowel).toBe(Vowel.O); expect(back.face).toBe(1);
  });
  it('encodes one number per field, in field order', () => {
    expect(encodeRig(neutralRig())).toHaveLength(RIG_FIELDS.length);
  });
  it('clamps ranges, rounds ids and replaces non-finite values', () => {
    const s = neutralRig(); s.jaw = 4; s.yaw = -9; s.vowel = 2.6; s.gazeX = NaN;
    const c = clampRig(s);
    expect(c.jaw).toBe(1); expect(c.yaw).toBe(-1.2); expect(c.vowel).toBe(3); expect(c.gazeX).toBe(0);
  });
  it('rejects malformed arrays', () => {
    expect(decodeRig([1, 2, 3])).toBeNull();
    expect(decodeRig('x')).toBeNull();
    expect(decodeRig(RIG_FIELDS.map(() => 'a'))).toBeNull();
  });
});
