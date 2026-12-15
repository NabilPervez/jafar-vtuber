/** Face Landmarker output → rig fields. Ported from v1 (legacy/v1/src/app.html) as pure functions so they can be tested. */
export interface FaceCalibration { yaw: number; pitch: number; roll: number; jaw: number }
export interface FaceSettings { head: number; mouth: number; blink: number; mirror: boolean }
export type Blendshapes = Record<string, number>;

export const smoothstep = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Yaw/pitch/roll from MediaPipe's column-major 4x4 facial transformation matrix. */
export function anglesFromMatrix(m: ArrayLike<number>) {
  const r00 = m[0], r10 = m[1], r20 = m[2], r21 = m[6], r22 = m[10];
  return {
    pitch: -Math.atan2(-r21, r22),
    yaw: Math.asin(Math.max(-1, Math.min(1, -r20))),
    roll: Math.atan2(r10, r00),
  };
}

export function mapFace(bs: Blendshapes, angles: { yaw: number; pitch: number; roll: number }, cal: FaceCalibration, s: FaceSettings) {
  const g = (k: string) => bs[k] ?? 0;
  const mir = s.mirror ? -1 : 1;
  const b = (v: number) => smoothstep(s.blink - 0.15, s.blink + 0.1, v);
  const L = b(g('eyeBlinkLeft')), R = b(g('eyeBlinkRight'));
  const lookR = (g('eyeLookOutRight') + g('eyeLookInLeft')) / 2;
  const lookL = (g('eyeLookOutLeft') + g('eyeLookInRight')) / 2;
  const browUp = (g('browInnerUp') + g('browOuterUpLeft') + g('browOuterUpRight')) / 3;
  const browDown = (g('browDownLeft') + g('browDownRight')) / 2;
  return {
    yaw: (angles.yaw - cal.yaw) * mir * s.head,
    pitch: -(angles.pitch - cal.pitch) * s.head,
    roll: (angles.roll - cal.roll) * mir * s.head,
    jaw: Math.min(1, Math.max(0, (g('jawOpen') - cal.jaw) * s.mouth)),
    smile: (g('mouthSmileLeft') + g('mouthSmileRight')) / 2,
    // mirrored view: the user's left eye appears on the viewer's right
    blinkL: s.mirror ? L : R,
    blinkR: s.mirror ? R : L,
    gazeX: Math.max(-1, Math.min(1, (lookL - lookR) * 2 * mir)),
    gazeY: Math.max(-1, Math.min(1, (g('eyeLookDownLeft') + g('eyeLookDownRight')) - (g('eyeLookUpLeft') + g('eyeLookUpRight')))),
    brow: Math.max(-1, Math.min(1, (browUp - browDown) * 2)),
  };
}
