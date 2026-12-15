/** Holistic Landmarker output → rig fields (PRD R1/R2). Pure functions so they can be tested without a camera.
 *  Landmarks are MediaPipe normalized image coordinates: x right, y down, z depth (smaller = closer), x and z share a scale. */
import { anglesFromMatrix } from './faceMap';
import { HandPose } from './state';

export interface Pt { x: number; y: number; z?: number; visibility?: number }
export interface BodyCalibration { tilt: number; cx: number; width: number }
export interface BodySettings { body: number; mirror: boolean }

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

// ---------- Head angles from face landmarks ----------
// Holistic gives face landmarks but no transformation matrix, so the head pose is rebuilt from a few stable points.
export const FACE_PTS = { eyeR: 33, eyeL: 263, forehead: 10, chin: 152, nose: 1 } as const;

/** Image point → right-handed camera frame: X right, Y up, Z toward the camera. `aspect` = video width / height. */
const toCam = (p: Pt, aspect: number) => [p.x * aspect, -p.y, -(p.z ?? 0) * aspect];
const sub = (a: number[], b: number[]) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: number[]) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** Yaw/pitch/roll in the same convention as anglesFromMatrix (Face Landmarker), so calibration and mapFace work unchanged.
 *  Face x axis = toward the subject's left eye, y = chin → forehead, z = out of the face. */
export function anglesFromLandmarks(lm: ArrayLike<Pt>, aspect: number) {
  const P = (i: number) => toCam(lm[i], aspect);
  const x = norm(sub(P(FACE_PTS.eyeL), P(FACE_PTS.eyeR)));
  const up = sub(P(FACE_PTS.forehead), P(FACE_PTS.chin));
  const y = norm(sub(up, x.map(v => v * dot(up, x)))); // Gram-Schmidt: make "up" exactly perpendicular to the eye line
  const z = cross(x, y);
  // column-major 4x4, rotation in the upper 3x3, the layout MediaPipe uses for facialTransformationMatrixes
  return anglesFromMatrix([x[0], x[1], x[2], 0, y[0], y[1], y[2], 0, z[0], z[1], z[2], 0, 0, 0, 0, 1]);
}

// ---------- Shoulders and lean ----------
export const POSE = { shoulderL: 11, shoulderR: 12, wristL: 15, wristR: 16 } as const; // subject's left / right

/** Raw shoulder line in image space. Null when either shoulder isn't visible enough to trust. */
export function shoulderLine(pose: ArrayLike<Pt> | undefined, aspect: number, minVis = 0.5) {
  if (!pose || pose.length < 13) return null;
  const l = pose[POSE.shoulderL], r = pose[POSE.shoulderR];
  if ((l.visibility ?? 1) < minVis || (r.visibility ?? 1) < minVis) return null;
  const dx = (l.x - r.x) * aspect, dy = l.y - r.y;
  return { tilt: Math.atan2(dy, dx), cx: (l.x + r.x) / 2 * aspect, width: Math.hypot(dx, dy) };
}

/** shoulderTilt: + = the viewer-right shoulder is lower. lean: -1..1, + = toward the viewer's right; half a shoulder width = full lean. */
export function mapShoulders(pose: ArrayLike<Pt> | undefined, aspect: number, cal: BodyCalibration, s: BodySettings) {
  const line = shoulderLine(pose, aspect);
  if (!line) return null;
  const mir = s.mirror ? -1 : 1;
  const width = cal.width > 0.01 ? cal.width : line.width;
  return {
    shoulderTilt: clamp((line.tilt - cal.tilt) * mir * s.body, -0.6, 0.6),
    lean: clamp((line.cx - cal.cx) / (0.5 * width) * mir * s.body, -1, 1),
  };
}

// ---------- Hands ----------
const d3 = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y, (a.z ?? 0) - (b.z ?? 0));
/** 0..1: tip distance from the knuckle over the length of the bones. ~1 = straight finger, low = curled. */
function straightness(lm: ArrayLike<Pt>, mcp: number) {
  const bones = d3(lm[mcp], lm[mcp + 1]) + d3(lm[mcp + 1], lm[mcp + 2]) + d3(lm[mcp + 2], lm[mcp + 3]);
  return bones > 0 ? d3(lm[mcp], lm[mcp + 3]) / bones : 0;
}

