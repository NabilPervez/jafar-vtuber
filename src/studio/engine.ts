import { createTracker, openCamera, cameraError, type TrackFrame, type Tracker } from '../track/tracker';
import { mapFace } from '../rig/faceMap';
import { HAND_NAMES, HandPoseFilter, assignHands, classifyHand, handPosition, mapShoulders, shoulderLine, type Pt } from '../rig/bodyMap';
import { RigSmoother } from '../rig/smooth';
import { Idle } from '../rig/idle';
import { HandPose, Vowel, neutralRig, type RigState } from '../rig/state';
import { capMsg, cmdMsg, rigMsg, type Command } from '../bridge/protocol';
import { LocalTransport, ObsTransport, type LinkStatus, type Transport } from '../bridge/transport';
import { Puppet2D, loadImage } from '../render/puppet2d';
import { loadHands, pickArt } from '../render/art';
import { Mic, micError } from '../audio/mic';
import { Captioner } from '../captions/stt';
import { itemTrigger, sceneTrigger, type Trigger } from '../bridge/triggers';
import { Envelope, Stable, micOpen, mixMouth, vowelFromBands, vowelFromBlendshapes, type MouthRead } from '../rig/mouth';
import type { Settings } from './settings';

const SMOOTHED = ['yaw', 'pitch', 'roll', 'jaw', 'smile', 'gazeX', 'gazeY', 'brow', 'shoulderTilt', 'lean', 'handLx', 'handLy', 'handRx', 'handRy'] as const;
type Smoothed = (typeof SMOOTHED)[number];
const BODY = ['shoulderTilt', 'lean'] as const;
const HAND_KEYS = { L: ['handL', 'handLx', 'handLy'], R: ['handR', 'handRx', 'handRy'] } as const;
const SEND_HZ = 30;
const LOST_MS = 500;

export interface EngineStatus {
  link: LinkStatus; linkDetail: string; camera: string; trackFps: number; sendRate: number; face: boolean; demo: boolean;
  tracker: string; body: boolean; hands: [string, string]; mic: string; lastTrigger: string; warn: string;
}
export type { CaptionStats } from '../captions/stt';
export interface RemoteStat { rate: number; dropped: number; p50: number; p95: number; fps?: number; at: number }
type CalSample = { yaw: number; pitch: number; roll: number; jaw: number };
type BodySample = { tilt: number; cx: number; width: number };

/** Everything that runs per frame in the studio, outside React: camera → tracker → rig state → bridge + local preview. */
export class Engine {
  settings: Settings;
  status: EngineStatus = { link: 'idle', linkDetail: '', camera: 'off', trackFps: 0, sendRate: 0, face: false, demo: false, tracker: '', body: false, hands: ['hidden', 'hidden'], mic: 'off', lastTrigger: '', warn: '' };
  remote: { output?: RemoteStat; captions?: RemoteStat } = {};
  onChange?: () => void;
  private link?: Transport; private unsub: (() => void)[] = [];
  private tracker: Tracker; private video = document.createElement('video');
  private smoother = new RigSmoother(SMOOTHED); private idle = new Idle();
  private handFilter = { L: new HandPoseFilter(), R: new HandPoseFilter() };
  private rig: RigState = neutralRig();
  private lastFaceAt = -1e9; private lastBodyAt = -1e9;
  private seq = { rig: 0, cap: 0, cmd: 0 }; /* per kind, so receivers count real gaps */
  private lastSend = 0; private sends: number[] = []; private tracks: number[] = [];
  private calibrateUntil = 0; private calSamples: CalSample[] = []; private bodySamples: BodySample[] = [];
  private lastRaw: Record<string, number | string> = {};
  private lastFrame: TrackFrame | null = null;
  /** Mic for lip-sync now and captions in S3. `micDb` is the live level for the studio meter. */
  readonly mic = new Mic(); micDb = -100;
  /** Live captions (S3): fed from the mic's 16 kHz tap, lines go to the captions page and Twitch CC. */
  readonly captions = new Captioner(); private capConfigured?: Settings;
  private micEnv = new Envelope(); private micVowel = new Stable<Vowel>(Vowel.None, 3); private camVowel = new Stable<Vowel>(Vowel.None, 2);
  private camMouth: MouthRead = { jaw: 0, vowel: Vowel.None };
  private puppet?: Puppet2D; private overlay?: HTMLCanvasElement; private raf = 0; private timer?: ReturnType<typeof setTimeout>; private prev = performance.now();
  /** R6 hardening: what the user turned on, so it comes back by itself after a device drops or a worker dies. */
  private wantCamera = false; private wantMic = false; private wantCaptions = false;
  private trackErrors = 0; private gaps: number[] = []; private recovering = false;
  onCalibrated?: (c: Partial<Settings['calibration']>) => void;

