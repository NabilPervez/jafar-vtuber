/** Rig state: the one contract between tracking and any renderer (PRD R2).
 *  Sent over the bridge as a fixed-order array, so field order is part of the protocol. Bump RIG_VERSION when it changes. */
export const RIG_VERSION = 1;

export const RIG_FIELDS = [
  'yaw', 'pitch', 'roll',          // head, radians-ish, 0 = calibrated neutral
  'jaw',                           // mouth open 0..1
  'smile',                         // 0..1
  'blinkL', 'blinkR',              // 0 open .. 1 closed (viewer left / right)
  'gazeX', 'gazeY',                // -1..1
  'brow',                          // -1 frown .. 1 raised
  'vowel',                         // 0 none, 1 A, 2 I, 3 U, 4 E, 5 O
  'shoulderTilt',                  // radians, + = viewer-right shoulder lower
  'lean',                          // -1..1 sideways lean
  'handL', 'handR',                // HandPose id, 0 = hidden
  'handLx', 'handLy', 'handRx', 'handRy', // hand position in frame, 0..1
  'expr',                          // Expression id, 0 = none (hotkey override)
  'face',                          // 1 = face tracked this frame, 0 = lost (renderer idles)
] as const;

export type RigField = (typeof RIG_FIELDS)[number];
export type RigState = Record<RigField, number>;

export enum Vowel { None = 0, A = 1, I = 2, U = 3, E = 4, O = 5 }
export enum HandPose { Hidden = 0, Open = 1, Point = 2, Fist = 3, ThumbsUp = 4 }
export enum Expression { None = 0, Smile = 1, Angry = 2, Surprised = 3 }

const RANGES: Partial<Record<RigField, [number, number]>> = {
  yaw: [-1.2, 1.2], pitch: [-1.2, 1.2], roll: [-1.2, 1.2],
  jaw: [0, 1], smile: [0, 1], blinkL: [0, 1], blinkR: [0, 1],
  gazeX: [-1, 1], gazeY: [-1, 1], brow: [-1, 1], vowel: [0, 5],
  shoulderTilt: [-0.6, 0.6], lean: [-1, 1], handL: [0, 4], handR: [0, 4],
  handLx: [0, 1], handLy: [0, 1], handRx: [0, 1], handRy: [0, 1], expr: [0, 3], face: [0, 1],
};
const INTEGER: ReadonlySet<RigField> = new Set(['vowel', 'handL', 'handR', 'expr', 'face']);

export function neutralRig(): RigState {
  const s = {} as RigState;
  for (const f of RIG_FIELDS) s[f] = 0;
  s.handLx = 0.25; s.handLy = 0.8; s.handRx = 0.75; s.handRy = 0.8;
  return s;
}

export function clampRig(s: RigState): RigState {
  const out = { ...s };
  for (const f of RIG_FIELDS) {
    let v = Number.isFinite(out[f]) ? out[f] : 0;
    const r = RANGES[f];
    if (r) v = Math.min(r[1], Math.max(r[0], v));
    if (INTEGER.has(f)) v = Math.round(v);
    out[f] = v;
  }
  return out;
}

/** Compact wire form: values rounded to 3 decimals, in RIG_FIELDS order. */
export function encodeRig(s: RigState): number[] {
  const c = clampRig(s);
  return RIG_FIELDS.map(f => Math.round(c[f] * 1000) / 1000);
}

export function decodeRig(a: unknown): RigState | null {
  if (!Array.isArray(a) || a.length !== RIG_FIELDS.length || !a.every(n => typeof n === 'number')) return null;
  const s = {} as RigState;
  RIG_FIELDS.forEach((f, i) => { s[f] = a[i] as number; });
  return clampRig(s);
}
