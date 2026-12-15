import { DEFAULT_REPLACE } from '../captions/replace';
/** Studio settings (PRD R9): saved locally, exportable as JSON. localStorage can throw or come back empty, so every access is guarded. */
export interface Settings {
  obsUrl: string; obsPassword: string; transport: 'obs' | 'local';
  cameraId: string; head: number; mouth: number; blink: number; smoothing: number; mirror: boolean; preview: boolean;
  /** S1: Holistic (face + shoulders + hands) or Face only (cheaper, the S0 tracker). */
  tracker: 'holistic' | 'face'; body: number; hands: boolean;
  /** S2 mic: device, noise gate in dBFS, and whether it drives the mouth. */
  micId: string; micGate: number; micMouth: boolean;
  /** S3 captions: Twitch closed captions on finals, replace list (`heard => wanted` per line), blocked words (comma or line separated). */
  twitchCC: boolean; capReplace: string; capBlocked: string;
  /** Neutral pose. Face: head angles + resting jaw. Body: shoulder line angle, centre x and width (aspect-scaled image units). */
  calibration: { yaw: number; pitch: number; roll: number; jaw: number; tilt: number; cx: number; width: number };
}
export const DEFAULTS: Settings = {
  obsUrl: 'ws://127.0.0.1:4455', obsPassword: '', transport: 'obs',
  cameraId: '', head: 1, mouth: 1.6, blink: 0.45, smoothing: 0.5, mirror: true, preview: true,
  tracker: 'holistic', body: 1, hands: true, micId: '', micGate: -45, micMouth: true, twitchCC: true, capReplace: DEFAULT_REPLACE, capBlocked: '',
  calibration: { yaw: 0, pitch: 0, roll: 0, jaw: 0, tilt: 0, cx: 0, width: 0 },
};
const KEY = 'jafar-live-settings';

export function sanitize(raw: unknown): Settings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<Settings>;
  const num = (v: unknown, d: number, lo: number, hi: number) => typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;
  const c = (r.calibration ?? {}) as Partial<Settings['calibration']>;
  return {
    obsUrl: typeof r.obsUrl === 'string' && /^wss?:\/\//.test(r.obsUrl) ? r.obsUrl : DEFAULTS.obsUrl,
    obsPassword: typeof r.obsPassword === 'string' ? r.obsPassword : '',
    transport: r.transport === 'local' ? 'local' : 'obs',
    cameraId: typeof r.cameraId === 'string' ? r.cameraId : '',
    head: num(r.head, DEFAULTS.head, 0, 2), mouth: num(r.mouth, DEFAULTS.mouth, 0.5, 3),
    blink: num(r.blink, DEFAULTS.blink, 0.2, 0.8), smoothing: num(r.smoothing, DEFAULTS.smoothing, 0, 1),
    mirror: typeof r.mirror === 'boolean' ? r.mirror : DEFAULTS.mirror,
    preview: typeof r.preview === 'boolean' ? r.preview : DEFAULTS.preview,
    tracker: r.tracker === 'face' ? 'face' : 'holistic',
    body: num(r.body, DEFAULTS.body, 0, 2),
    hands: typeof r.hands === 'boolean' ? r.hands : DEFAULTS.hands,
    micId: typeof r.micId === 'string' ? r.micId.slice(0, 200) : '',
    micGate: num(r.micGate, DEFAULTS.micGate, -80, -5),
    micMouth: typeof r.micMouth === 'boolean' ? r.micMouth : DEFAULTS.micMouth,
    twitchCC: typeof r.twitchCC === 'boolean' ? r.twitchCC : DEFAULTS.twitchCC,
    capReplace: typeof r.capReplace === 'string' ? r.capReplace.slice(0, 8000) : DEFAULTS.capReplace,
    capBlocked: typeof r.capBlocked === 'string' ? r.capBlocked.slice(0, 8000) : '',
    calibration: {
      yaw: num(c.yaw, 0, -2, 2), pitch: num(c.pitch, 0, -2, 2), roll: num(c.roll, 0, -2, 2), jaw: num(c.jaw, 0, 0, 1),
      // a 0 width means "body not calibrated yet"; mapShoulders then uses the live width
      tilt: num(c.tilt, 0, -1, 1), cx: num(c.cx, 0, 0, 2), width: num(c.width, 0, 0, 2),
    },
  };
}
export function loadSettings(): Settings { try { return sanitize(JSON.parse(localStorage.getItem(KEY) || '{}')); } catch { return { ...DEFAULTS }; } }
export function saveSettings(s: Settings) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private mode etc. */ } }
/** Export leaves the OBS password out so the file is safe to share. */
export function exportSettings(s: Settings) { return JSON.stringify({ ...s, obsPassword: '' }, null, 2); }