  constructor(settings: Settings) {
    this.settings = settings;
    this.tracker = createTracker(settings.tracker);
    this.video.muted = true; this.video.playsInline = true;
    this.mic.onChunk = c => this.captions.push(c);
    this.captions.onLine = (text, final) => this.sendCaption(text, final);
    this.captions.onStats = () => this.onChange?.();
    this.captions.onCrash = () => { if (this.wantCaptions) setTimeout(() => { if (this.wantCaptions) void this.startCaptions(); }, 2000); };
    this.schedule();
    (window as unknown as { __engine: Engine }).__engine = this; // test hook (e2e)
  }
  /** Test hook: latest raw tracker values and the rig state being sent. */
  debugSnapshot() { return { rig: { ...this.rig }, raw: this.lastRaw, tracker: this.tracker.kind }; }
  get videoEl() { return this.video; }

  connect() {
    this.unsub.forEach(f => f()); this.unsub = []; this.link?.close();
    const s = this.settings;
    this.link = s.transport === 'local' ? new LocalTransport() : new ObsTransport(s.obsUrl, s.obsPassword, true);
    this.unsub.push(this.link.onStatus((st, d) => { this.status = { ...this.status, link: st, linkDetail: d ?? '' }; this.onChange?.(); }));
    if (this.link.onObs) this.unsub.push(this.link.onObs(e => {
      if (e.type === 'scene') { const r = sceneTrigger(e.name, this.brb); this.brb = r.brb; if (r.trigger) this.trigger(r.trigger, `OBS scene "${e.name}"`); }
      else { const t = itemTrigger(e.source, e.enabled); if (t) this.trigger(t, `OBS source "${e.source}"`); }
    }));
    this.unsub.push(this.link.onMessage(m => {
      if (m.k === 'stat') { this.remote = { ...this.remote, [m.from]: { rate: m.rate, dropped: m.dropped, p50: m.p50, p95: m.p95, fps: m.fps, at: Date.now() } }; this.onChange?.(); }
    }));
  }

  async attachPreview(canvas: HTMLCanvasElement) {
    const art = pickArt(new URLSearchParams(location.search));
    this.puppet = new Puppet2D(canvas, await loadImage(art.url), art.rig, await loadHands());
    const r = canvas.getBoundingClientRect(); this.puppet.resize(r.width, r.height);
  }
  resizePreview(w: number, h: number) { this.puppet?.resize(w, h); }
  /** Landmark overlay drawn over the camera thumbnail, so you can see what the tracker sees. */
  attachOverlay(canvas: HTMLCanvasElement) { this.overlay = canvas; }

