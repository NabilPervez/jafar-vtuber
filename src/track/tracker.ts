import { FaceLandmarker, FilesetResolver, HolisticLandmarker } from '@mediapipe/tasks-vision';
import { anglesFromMatrix, type Blendshapes } from '../rig/faceMap';
import { anglesFromLandmarks, type Pt } from '../rig/bodyMap';

/** Self-hosted first (PRD R1): `npm run dev`/`build` copy the wasm out of node_modules and download the models into public/.
 *  If a file isn't there (offline first run), fall back to the official CDN / Google storage. */
const VERSION = '1.4.0';
export const REMOTE = {
  wasm: `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VERSION}/wasm`,
  face: 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
  holistic: 'https://storage.googleapis.com/mediapipe-models/holistic_landmarker/holistic_landmarker/float16/latest/holistic_landmarker.task',
};
const base = () => location.pathname.replace(/[^/]*$/, '');
export const LOCAL = {
  wasm: () => `${base()}mediapipe/wasm`,
  face: () => `${base()}models/face_landmarker.task`,
  holistic: () => `${base()}models/holistic_landmarker.task`,
};

/** True when `url` is a real file, not the dev server's HTML fallback page. */
async function hosted(url: string) {
  try {
    const r = await fetch(url, { method: 'HEAD', cache: 'no-store' });
    return r.ok && !/text\/html/.test(r.headers.get('content-type') ?? '');
  } catch { return false; }
}
export type Source = 'local' | 'remote';
export async function resolveAssets(model: 'face' | 'holistic') {
  const [w, m] = await Promise.all([hosted(`${LOCAL.wasm()}/vision_wasm_internal.js`), hosted(LOCAL[model]())]);
  return {
    wasm: w ? LOCAL.wasm() : REMOTE.wasm, model: m ? LOCAL[model]() : REMOTE[model],
    source: (w && m ? 'local' : 'remote') as Source,
  };
}

export interface FaceFrame { bs: Blendshapes; angles: { yaw: number; pitch: number; roll: number } }
/** One camera frame's worth of tracking. Hands are as Holistic labels them; bodyMap.assignHands checks them against the wrists. */
export interface TrackFrame { face?: FaceFrame; pose?: Pt[]; leftHand?: Pt[]; rightHand?: Pt[]; aspect: number }
export type TrackerKind = 'holistic' | 'face';

export interface Tracker {
  readonly kind: TrackerKind; delegate: 'GPU' | 'CPU'; source: Source; ready: boolean;
  init(): Promise<void>;
  /** undefined = no new video frame; null = new frame, nothing found. */
  detect(video: HTMLVideoElement, nowMs: number): TrackFrame | null | undefined;
  close(): void;
}

function blendshapes(c: { categories: { categoryName: string; score: number }[] } | undefined): Blendshapes {
  const bs: Blendshapes = {};
  for (const x of c?.categories ?? []) bs[x.categoryName] = x.score;
  return bs;
}

/** GPU is much faster on a real graphics card. On software GL (SwiftShader, no GPU) the CPU path wins, and GPU init can fail outright. */
async function withDelegate<T>(make: (d: 'GPU' | 'CPU') => Promise<T>) {
  const first = softwareGL() ? 'CPU' : 'GPU';
  try { return { lm: await make(first), delegate: first as 'GPU' | 'CPU' }; } catch { return { lm: await make('CPU'), delegate: 'CPU' as const }; }
}

abstract class Base {
  delegate: 'GPU' | 'CPU' = 'GPU'; source: Source = 'remote'; protected lastVideoTime = -1;
  protected fresh(video: HTMLVideoElement) {
    if (video.readyState < 2 || video.currentTime === this.lastVideoTime) return false;
    this.lastVideoTime = video.currentTime; return true;
  }
}

