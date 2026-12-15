import { FaceLandmarker, FilesetResolver, HolisticLandmarker } from '@mediapipe/tasks-vision';
import { anglesFromMatrix, type Blendshapes } from '../rig/faceMap';

// Wasm from the CDN at the same version as the npm package; models from Google storage. S1 self-hosts these for offline use.
const VERSION = '1.4.0';
export const WASM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VERSION}/wasm`;
export const FACE_MODEL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
export const HOLISTIC_MODEL = 'https://storage.googleapis.com/mediapipe-models/holistic_landmarker/holistic_landmarker/float16/latest/holistic_landmarker.task';

export interface FaceFrame { bs: Blendshapes; angles: { yaw: number; pitch: number; roll: number } }

/** S0: Face Landmarker, same as v1, so the full pipeline runs end to end. S1 swaps in Holistic Landmarker (face + pose + hands). */
export class FaceTracker {
  private lm?: FaceLandmarker; private lastVideoTime = -1;
  delegate: 'GPU' | 'CPU' = 'GPU';
  async init() {
    const files = await FilesetResolver.forVisionTasks(WASM_URL);
    const make = (delegate: 'GPU' | 'CPU') => FaceLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: FACE_MODEL, delegate },
      runningMode: 'VIDEO', numFaces: 1, outputFaceBlendshapes: true, outputFacialTransformationMatrixes: true,
    });
    // GPU is much faster on a real graphics card. On software GL (SwiftShader, no GPU) the CPU path wins, and GPU init can fail outright.
    const first = softwareGL() ? 'CPU' : 'GPU';
    try { this.lm = await make(first); this.delegate = first; } catch { this.lm = await make('CPU'); this.delegate = 'CPU'; }
  }
  get ready() { return !!this.lm; }
  /** Returns null when there's no new video frame or no face. */
  detect(video: HTMLVideoElement, nowMs: number): FaceFrame | null | undefined {
    if (!this.lm || video.readyState < 2 || video.currentTime === this.lastVideoTime) return undefined; // undefined = nothing new
    this.lastVideoTime = video.currentTime;
    const r = this.lm.detectForVideo(video, nowMs);
    if (!r.faceBlendshapes?.length || !r.facialTransformationMatrixes?.length) return null;
    const bs: Blendshapes = {};
    for (const c of r.faceBlendshapes[0].categories) bs[c.categoryName] = c.score;
    return { bs, angles: anglesFromMatrix(r.facialTransformationMatrixes[0].data) };
  }
}

/** True when WebGL is software-rendered (no usable GPU). */
export function softwareGL(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl');
    const ext = gl?.getExtension('WEBGL_debug_renderer_info');
    const r = ext ? String(gl!.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
    return /swiftshader|llvmpipe|software/i.test(r);
  } catch { return false; }
}

export async function createHolistic() {
  const files = await FilesetResolver.forVisionTasks(WASM_URL);
  return HolisticLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: HOLISTIC_MODEL, delegate: 'GPU' },
    runningMode: 'VIDEO', outputFaceBlendshapes: true,
  });
}

export async function openCamera(deviceId?: string) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser has no camera access here. Open the studio in Chrome, not OBS.');
  return navigator.mediaDevices.getUserMedia({ video: { deviceId: deviceId ? { exact: deviceId } : undefined, width: 640, height: 480 }, audio: false });
}

export function cameraError(e: unknown) {
  const n = (e as Error)?.name;
  return n === 'NotAllowedError' ? 'Camera permission denied. Allow it in Chrome and retry.'
    : n === 'NotReadableError' ? 'Camera busy. Close other apps (or an OBS webcam source) using it.'
    : (e as Error)?.message || String(e);
}