  async startCamera() {
    try {
      const want = this.settings.tracker;
      if (this.tracker.kind !== want) { this.tracker.close(); this.tracker = createTracker(want); }
      if (!this.tracker.ready) {
        this.setCam(`loading ${this.tracker.kind === 'holistic' ? 'Holistic' : 'Face'} tracker…`);
        try { await this.tracker.init(); }
        catch (e) {
          if (this.tracker.kind !== 'holistic') throw e;
          // Holistic is the bigger model; if it won't load, keep streaming with the S0 face tracker.
          this.tracker.close(); this.tracker = createTracker('face');
          this.setCam(`Holistic failed (${(e as Error)?.message ?? e}); loading Face only…`);
          await this.tracker.init();
        }
      }
      this.setCam('starting camera…');
      const old = this.video.srcObject as MediaStream | null; old?.getTracks().forEach(t => t.stop());
      const stream = await openCamera(this.settings.cameraId || undefined);
      this.video.srcObject = stream; this.wantCamera = true;
      stream.getVideoTracks()[0]?.addEventListener('ended', () => this.recoverCamera());
      await this.video.play();
      this.status = { ...this.status, tracker: `${this.tracker.kind} · ${this.tracker.delegate} · models ${this.tracker.source}` };
      this.setCam('tracking');
    } catch (e) { this.setCam(cameraError(e)); }
  }
  /** Camera unplugged or grabbed by another app: keep retrying every 3 s until it's back. */
  private recoverCamera() {
    if (!this.wantCamera || this.recovering) return;
    this.recovering = true; this.setCam('camera lost, retrying…');
    const again = async () => {
      if (!this.wantCamera) { this.recovering = false; return; }
      await this.startCamera();
      const live = (this.video.srcObject as MediaStream | null)?.getVideoTracks().some(t => t.readyState === 'live');
      if (live) this.recovering = false; else setTimeout(() => void again(), 3000);
    };
    setTimeout(() => void again(), 1000);
  }
  calibrate() {
    this.calSamples = []; this.bodySamples = []; this.calibrateUntil = performance.now() + 1200;
    this.setCam(this.tracker.kind === 'holistic' ? 'calibrating… neutral face, sit straight, shoulders level' : 'calibrating… hold a neutral face');
  }
  async startMic() {
    try {
      this.setMic('starting…'); await this.mic.start(this.settings.micId || undefined); this.wantMic = true; this.setMic('on');
      this.mic.stream?.getAudioTracks()[0]?.addEventListener('ended', () => {
        if (!this.wantMic) return;
        this.setMic('mic lost, retrying…');
        const again = async () => { if (!this.wantMic) return; await this.startMic(); if (!this.mic.running) setTimeout(() => void again(), 3000); else if (this.wantCaptions) void this.startCaptions(); };
        setTimeout(() => void again(), 1000);
      });
    }
    catch (e) { this.setMic(micError(e)); }
  }
  stopMic() { this.wantMic = false; this.stopCaptions(); this.mic.stop(); this.micDb = -100; this.setMic('off'); }
  /** Captions need the mic; starting them starts it too. */
  async startCaptions() {
    if (!this.mic.running) await this.startMic();
    if (!this.mic.running) return;
    this.configureCaptions();
    this.wantCaptions = true;
    this.captions.stop(); // a fresh worker each start (also how a crashed one is replaced)
    await this.captions.start(location.origin + location.pathname.replace(/[^/]*$/, ''));
  }
  stopCaptions() { this.wantCaptions = false; this.captions.stop(); }
  private configureCaptions() {
    const s = this.settings; this.capConfigured = s;
    this.captions.configure({ gateDb: s.micGate, replace: s.capReplace, blocked: s.capBlocked });
  }
  private setMic(m: string) { this.status = { ...this.status, mic: m }; this.onChange?.(); }
  setDemo(on: boolean) { this.status = { ...this.status, demo: on }; this.onChange?.(); }

  sendCaption(text: string, final: boolean) {
    this.link?.send(capMsg(text, final, this.seq.cap++));
    if (final && this.settings.twitchCC && !this.captionsHidden) void this.link?.streamCaption?.(text); // hidden captions pause CC too
  }
  command(c: Command) {
    if (c === 'hideCaptions') this.captionsHidden = true;
    if (c === 'showCaptions') this.captionsHidden = false;
    this.link?.send(cmdMsg(c, this.seq.cmd++));
  }
  /** R10: one entry point for OBS scene/source hotkeys and studio keys. */
  trigger(t: Trigger, from = 'studio key') {
    if (t === 'calibrate') this.calibrate(); else this.command(t);
    this.status = { ...this.status, lastTrigger: `${t} · ${from} · ${new Date().toLocaleTimeString()}` }; this.onChange?.();
  }
  captionsHidden = false; private brb = false;

