import { describe, expect, it } from 'vitest';
import { anglesFromMatrix } from './faceMap';
import { FACE_PTS, HandPoseFilter, anglesFromLandmarks, assignHands, classifyHand, handPosition, mapShoulders, shoulderLine, type Pt } from './bodyMap';
import { HandPose } from './state';

// ---------- synthetic head: canonical points (x = subject's left, y up, z out of face), rotated, then projected to an image ----------
type V = [number, number, number];
const CANON: Record<number, V> = {
  [FACE_PTS.eyeR]: [-0.45, 0.35, 0], [FACE_PTS.eyeL]: [0.45, 0.35, 0],
  [FACE_PTS.forehead]: [0, 0.9, 0.1], [FACE_PTS.chin]: [0, -0.85, 0.1], [FACE_PTS.nose]: [0, 0, 0.5],
};
type M3 = number[][]; // row-major 3x3
const mul = (a: M3, b: M3): M3 => a.map(r => b[0].map((_, j) => r.reduce((s, v, k) => s + v * b[k][j], 0)));
const Rx = (a: number): M3 => [[1, 0, 0], [0, Math.cos(a), -Math.sin(a)], [0, Math.sin(a), Math.cos(a)]];
const Ry = (a: number): M3 => [[Math.cos(a), 0, Math.sin(a)], [0, 1, 0], [-Math.sin(a), 0, Math.cos(a)]];
const Rz = (a: number): M3 => [[Math.cos(a), -Math.sin(a), 0], [Math.sin(a), Math.cos(a), 0], [0, 0, 1]];
const colMajor = (r: M3) => [r[0][0], r[1][0], r[2][0], 0, r[0][1], r[1][1], r[2][1], 0, r[0][2], r[1][2], r[2][2], 0, 0, 0, 0, 1];
function faceImage(r: M3, aspect = 4 / 3, scale = 0.2): Pt[] {
  const lm: Pt[] = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
  for (const [i, p] of Object.entries(CANON)) {
    const c = r.map(row => row[0] * p[0] + row[1] * p[1] + row[2] * p[2]);
    lm[+i] = { x: 0.5 + c[0] * scale / aspect, y: 0.45 - c[1] * scale, z: -c[2] * scale / aspect };
  }
  return lm;
}

describe('head angles from landmarks', () => {
  const cases: [string, M3][] = [
    ['neutral', Rx(0)], ['yaw', Ry(0.4)], ['yaw other way', Ry(-0.3)], ['pitch', Rx(0.25)], ['roll', Rz(-0.2)],
    ['combined', mul(mul(Rz(0.1), Ry(0.35)), Rx(-0.15))],
  ];
  for (const [name, r] of cases) {
    it(`matches the matrix convention: ${name}`, () => {
      const want = anglesFromMatrix(colMajor(r)), got = anglesFromLandmarks(faceImage(r), 4 / 3);
      expect(got.yaw).toBeCloseTo(want.yaw, 4); expect(got.pitch).toBeCloseTo(want.pitch, 4); expect(got.roll).toBeCloseTo(want.roll, 4);
    });
  }
  it('does not depend on face size or position in frame', () => {
    const a = anglesFromLandmarks(faceImage(Ry(0.3), 16 / 9, 0.1), 16 / 9), b = anglesFromLandmarks(faceImage(Ry(0.3), 16 / 9, 0.3), 16 / 9);
    expect(a.yaw).toBeCloseTo(b.yaw, 5);
  });
});

// ---------- shoulders ----------
function pose(l: [number, number], r: [number, number], vis = 1): Pt[] {
  const p: Pt[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 1 }));
  p[11] = { x: l[0], y: l[1], visibility: vis }; p[12] = { x: r[0], y: r[1], visibility: vis };
  return p;
}
const level = pose([0.65, 0.7], [0.35, 0.7]); // subject's left shoulder sits on the image right
const A = 4 / 3, set = { body: 1, mirror: true };

