import { FaceTracker, openCamera, cameraError } from '../track/faceTracker';
import { mapFace } from '../rig/faceMap';
import { RigSmoother } from '../rig/smooth';
import { Idle } from '../rig/idle';
import { neutralRig, type RigState } from '../rig/state';
import { capMsg, cmdMsg, rigMsg, type Command } from '../bridge/protocol';
import { LocalTransport, ObsTransport, type LinkStatus, type Transport } from '../bridge/transport';
import { Puppet2D, loadImage } from '../render/puppet2d';
import { pickArt } from '../render/art';
import type { Settings } from './settings';

const SMOOTHED = ['yaw', 'pitch', 'roll', 'jaw', 'smile', 'gazeX', 'gazeY', 'brow'] as const;
const SEND_HZ = 30;

export interface EngineStatus { link: LinkStatus; linkDetail: string; camera: string; trackFps: number; sendRate: number; face: boolean; demo: boolean }
export interface RemoteStat { rate: number; dropped: number; p50: number; p95: number; fps?: number; at: number }

/** Everything that runs per frame in the studio, outside React: camera → tracker → rig state → bridge + local preview. */
export class Engine {
  settings: Settings;
  status: EngineStatus = { link: 'idle', linkDetail: '', camera: 'off', trackFps: 0, sendRate: 0, face: false, demo: false };
  remote: { output?: RemoteStat; captions?: RemoteStat } = {};
  onChange?: () => void;
  private link?: Transport; private unsub: (() => void)[] = [];
  private tracker = new FaceTracker(); private video = document.createElement('video');
  private smoother = new RigSmoother(SMOOTHED); private idle = new Idle();
  private rig: RigState = neutralRig(); private raw: { yaw: number; pitch: number; roll: number; jaw: number } | null = null;
  private lastFaceAt = -1e9; private seq = { rig: 0, cap: 0, cmd: 0 }; /* per kind, so receivers count real gaps */ private lastSend = 0; private sends: number[] = []; private tracks: number[] = [];
  private calibrateUntil = 0; private calSamples: { yaw: number; pitch: number; roll: number; jaw: number }[] = [];
  private lastRaw: Record<string, number> = {};
  private puppet?: Puppet2D; private raf = 0; private prev = performance.now();
  onCalibrated?: (c: Settings['calibration']) => void;

  constructor(settings: Settings) {
    this.settings = settings;
    this.video.muted = true; this.video.playsInline = true;
    this.raf = requestAnimationFrame(this.frame);
    (window as unknown as { __engine: Engine }).__engine = this; // test hook (e2e)
  }
  /** Test hook: latest raw blendshapes/angles and the rig state being sent. */
  debugSnapshot() { return { rig: { ...this.rig }, raw: this.lastRaw }; }
  get videoEl() { return this.video; }

  connect() {
    this.unsub.forEach(f => f()); this.unsub = []; this.link?.close();
    const s = this.settings;
    this.link = s.transport === 'local' ? new LocalTransport() : new ObsTransport(s.obsUrl, s.obsPassword);
    this.unsub.push(this.link.onStatus((st, d) => { this.status = { ...this.status, link: st, linkDetail: d ?? '' }; this.onChange?.(); }));
    this.unsub.push(this.link.onMessage(m => {
      if (m.k === 'stat') { this.remote = { ...this.remote, [m.from]: { rate: m.rate, dropped: m.dropped, p50: m.p50, p95: m.p95, fps: m.fps, at: Date.now() } }; this.onChange?.(); }
    }));
  }

  async attachPreview(canvas: HTMLCanvasElement) {
    const art = pickArt(new URLSearchParams(location.search));
    this.puppet = new Puppet2D(canvas, await loadImage(art.url), art.rig);
    const r = canvas.getBoundingClientRect(); this.puppet.resize(r.width, r.height);
  }
  resizePreview(w: number, h: number) { this.puppet?.resize(w, h); }

  async startCamera() {
    try {
      this.setCam('loading tracker…');
      if (!this.tracker.ready) await this.tracker.init();
      this.setCam('starting camera…');
      const old = this.video.srcObject as MediaStream | null; old?.getTracks().forEach(t => t.stop());
      this.video.srcObject = await openCamera(this.settings.cameraId || undefined);
      await this.video.play();
      this.setCam(`tracking (${this.tracker.delegate})`);
    } catch (e) { this.setCam(cameraError(e)); }
  }
  calibrate() { this.calSamples = []; this.calibrateUntil = performance.now() + 900; this.setCam('calibrating… hold a neutral face'); }
  setDemo(on: boolean) { this.status = { ...this.status, demo: on }; this.onChange?.(); }