  private setCam(c: string) { this.status = { ...this.status, camera: c }; this.onChange?.(); }

  /** Apply one tracker frame to the rig. Fields the frame doesn't cover keep their last value. */
  private applyFrame(r: TrackFrame, now: number, t: number) {
    const s = this.settings; const rig = this.rig;
    if (r.face) {
      this.lastFaceAt = now;
      const { bs, angles } = r.face;
      const raw = { ...angles, jaw: bs.jawOpen ?? 0 };
      this.lastRaw = { ...angles, jawOpen: raw.jaw, blinkL: bs.eyeBlinkLeft ?? 0, blinkR: bs.eyeBlinkRight ?? 0, smile: ((bs.mouthSmileLeft ?? 0) + (bs.mouthSmileRight ?? 0)) / 2 };
      if (now < this.calibrateUntil) this.calSamples.push(raw);
      const f = mapFace(bs, angles, s.calibration, { head: s.head, mouth: s.mouth, blink: s.blink, mirror: s.mirror });
      Object.assign(rig, f, { face: 1 });
      this.camVowel.push(vowelFromBlendshapes(bs, f.jaw));
    }
    if (r.pose) {
      if (now < this.calibrateUntil) { const l = shoulderLine(r.pose, r.aspect); if (l) this.bodySamples.push(l); }
      const b = mapShoulders(r.pose, r.aspect, s.calibration, { body: s.body, mirror: s.mirror });
      if (b) { Object.assign(rig, b); this.lastBodyAt = now; this.lastRaw.tilt = b.shoulderTilt; this.lastRaw.lean = b.lean; }
    }
    // Hands: viewer-left is the subject's left in a mirrored (selfie) view.
    const { left, right } = s.hands ? assignHands(r.leftHand, r.rightHand, r.pose, r.aspect) : { left: undefined, right: undefined };
    const sides: ['L' | 'R', Pt[] | undefined][] = [['L', s.mirror ? left : right], ['R', s.mirror ? right : left]];
    for (const [side, h] of sides) {
      const [kPose, kx, ky] = HAND_KEYS[side];
      const was = rig[kPose];
      const shown = s.hands ? this.handFilter[side].push(classifyHand(h), now) : HandPose.Hidden;
      if (h && shown !== HandPose.Hidden) {
        const p = handPosition(h, s.mirror);
        if (was === HandPose.Hidden) this.smoother.reset([kx, ky]);
        rig[kx] = p.x; rig[ky] = p.y;
      }
      rig[kPose] = shown;
      this.lastRaw[`hand${side}`] = HAND_NAMES[classifyHand(h)];
    }
    this.smoother.apply(rig as Record<Smoothed, number>, t, s.smoothing);
    if (r.face) this.camMouth = { jaw: rig.jaw, vowel: this.camVowel.value };
  }

  /** Lip-sync (R4) and the face-lost fallback (R8): camera shape when the face is tracked, the mic fills in or takes over. */
  private mouth(faceNow: boolean, dt: number) {
    const s = this.settings;
    let mic: MouthRead | null = null;
    if (this.mic.running) {
      const r = this.mic.read();
      if (r) {
        this.micDb = r.db;
        if (s.micMouth) { const open = this.micEnv.step(micOpen(r.db, s.micGate), dt); mic = { jaw: open, vowel: this.micVowel.push(vowelFromBands(r.bands, open)) }; }
      }
    }
    const m = mixMouth(faceNow ? this.camMouth : null, mic);
    this.rig.jaw = m.jaw; this.rig.vowel = m.vowel;
  }

  private finishCalibration() {
    this.calibrateUntil = 0;
    const avg = <T extends Record<string, number>>(xs: T[], k: keyof T) => xs.reduce((a, x) => a + x[k], 0) / xs.length;
    const out: Partial<Settings['calibration']> = {};
    if (this.calSamples.length) Object.assign(out, { yaw: avg(this.calSamples, 'yaw'), pitch: avg(this.calSamples, 'pitch'), roll: avg(this.calSamples, 'roll'), jaw: avg(this.calSamples, 'jaw') });
    if (this.bodySamples.length) Object.assign(out, { tilt: avg(this.bodySamples, 'tilt'), cx: avg(this.bodySamples, 'cx'), width: avg(this.bodySamples, 'width') });
    if (!Object.keys(out).length) { this.setCam('calibration failed: no face or shoulders seen'); return; }
    this.onCalibrated?.(out);
    const what = [this.calSamples.length && 'face', this.bodySamples.length && 'shoulders'].filter(Boolean).join(' + ');
    this.setCam(`tracking (calibrated: ${what})`);
  }

