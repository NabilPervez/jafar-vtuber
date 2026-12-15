import { describe, expect, it } from 'vitest';
import { Envelope, Stable, micOpen, mixMouth, vowelFromBands, vowelFromBlendshapes } from './mouth';
import { Vowel } from './state';

describe('vowel from camera', () => {
  it('closed mouth is no vowel', () => expect(vowelFromBlendshapes({}, 0.02)).toBe(Vowel.None));
  it('open, relaxed is A', () => expect(vowelFromBlendshapes({ jawOpen: 0.5 }, 0.5)).toBe(Vowel.A));
  it('wide and slightly open is I, wider open is E', () => {
    const bs = { mouthStretchLeft: 0.4, mouthStretchRight: 0.4 };
    expect(vowelFromBlendshapes(bs, 0.12)).toBe(Vowel.I);
    expect(vowelFromBlendshapes(bs, 0.4)).toBe(Vowel.E);
  });
  it('rounded lips are U, rounded and open is O, even with a small jaw', () => {
    expect(vowelFromBlendshapes({ mouthPucker: 0.6 }, 0.05)).toBe(Vowel.U);
    expect(vowelFromBlendshapes({ mouthFunnel: 0.5 }, 0.45)).toBe(Vowel.O);
  });
});

describe('mic', () => {
  it('gates out room noise and scales above it', () => {
    expect(micOpen(-60, -45)).toBe(0);
    expect(micOpen(-30, -45)).toBeCloseTo(0.5);
    expect(micOpen(-5, -45)).toBe(1);
  });
  it('guesses vowels from band energy', () => {
    expect(vowelFromBands([1, 1, 1, 1], 0.02)).toBe(Vowel.None);
    expect(vowelFromBands([0.2, 0.2, 0.5, 0.4], 0.5)).toBe(Vowel.I);
    expect(vowelFromBands([0.3, 0.3, 0.3, 0.1], 0.5)).toBe(Vowel.E);
    expect(vowelFromBands([0.8, 0.1, 0.05, 0.05], 0.3)).toBe(Vowel.U);
    expect(vowelFromBands([0.8, 0.1, 0.05, 0.05], 0.7)).toBe(Vowel.O);
    expect(vowelFromBands([0.4, 0.4, 0.15, 0.05], 0.5)).toBe(Vowel.A);
  });
});

describe('mix camera and mic', () => {
  const cam = { jaw: 0.2, vowel: Vowel.U }, mic = { jaw: 0.8, vowel: Vowel.A };
  it('face tracked: camera shape, mic can open it further', () => {
    expect(mixMouth(cam, mic)).toEqual({ jaw: 0.8 * 0.85, vowel: Vowel.U });
  });
  it('face tracked, camera sees no vowel: mic vowel fills in while speaking', () => {
    expect(mixMouth({ jaw: 0.05, vowel: Vowel.None }, mic).vowel).toBe(Vowel.A);
    expect(mixMouth({ jaw: 0.0, vowel: Vowel.None }, { jaw: 0, vowel: Vowel.None }).vowel).toBe(Vowel.None);
  });
  it('face lost: the mic keeps the mouth moving (R8)', () => {
    expect(mixMouth(null, mic)).toEqual({ jaw: 0.8 * 0.9, vowel: Vowel.A });
  });
  it('camera only and nothing at all', () => {
    expect(mixMouth(cam, null)).toEqual(cam);
    expect(mixMouth(null, null)).toEqual({ jaw: 0, vowel: Vowel.None });
  });
});

describe('envelope and stable', () => {
  it('opens faster than it closes', () => {
    const e = new Envelope();
    const up = e.step(1, 1 / 60); e.value = 1;
    const down = 1 - e.step(0, 1 / 60);
    expect(up).toBeGreaterThan(down * 2);
  });
  it('needs two frames in a row to change', () => {
    const s = new Stable<number>(0, 2);
    expect(s.push(1)).toBe(0); expect(s.push(2)).toBe(0); expect(s.push(2)).toBe(2); expect(s.push(2)).toBe(2);
  });
});