  sendCaption(text: string, final: boolean) {
    this.link?.send(capMsg(text, final, this.seq.cap++));
    if (final) void this.link?.streamCaption?.(text);
  }
  command(c: Command) { this.link?.send(cmdMsg(c, this.seq.cmd++)); }

  private setCam(c: string) { this.status = { ...this.status, camera: c }; this.onChange?.(); }

  private frame = (now: number) => {
    const t = now / 1000, dt = Math.min(0.1, (now - this.prev) / 1000); this.prev = now;
    const s = this.settings;
    let r: ReturnType<FaceTracker['detect']>;
    try { r = this.tracker.detect(this.video, now); } catch { r = undefined; }
    if (r) {
      this.lastFaceAt = now; this.tracks.push(now);
      this.raw = { ...r.angles, jaw: r.bs.jawOpen ?? 0 };
      this.lastRaw = { ...r.angles, jawOpen: r.bs.jawOpen ?? 0, blinkL: r.bs.eyeBlinkLeft ?? 0, blinkR: r.bs.eyeBlinkRight ?? 0, smile: ((r.bs.mouthSmileLeft ?? 0) + (r.bs.mouthSmileRight ?? 0)) / 2 };
      if (now < this.calibrateUntil) this.calSamples.push(this.raw);
      const m = mapFace(r.bs, r.angles, s.calibration, { head: s.head, mouth: s.mouth, blink: s.blink, mirror: s.mirror });
      Object.assign(this.rig, m, { face: 1 });
      this.smoother.apply(this.rig as Record<(typeof SMOOTHED)[number], number>, t, s.smoothing);
    }
    if (this.calibrateUntil && now >= this.calibrateUntil) {
      this.calibrateUntil = 0;
      const n = this.calSamples.length;
      if (n) {
        const avg = (k: 'yaw' | 'pitch' | 'roll' | 'jaw') => this.calSamples.reduce((a, x) => a + x[k], 0) / n;
        this.onCalibrated?.({ yaw: avg('yaw'), pitch: avg('pitch'), roll: avg('roll'), jaw: avg('jaw') });
        this.setCam('tracking (calibrated)');
      } else this.setCam('calibration failed: no face seen');
    }
    const faceNow = now - this.lastFaceAt < 500;
    if (this.status.demo) this.rig = demoRig(t);
    else if (!faceNow) { this.rig = this.idle.step(this.rig, t, dt); this.rig.face = 0; }

    if (now - this.lastSend >= 1000 / SEND_HZ - 2) {
      this.lastSend = now; this.sends.push(now);
      this.link?.send(rigMsg(this.rig, this.seq.rig++));
    }
    while (this.sends.length && now - this.sends[0] > 1000) this.sends.shift();
    while (this.tracks.length && now - this.tracks[0] > 1000) this.tracks.shift();
    if (this.status.face !== faceNow || Math.abs(this.status.sendRate - this.sends.length) > 2 || Math.abs(this.status.trackFps - this.tracks.length) > 2) {
      this.status = { ...this.status, face: faceNow, sendRate: this.sends.length, trackFps: this.tracks.length }; this.onChange?.();
    }
    if (s.preview) this.puppet?.draw(this.rig, t); // OBS draws Jafar anyway; preview off frees CPU/GPU while streaming
    this.raf = requestAnimationFrame(this.frame);
  };

  dispose() { cancelAnimationFrame(this.raf); this.link?.close(); this.unsub.forEach(f => f()); (this.video.srcObject as MediaStream | null)?.getTracks().forEach(x => x.stop()); }
}

/** Synthetic motion for testing the OBS link without a camera: head sway, talking mouth, blinks. */
export function demoRig(t: number): RigState {
  const r = neutralRig();
  r.yaw = Math.sin(t * 0.9) * 0.35; r.pitch = Math.sin(t * 0.6) * 0.12; r.roll = Math.sin(t * 0.7) * 0.08;
  r.jaw = Math.max(0, Math.sin(t * 9) * Math.sin(t * 1.3)) * 0.9;
  const b = (t % 3.2) < 0.18 ? Math.sin((t % 3.2) / 0.18 * Math.PI) : 0; r.blinkL = r.blinkR = b;
  r.gazeX = Math.sin(t * 0.5) * 0.5; r.smile = 0.3 + Math.sin(t * 0.3) * 0.3; r.face = 1;
  return r;
}