  private frame = (now: number) => {
    const t = now / 1000, dt = Math.min(0.1, (now - this.prev) / 1000); this.prev = now;
    if (this.capConfigured !== this.settings && this.captions.on) this.configureCaptions(); // settings are replaced, never mutated
    let r: TrackFrame | null | undefined;
    try { r = this.tracker.detect(this.video, now); this.trackErrors = 0; }
    catch {
      r = undefined;
      // a GPU context loss or wasm fault makes every call throw: rebuild the tracker after ~1 s of failures
      if (++this.trackErrors === 30 && this.wantCamera) { this.tracker.close(); this.trackErrors = 0; void this.startCamera(); }
    }
    if (r !== undefined) { this.tracks.push(now); this.lastFrame = r; this.drawOverlay(); }
    if (r) this.applyFrame(r, now, t);
    else { this.handFilter.L.tick(now); this.handFilter.R.tick(now); }
    // hand poses come from the filters (which hide a hand after it's been gone a moment), or none when hands are off
    this.rig.handL = this.settings.hands ? this.handFilter.L.pose : HandPose.Hidden;
    this.rig.handR = this.settings.hands ? this.handFilter.R.pose : HandPose.Hidden;
    if (this.calibrateUntil && now >= this.calibrateUntil) this.finishCalibration();

    const faceNow = now - this.lastFaceAt < LOST_MS, bodyNow = now - this.lastBodyAt < LOST_MS;
    if (this.status.demo) this.rig = demoRig(t);
    else {
      if (!faceNow) {
        // Idle drives the face; keep live body and hands if only the face dropped (turned away, hand over face).
        const keep = { shoulderTilt: this.rig.shoulderTilt, lean: this.rig.lean };
        this.rig = this.idle.step(this.rig, t, dt); this.rig.face = 0;
        if (bodyNow) Object.assign(this.rig, keep);
      } else if (!bodyNow) {
        const decay = Math.pow(0.9, dt * 60);
        for (const k of BODY) this.rig[k] *= decay;
      }
      this.mouth(faceNow, dt);
    }

    if (now - this.lastSend >= 1000 / SEND_HZ - 2) {
      this.lastSend = now; this.sends.push(now);
      this.link?.send(rigMsg(this.rig, this.seq.rig++));
    }
    while (this.sends.length && now - this.sends[0] > 1000) this.sends.shift();
    while (this.tracks.length && now - this.tracks[0] > 1000) this.tracks.shift();
    const hands: [string, string] = [HAND_NAMES[this.rig.handL] ?? 'hidden', HAND_NAMES[this.rig.handR] ?? 'hidden'];
    const st = this.status;
    if (st.face !== faceNow || st.body !== bodyNow || st.hands[0] !== hands[0] || st.hands[1] !== hands[1]
      || Math.abs(st.sendRate - this.sends.length) > 2 || Math.abs(st.trackFps - this.tracks.length) > 2) {
      this.status = { ...st, face: faceNow, body: bodyNow, hands, sendRate: this.sends.length, trackFps: this.tracks.length }; this.onChange?.();
    }
    if (this.settings.preview && !document.hidden) this.puppet?.draw(this.rig, t); // OBS draws Jafar anyway; preview off frees CPU/GPU while streaming
    this.watchThrottle(dt);
    this.schedule();
  };