describe('shoulders and lean', () => {
  const cal = shoulderLine(level, A)!;
  it('reads level shoulders as zero after calibration', () => {
    const m = mapShoulders(level, A, cal, set)!;
    expect(m.shoulderTilt).toBeCloseTo(0); expect(m.lean).toBeCloseTo(0);
  });
  it('tilts toward the dropped shoulder, mirrored', () => {
    const drop = pose([0.65, 0.75], [0.35, 0.7]); // subject's left shoulder lower
    // unmirrored: subject's left is on the viewer's right, so the viewer-right shoulder is lower: positive
    expect(mapShoulders(drop, A, cal, { ...set, mirror: false })!.shoulderTilt).toBeGreaterThan(0.05);
    expect(mapShoulders(drop, A, cal, set)!.shoulderTilt).toBeLessThan(-0.05);
  });
  it('leans by half a shoulder width for a full lean, and clamps', () => {
    const w = cal.width / A; // in normalized x
    const half = pose([0.65 + w / 2, 0.7], [0.35 + w / 2, 0.7]);
    expect(mapShoulders(half, A, cal, { ...set, mirror: false })!.lean).toBeCloseTo(1, 3);
    expect(mapShoulders(half, A, cal, set)!.lean).toBeCloseTo(-1, 3);
    const quarter = pose([0.65 + w / 4, 0.7], [0.35 + w / 4, 0.7]);
    expect(mapShoulders(quarter, A, cal, { ...set, mirror: false })!.lean).toBeCloseTo(0.5, 3);
    expect(mapShoulders(pose([0.95, 0.7], [0.65, 0.7]), A, cal, set)!.lean).toBe(-1);
  });
  it('scales with the body slider', () => {
    const drop = pose([0.65, 0.73], [0.35, 0.7]);
    const one = mapShoulders(drop, A, cal, set)!.shoulderTilt, two = mapShoulders(drop, A, cal, { ...set, body: 2 })!.shoulderTilt;
    expect(two).toBeCloseTo(one * 2, 5);
  });
  it('gives up when the shoulders are out of frame', () => {
    expect(mapShoulders(pose([0.65, 0.7], [0.35, 0.7], 0.2), A, cal, set)).toBeNull();
    expect(mapShoulders(undefined, A, cal, set)).toBeNull();
  });
  it('works before calibration', () => {
    expect(mapShoulders(level, A, { tilt: 0, cx: 0, width: 0 }, set)).not.toBeNull();
  });
});

// ---------- hands: wrist at the bottom, knuckles above, fingers up ----------
type Finger = 'up' | 'curl';
function hand({ fingers, thumb, at = [0.5, 0.8] }: { fingers: [Finger, Finger, Finger, Finger]; thumb: 'up' | 'side' | 'tucked'; at?: [number, number] }): Pt[] {
  const [ox, oy] = at; const P = (x: number, y: number, z = 0): Pt => ({ x: ox + x, y: oy + y, z });
  const lm: Pt[] = new Array(21);
  lm[0] = P(0, 0);
  const knuckleX = [-0.06, -0.02, 0.02, 0.06];
  fingers.forEach((f, i) => {
    const m = 5 + i * 4, kx = knuckleX[i];
    lm[m] = P(kx, -0.2);
    if (f === 'up') { lm[m + 1] = P(kx, -0.24); lm[m + 2] = P(kx, -0.28); lm[m + 3] = P(kx, -0.32); }
    else { lm[m + 1] = P(kx, -0.24, -0.02); lm[m + 2] = P(kx, -0.22, -0.05); lm[m + 3] = P(kx, -0.18, -0.04); }
  });
  lm[1] = P(-0.07, -0.05);
  if (thumb === 'up') { lm[2] = P(-0.1, -0.1); lm[3] = P(-0.1, -0.2); lm[4] = P(-0.1, -0.35); }
  else if (thumb === 'side') { lm[2] = P(-0.12, -0.08); lm[3] = P(-0.17, -0.11); lm[4] = P(-0.22, -0.14); }
  else { lm[2] = P(-0.05, -0.1); lm[3] = P(-0.01, -0.12); lm[4] = P(0.02, -0.14); }
  return lm;
}