export interface HandFeatures { index: boolean; middle: boolean; ring: boolean; pinky: boolean; thumbOut: boolean; thumbUp: boolean }

export function handFeatures(lm: ArrayLike<Pt>): HandFeatures {
  const ext = (mcp: number) => straightness(lm, mcp) > 0.8;
  const palm = d3(lm[0], lm[9]) || 1e-6; // wrist → middle knuckle, the hand's own scale
  const thumbOut = straightness(lm, 1) > 0.85 && d3(lm[4], lm[5]) / palm > 0.55;
  // thumb tip clearly above every knuckle in the image (y grows downward)
  const topKnuckle = Math.min(lm[5].y, lm[9].y, lm[13].y, lm[17].y);
  const thumbUp = thumbOut && lm[4].y < topKnuckle - 0.25 * palm && lm[4].y < lm[3].y;
  return { index: ext(5), middle: ext(9), ring: ext(13), pinky: ext(17), thumbOut, thumbUp };
}

/** One frame's guess at the drawn hand pose. The puppet only has four, so in-between shapes snap to the nearest. */
export function classifyHand(lm: ArrayLike<Pt> | undefined): HandPose {
  if (!lm || lm.length < 21) return HandPose.Hidden;
  const f = handFeatures(lm);
  const n = +f.index + +f.middle + +f.ring + +f.pinky;
  if (n >= 3) return HandPose.Open;
  if (f.index && !f.ring && !f.pinky) return HandPose.Point; // index (or index + middle) up
  if (n === 0 && f.thumbUp) return HandPose.ThumbsUp;
  if (n <= 1) return HandPose.Fist;
  return HandPose.Open;
}

/** Palm centre in frame (0..1), mirrored to match the puppet. */
export function handPosition(lm: ArrayLike<Pt>, mirror: boolean) {
  const ids = [0, 5, 9, 13, 17];
  let x = 0, y = 0;
  for (const i of ids) { x += lm[i].x; y += lm[i].y; }
  x /= ids.length; y /= ids.length;
  return { x: clamp(mirror ? 1 - x : x, 0, 1), y: clamp(y, 0, 1) };
}

/** Holistic labels hands "left"/"right"; check each against the pose wrists and swap if the labels disagree with the body.
 *  Returns hands by the subject's own side. */
export function assignHands(left: Pt[] | undefined, right: Pt[] | undefined, pose: ArrayLike<Pt> | undefined, aspect: number) {
  if (!pose || pose.length < 17) return { left, right };
  const wl = pose[POSE.wristL], wr = pose[POSE.wristR];
  const dist = (h: Pt[], w: Pt) => Math.hypot((h[0].x - w.x) * aspect, h[0].y - w.y);
  const cost = (l?: Pt[], r?: Pt[]) => (l ? dist(l, wl) : 0) + (r ? dist(r, wr) : 0);
  return cost(right, left) + 1e-3 < cost(left, right) ? { left: right, right: left } : { left, right };
}

/** Holds a hand pose until the new one has been seen `need` frames in a row, and hides the hand after `holdMs` without it.
 *  Stops one-frame misreads from flickering the drawn hand. */
export class HandPoseFilter {
  private shown = HandPose.Hidden; private candidate = HandPose.Hidden; private count = 0; private lastSeen = -1e9;
  constructor(private need = 3, private holdMs = 300) {}
  get pose() { return this.shown; }
  push(p: HandPose, nowMs: number): HandPose {
    if (p === HandPose.Hidden) {
      if (nowMs - this.lastSeen > this.holdMs) { this.shown = HandPose.Hidden; this.count = 0; }
      return this.shown;
    }
    this.lastSeen = nowMs;
    if (p === this.shown) { this.count = 0; return this.shown; }
    if (p === this.candidate) this.count++; else { this.candidate = p; this.count = 1; }
    // a hand appearing shows at once; switching between poses needs agreement
    if (this.shown === HandPose.Hidden || this.count >= this.need) { this.shown = p; this.count = 0; }
    return this.shown;
  }
  /** Called on frames with no tracker result at all. */
  tick(nowMs: number) { if (nowMs - this.lastSeen > this.holdMs) this.shown = HandPose.Hidden; return this.shown; }
}

export const HAND_NAMES = ['hidden', 'open', 'point', 'fist', 'thumbs up'] as const;