  /** rAF stops in a hidden tab, so fall back to a timer there. Chrome can still slow timers in a hidden or covered window;
   *  tools/jafar-studio.cmd opens the studio with those slowdowns turned off. */
  private schedule() {
    if (document.hidden) this.timer = setTimeout(() => this.frame(performance.now()), 33);
    else this.raf = requestAnimationFrame(this.frame);
  }
  /** Warn when frames come late for 3 s running (Chrome throttling the tab, or the PC is overloaded). */
  private watchThrottle(dt: number) {
    this.gaps.push(dt); if (this.gaps.length > 90) this.gaps.shift();
    const slow = this.gaps.length >= 30 && [...this.gaps].sort((a, b) => a - b)[Math.floor(this.gaps.length / 2)] > 0.08;
    const warn = slow ? (document.hidden ? 'Studio tab is hidden and Chrome is slowing it. Use tools/jafar-studio.cmd or keep the window visible.'
      : 'Studio is running slowly (under 12 fps). Close other tabs, or turn Preview off.') : '';
    if (warn !== this.status.warn) { this.status = { ...this.status, warn }; this.onChange?.(); }
  }

  private drawOverlay() {
    const c = this.overlay; if (!c || !this.settings.preview) return;
    const w = c.clientWidth, h = c.clientHeight; if (!w || !h) return;
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    const g = c.getContext('2d'); if (!g) return;
    g.clearRect(0, 0, w, h);
    const f = this.lastFrame; if (!f) return;
    const dots = (pts: Pt[] | undefined, ids: number[] | null, color: string, r = 2) => {
      if (!pts) return; g.fillStyle = color;
      for (const i of ids ?? pts.map((_, j) => j)) { const p = pts[i]; if (!p || (p.visibility ?? 1) < 0.5) continue; g.beginPath(); g.arc(p.x * w, p.y * h, r, 0, 7); g.fill(); }
    };
    if (f.pose) {
      const a = f.pose[11], b = f.pose[12];
      if (a && b) { g.strokeStyle = '#7dd3fc'; g.lineWidth = 2; g.beginPath(); g.moveTo(a.x * w, a.y * h); g.lineTo(b.x * w, b.y * h); g.stroke(); }
      dots(f.pose, [0, 11, 12, 13, 14, 15, 16], '#7dd3fc', 3);
    }
    dots(f.leftHand, null, '#f472b6'); dots(f.rightHand, null, '#a78bfa');
  }

  dispose() {
    cancelAnimationFrame(this.raf); clearTimeout(this.timer); this.wantCamera = this.wantMic = this.wantCaptions = false; this.captions.stop(); this.mic.stop(); this.link?.close(); this.unsub.forEach(f => f()); this.tracker.close();
    (this.video.srcObject as MediaStream | null)?.getTracks().forEach(x => x.stop());
  }
}

/** Synthetic motion for testing the OBS link without a camera: head sway, talking mouth, blinks, shoulders, hand poses. */
export function demoRig(t: number): RigState {
  const r = neutralRig();
  r.yaw = Math.sin(t * 0.9) * 0.35; r.pitch = Math.sin(t * 0.6) * 0.12; r.roll = Math.sin(t * 0.7) * 0.08;
  r.jaw = Math.max(0, Math.sin(t * 9) * Math.sin(t * 1.3)) * 0.9;
  const b = (t % 3.2) < 0.18 ? Math.sin((t % 3.2) / 0.18 * Math.PI) : 0; r.blinkL = r.blinkR = b;
  r.gazeX = Math.sin(t * 0.5) * 0.5; r.smile = 0.3 + Math.sin(t * 0.3) * 0.3; r.face = 1;
  r.vowel = r.jaw > 0.08 ? 1 + (Math.floor(t * 4) % 5) : 0; // cycle A I U E O while "talking"
  r.shoulderTilt = Math.sin(t * 0.45) * 0.12; r.lean = Math.sin(t * 0.35) * 0.4;
  // cycle every hand pose, one hand at a time, every 2 s
  const step = Math.floor(t / 2) % 10;
  if (step < 5) { r.handR = step; r.handRx = 0.7 + Math.sin(t) * 0.08; r.handRy = 0.65; }
  else { r.handL = step - 5; r.handLx = 0.3 + Math.sin(t) * 0.08; r.handLy = 0.65; }
  return r;
}