describe('hand poses', () => {
  it('open hand', () => expect(classifyHand(hand({ fingers: ['up', 'up', 'up', 'up'], thumb: 'side' }))).toBe(HandPose.Open));
  it('open with a tucked thumb is still open', () => expect(classifyHand(hand({ fingers: ['up', 'up', 'up', 'up'], thumb: 'tucked' }))).toBe(HandPose.Open));
  it('point', () => expect(classifyHand(hand({ fingers: ['up', 'curl', 'curl', 'curl'], thumb: 'tucked' }))).toBe(HandPose.Point));
  it('peace sign snaps to point', () => expect(classifyHand(hand({ fingers: ['up', 'up', 'curl', 'curl'], thumb: 'tucked' }))).toBe(HandPose.Point));
  it('fist', () => expect(classifyHand(hand({ fingers: ['curl', 'curl', 'curl', 'curl'], thumb: 'tucked' }))).toBe(HandPose.Fist));
  it('thumbs up', () => expect(classifyHand(hand({ fingers: ['curl', 'curl', 'curl', 'curl'], thumb: 'up' }))).toBe(HandPose.ThumbsUp));
  it('thumb out sideways on a fist is a fist, not thumbs up', () => expect(classifyHand(hand({ fingers: ['curl', 'curl', 'curl', 'curl'], thumb: 'side' }))).toBe(HandPose.Fist));
  it('no hand', () => { expect(classifyHand(undefined)).toBe(HandPose.Hidden); expect(classifyHand([])).toBe(HandPose.Hidden); });
  it('works at another place and size in frame', () => {
    const small = hand({ fingers: ['up', 'curl', 'curl', 'curl'], thumb: 'tucked', at: [0.2, 0.5] }).map(p => ({ x: 0.2 + (p.x - 0.2) * 0.4, y: 0.5 + (p.y - 0.5) * 0.4, z: (p.z ?? 0) * 0.4 }));
    expect(classifyHand(small)).toBe(HandPose.Point);
  });
  it('mirrors the palm position', () => {
    const h = hand({ fingers: ['up', 'up', 'up', 'up'], thumb: 'side', at: [0.2, 0.8] });
    expect(handPosition(h, false).x).toBeCloseTo(0.2, 2);
    expect(handPosition(h, true).x).toBeCloseTo(0.8, 2);
  });
});

describe('hand side assignment', () => {
  const p = pose([0.65, 0.7], [0.35, 0.7]);
  p[15] = { x: 0.75, y: 0.9, visibility: 1 }; p[16] = { x: 0.25, y: 0.9, visibility: 1 }; // subject's left wrist on the image right
  const nearL = hand({ fingers: ['up', 'up', 'up', 'up'], thumb: 'side', at: [0.75, 0.9] });
  const nearR = hand({ fingers: ['curl', 'curl', 'curl', 'curl'], thumb: 'tucked', at: [0.25, 0.9] });
  it('keeps labels that agree with the body', () => {
    const a = assignHands(nearL, nearR, p, A); expect(a.left).toBe(nearL); expect(a.right).toBe(nearR);
  });
  it('swaps labels that disagree', () => {
    const a = assignHands(nearR, nearL, p, A); expect(a.left).toBe(nearL); expect(a.right).toBe(nearR);
  });
  it('moves a lone mislabelled hand to the right side', () => {
    const a = assignHands(undefined, nearL, p, A); expect(a.left).toBe(nearL); expect(a.right).toBeUndefined();
  });
  it('trusts the labels with no pose', () => {
    const a = assignHands(nearR, undefined, undefined, A); expect(a.left).toBe(nearR);
  });
});

describe('hand pose filter', () => {
  it('shows a new hand at once but needs 3 frames to switch pose', () => {
    const f = new HandPoseFilter(3, 300);
    expect(f.push(HandPose.Open, 0)).toBe(HandPose.Open);
    expect(f.push(HandPose.Fist, 33)).toBe(HandPose.Open);
    expect(f.push(HandPose.Fist, 66)).toBe(HandPose.Open);
    expect(f.push(HandPose.Fist, 100)).toBe(HandPose.Fist);
  });
  it('ignores a one-frame misread', () => {
    const f = new HandPoseFilter(3, 300);
    f.push(HandPose.Open, 0); f.push(HandPose.Point, 33);
    expect(f.push(HandPose.Open, 66)).toBe(HandPose.Open);
    expect(f.push(HandPose.Point, 100)).toBe(HandPose.Open); // count restarted
  });
  it('hides the hand only after it has been gone for the hold time', () => {
    const f = new HandPoseFilter(3, 300);
    f.push(HandPose.Point, 0);
    expect(f.push(HandPose.Hidden, 200)).toBe(HandPose.Point);
    expect(f.tick(250)).toBe(HandPose.Point);
    expect(f.push(HandPose.Hidden, 350)).toBe(HandPose.Hidden);
  });
});