/** Face Landmarker only (the S0/v1 tracker). Cheaper; no shoulders or hands. Used as a fallback and for the bench. */
export class FaceTracker extends Base implements Tracker {
  readonly kind = 'face' as const; private lm?: FaceLandmarker;
  get ready() { return !!this.lm; }
  async init() {
    const a = await resolveAssets('face'); this.source = a.source;
    const files = await FilesetResolver.forVisionTasks(a.wasm);
    const r = await withDelegate(delegate => FaceLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: a.model, delegate },
      runningMode: 'VIDEO', numFaces: 1, outputFaceBlendshapes: true, outputFacialTransformationMatrixes: true,
    }));
    this.lm = r.lm; this.delegate = r.delegate;
  }
  detect(video: HTMLVideoElement, nowMs: number): TrackFrame | null | undefined {
    if (!this.lm || !this.fresh(video)) return undefined;
    const r = this.lm.detectForVideo(video, nowMs);
    if (!r.faceBlendshapes?.length || !r.facialTransformationMatrixes?.length) return null;
    return { aspect: aspectOf(video), face: { bs: blendshapes(r.faceBlendshapes[0]), angles: anglesFromMatrix(r.facialTransformationMatrixes[0].data) } };
  }
  close() { this.lm?.close(); this.lm = undefined; }
}

/** Holistic Landmarker (PRD R1): face blendshapes + body pose + both hands from one model. */
export class HolisticTracker extends Base implements Tracker {
  readonly kind = 'holistic' as const; private lm?: HolisticLandmarker;
  get ready() { return !!this.lm; }
  async init() {
    const a = await resolveAssets('holistic'); this.source = a.source;
    const files = await FilesetResolver.forVisionTasks(a.wasm);
    const r = await withDelegate(delegate => HolisticLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: a.model, delegate }, runningMode: 'VIDEO', outputFaceBlendshapes: true,
    }));
    this.lm = r.lm; this.delegate = r.delegate;
  }
  detect(video: HTMLVideoElement, nowMs: number): TrackFrame | null | undefined {
    if (!this.lm || !this.fresh(video)) return undefined;
    const r = this.lm.detectForVideo(video, nowMs);
    const aspect = aspectOf(video);
    const faceLm = r.faceLandmarks?.[0];
    const out: TrackFrame = {
      aspect, pose: r.poseLandmarks?.[0], leftHand: r.leftHandLandmarks?.[0], rightHand: r.rightHandLandmarks?.[0],
      face: faceLm?.length && r.faceBlendshapes?.length ? { bs: blendshapes(r.faceBlendshapes[0]), angles: anglesFromLandmarks(faceLm, aspect) } : undefined,
    };
    return out.face || out.pose || out.leftHand || out.rightHand ? out : null;
  }
  close() { this.lm?.close(); this.lm = undefined; }
}

export function createTracker(kind: TrackerKind): Tracker { return kind === 'face' ? new FaceTracker() : new HolisticTracker(); }

const aspectOf = (v: HTMLVideoElement) => (v.videoWidth && v.videoHeight ? v.videoWidth / v.videoHeight : 4 / 3);

/** True when WebGL is software-rendered (no usable GPU). */
export function softwareGL(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl');
    const ext = gl?.getExtension('WEBGL_debug_renderer_info');
    const r = ext ? String(gl!.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
    return /swiftshader|llvmpipe|software/i.test(r);
  } catch { return false; }
}

export async function openCamera(deviceId?: string) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser has no camera access here. Open the studio in Chrome, not OBS.');
  return navigator.mediaDevices.getUserMedia({ video: { deviceId: deviceId ? { exact: deviceId } : undefined, width: 640, height: 480 }, audio: false });
}

export function cameraError(e: unknown) {
  const n = (e as Error)?.name;
  return n === 'NotAllowedError' ? 'Camera permission denied. Allow it in Chrome and retry.'
    : n === 'NotReadableError' ? 'Camera busy. Close other apps (or an OBS webcam source) using it.'
    : /fetch|network|404/i.test((e as Error)?.message ?? '') ? "Couldn't download the tracking model. Check your connection, or run `npm run models` once while online."
    : (e as Error)?.message || String(e);
}
