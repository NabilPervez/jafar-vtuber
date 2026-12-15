import { describe, expect, it } from 'vitest';
import { handBox, V2_RIG, VISEMES } from './puppet2d';
import { Vowel } from '../rig/state';

describe('hand placement', () => {
  const H = V2_RIG.hands!;
  it('puts the palm centre where the camera says, inside the hand area', () => {
    const b = handBox(H, 300, 490, 0, 0);
    expect(b.x + b.w * H.palm[0]).toBeCloseTo(H.handX[0]); expect(b.y + b.h * H.palm[1]).toBeCloseTo(H.handY[0]);
    const c = handBox(H, 300, 490, 1, 1);
    expect(c.x + c.w * H.palm[0]).toBeCloseTo(H.handX[1]); expect(c.y + c.h * H.palm[1]).toBeCloseTo(H.handY[1]);
  });
  it('scales the sprite', () => {
    const b = handBox(H, 300, 490, 0.5, 0.5); expect(b.w).toBeCloseTo(300 * H.handScale); expect(b.h).toBeCloseTo(490 * H.handScale);
  });
  it('a hand at rest low in the camera is mostly below the frame', () => {
    const b = handBox(H, 300, 490, 0.5, 1); expect(b.y + b.h * H.palm[1]).toBeGreaterThan(V2_RIG.size);
  });
});

describe('visemes', () => {
  it('has a shape for every vowel; U and O are narrower than A, I is wider and flatter', () => {
    for (const v of [Vowel.None, Vowel.A, Vowel.I, Vowel.U, Vowel.E, Vowel.O]) expect(VISEMES[v]).toBeDefined();
    expect(VISEMES[Vowel.U].w).toBeLessThan(VISEMES[Vowel.A].w); expect(VISEMES[Vowel.O].w).toBeLessThan(VISEMES[Vowel.A].w);
    expect(VISEMES[Vowel.I].w).toBeGreaterThan(VISEMES[Vowel.A].w); expect(VISEMES[Vowel.I].h).toBeLessThan(VISEMES[Vowel.A].h);
  });
});
