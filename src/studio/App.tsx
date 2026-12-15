import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { keyTrigger } from '../bridge/triggers';
import { Engine } from './engine';
import { DEFAULTS, exportSettings, loadSettings, sanitize, saveSettings, type Settings } from './settings';

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-navy-700 bg-navy-900 p-4">
      <h2 className="mb-3 font-display text-sm font-semibold uppercase tracking-wide text-flare">{title}</h2>
      {children}
    </section>
  );
}
function Slider({ label, value, min, max, step, onChange }: { label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void }) {
  return (
    <label className="mb-2 block text-xs text-muted">
      <span className="flex justify-between"><span>{label}</span><span className="text-ink">{value.toFixed(2)}</span></span>
      <input type="range" className="w-full accent-magenta" min={min} max={max} step={step} value={value} onChange={e => onChange(parseFloat(e.target.value))} />
    </label>
  );
}
/** Live mic level against the gate. Reads the engine directly each frame so React doesn't re-render at 60 fps. */
function MicMeter({ engine, gate }: { engine: Engine; gate: number }) {
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let raf = 0;
    const tick = () => { if (bar.current) { const db = engine.micDb, pct = Math.max(0, Math.min(100, (db + 80) / 80 * 100)); bar.current.style.width = pct + '%'; bar.current.style.background = db > gate ? '#ff3ea5' : '#4a5490'; } raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick); return () => cancelAnimationFrame(raf);
  }, [engine, gate]);
  const gatePct = (gate + 80) / 80 * 100;
  return (
    <div className="relative mt-2 h-3 w-full overflow-hidden rounded bg-navy-900" role="meter" aria-label="Mic level">
      <div ref={bar} className="h-full w-0 transition-[width] duration-75" />
      <div className="absolute inset-y-0 w-0.5 bg-flare" style={{ left: `${gatePct}%` }} title="Gate" />
    </div>
  );
}

const btn = 'rounded-lg border border-navy-700 bg-navy-800 px-3 py-2 text-sm hover:border-violet disabled:opacity-40';
const primary = 'rounded-lg bg-magenta px-3 py-2 text-sm font-semibold text-navy-950 hover:brightness-110';
const field = 'w-full rounded-lg border border-navy-700 bg-navy-950 px-3 py-2 text-sm text-ink';

export function App() {
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const engine = useMemo(() => new Engine(settings), []); // eslint-disable-line react-hooks/exhaustive-deps
  const [, force] = useState(0);
  const [cams, setCams] = useState<MediaDeviceInfo[]>([]);
  const [mics, setMics] = useState<MediaDeviceInfo[]>([]);
  const [caption, setCaption] = useState('');
  const [copied, setCopied] = useState('');
  const preview = useRef<HTMLCanvasElement>(null);
  const camBox = useRef<HTMLDivElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);

  const update = (p: Partial<Settings>) => setSettings(s => sanitize({ ...s, ...p }));
  useEffect(() => { engine.settings = settings; saveSettings(settings); }, [settings, engine]);
  useEffect(() => {
    engine.onChange = () => force(x => x + 1);
    engine.onCalibrated = c => setSettings(s => sanitize({ ...s, calibration: { ...s.calibration, ...c } }));
    engine.connect();
    if (preview.current) void engine.attachPreview(preview.current);
    camBox.current?.appendChild(engine.videoEl);
    if (overlay.current) engine.attachOverlay(overlay.current);
    engine.videoEl.className = 'w-full rounded-lg -scale-x-100';
    const ro = new ResizeObserver(([e]) => engine.resizePreview(e.contentRect.width, e.contentRect.height));
    if (preview.current) ro.observe(preview.current);
    const devices = () => void navigator.mediaDevices?.enumerateDevices().then(d => { setCams(d.filter(x => x.kind === 'videoinput')); setMics(d.filter(x => x.kind === 'audioinput')); }).catch(() => {});
    devices(); navigator.mediaDevices?.addEventListener('devicechange', devices);
    const onKey = (e: KeyboardEvent) => { const t = keyTrigger(e, engine.captionsHidden); if (t) { e.preventDefault(); engine.trigger(t); } };
    addEventListener('keydown', onKey);
    return () => { ro.disconnect(); removeEventListener('keydown', onKey); navigator.mediaDevices?.removeEventListener('devicechange', devices); engine.dispose(); };
  }, [engine]);

  const st = engine.status;
  const linkParams = settings.transport === 'local' ? 'bridge=local'
    : `obs=${encodeURIComponent(settings.obsUrl)}${settings.obsPassword ? `&pw=${encodeURIComponent(settings.obsPassword)}` : ''}`;
  const base = location.origin + location.pathname.replace(/[^/]*$/, '');
  const urls = { puppet: `${base}output.html?${linkParams}`, captions: `${base}captions.html?${linkParams}` };
  const copy = async (k: string, v: string) => { try { await navigator.clipboard.writeText(v); setCopied(k); setTimeout(() => setCopied(''), 1500); } catch { /* clipboard blocked */ } };
  const dot = st.link === 'connected' ? 'bg-emerald-400' : st.link === 'retrying' || st.link === 'connecting' ? 'bg-amber-400' : 'bg-rose-500';
  const age = (at?: number) => (at ? Math.round((Date.now() - at) / 1000) : null);

  const importFile = async (f?: File) => { if (!f) return; try { setSettings(sanitize(JSON.parse(await f.text()))); } catch { alert('That file is not a Jafar Live settings file.'); } };
  const download = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([exportSettings(settings)], { type: 'application/json' })); a.download = 'jafar-live-settings.json'; a.click(); };

  return (
    <div className="mx-auto grid min-h-full max-w-6xl gap-4 p-4 lg:grid-cols-[360px_1fr]">
      <div className="space-y-4">
        <header>
          <h1 className="font-display text-2xl font-bold">Jafar <span className="text-magenta">Live</span></h1>
          <p className="text-xs text-muted">Studio · tracking runs here in Chrome; OBS only draws.</p>
        </header>
        {st.warn && <p role="alert" className="rounded-lg border border-amber-400/50 bg-amber-400/10 p-3 text-xs text-amber-200">{st.warn}</p>}

        <Card title="OBS link">
          <div className="mb-2 flex gap-2 text-sm">
            {(['obs', 'local'] as const).map(t => (
              <button key={t} className={settings.transport === t ? primary : btn} onClick={() => update({ transport: t })}>{t === 'obs' ? 'OBS websocket' : 'Local test'}</button>
            ))}
          </div>
          {settings.transport === 'obs' && (<>
            <input className={field + ' mb-2'} value={settings.obsUrl} onChange={e => update({ obsUrl: e.target.value })} placeholder="ws://127.0.0.1:4455" aria-label="OBS websocket URL" />
            <input className={field + ' mb-2'} type="password" value={settings.obsPassword} onChange={e => update({ obsPassword: e.target.value })} placeholder="websocket password" aria-label="OBS websocket password" />
          </>)}
          <button className={btn} onClick={() => engine.connect()}>Connect</button>
          <p className="mt-2 flex items-center gap-2 text-xs text-muted"><span className={`inline-block h-2 w-2 rounded-full ${dot}`} />{st.link} {st.linkDetail && `· ${st.linkDetail}`}</p>
        </Card>

        <Card title="Camera">
          <select className={field + ' mb-2'} value={settings.cameraId} onChange={e => update({ cameraId: e.target.value })} aria-label="Camera">
            <option value="">Default camera</option>
            {cams.map((c, i) => <option key={c.deviceId || i} value={c.deviceId}>{c.label || `Camera ${i + 1}`}</option>)}
          </select>
          <div className="mb-2 flex gap-2 text-sm" role="group" aria-label="Tracker">
            {(['holistic', 'face'] as const).map(t => (
              <button key={t} className={settings.tracker === t ? primary : btn} onClick={() => update({ tracker: t })}>{t === 'holistic' ? 'Face + body + hands' : 'Face only'}</button>
            ))}
          </div>
          <div className="flex gap-2">
            <button className={primary} onClick={() => void engine.startCamera()}>{st.camera === 'off' ? 'Start camera' : 'Restart camera'}</button>
            <button className={btn} onClick={() => engine.calibrate()}>Calibrate</button>
          </div>
          <p className="mt-2 text-xs text-muted" data-testid="cam-status">{st.camera} · {st.trackFps} fps</p>
          {st.tracker && <p className="text-xs text-muted">{st.tracker}</p>}
          <p className="text-xs text-muted">face {st.face ? 'seen' : 'lost'}{settings.tracker === 'holistic' && <> · shoulders {st.body ? 'seen' : 'lost'} · hands L {st.hands[0]} / R {st.hands[1]}</>}</p>
          <div className={`relative mt-2 w-48 ${st.camera.startsWith("tracking") ? "" : "hidden"}`}>
            <div ref={camBox} />
            <canvas ref={overlay} className="pointer-events-none absolute inset-0 h-full w-full -scale-x-100" aria-hidden="true" />
          </div>
          <p className="mt-1 text-xs text-muted">Calibrate sitting how you stream: neutral face, shoulders level, hands down.</p>
        </Card>

        <Card title="Mic">
          <select className={field + ' mb-2'} value={settings.micId} onChange={e => update({ micId: e.target.value })} aria-label="Microphone">
            <option value="">Default mic</option>
            {mics.map(m => <option key={m.deviceId} value={m.deviceId}>{m.label || 'Mic ' + m.deviceId.slice(0, 6)}</option>)}
          </select>
          <div className="flex gap-2">
            {st.mic === 'on'
              ? <button className={btn} onClick={() => engine.stopMic()}>Stop mic</button>
              : <button className={primary} onClick={() => void engine.startMic()}>Start mic</button>}
          </div>
          <p className="mt-2 text-xs text-muted" data-testid="mic-status">mic {st.mic}</p>
          <MicMeter engine={engine} gate={settings.micGate} />
          <Slider label="Mic gate (dB): talk above the line, silence below" value={settings.micGate} min={-80} max={-10} step={1} onChange={v => update({ micGate: v })} />
          <label className="flex items-center gap-2 text-xs text-muted"><input type="checkbox" checked={settings.micMouth} onChange={e => update({ micMouth: e.target.checked })} /> Mic moves the mouth (keeps talking when your face is lost)</label>
        </Card>

        <Card title="Tuning">
          <Slider label="Head motion" value={settings.head} min={0} max={2} step={0.05} onChange={v => update({ head: v })} />
          <Slider label="Mouth sensitivity" value={settings.mouth} min={0.5} max={3} step={0.05} onChange={v => update({ mouth: v })} />
          <Slider label="Blink threshold" value={settings.blink} min={0.2} max={0.8} step={0.02} onChange={v => update({ blink: v })} />
          {settings.tracker === 'holistic' && <Slider label="Shoulders + lean" value={settings.body} min={0} max={2} step={0.05} onChange={v => update({ body: v })} />}
          <Slider label="Smoothing" value={settings.smoothing} min={0} max={1} step={0.05} onChange={v => update({ smoothing: v })} />
          {settings.tracker === 'holistic' && <label className="flex items-center gap-2 text-xs text-muted"><input type="checkbox" checked={settings.hands} onChange={e => update({ hands: e.target.checked })} /> Track hands</label>}
          <label className="flex items-center gap-2 text-xs text-muted"><input type="checkbox" checked={settings.mirror} onChange={e => update({ mirror: e.target.checked })} /> Mirror</label>
          <label className="mt-1 flex items-center gap-2 text-xs text-muted"><input type="checkbox" checked={settings.preview} onChange={e => update({ preview: e.target.checked })} /> Preview (turn off while streaming to save GPU)</label>
          <div className="mt-3 flex flex-wrap gap-2">
            <button className={btn} onClick={download}>Export settings</button>
            <label className={btn + ' cursor-pointer'}>Import<input type="file" accept="application/json" className="hidden" onChange={e => void importFile(e.target.files?.[0])} /></label>
            <button className={btn} onClick={() => setSettings({ ...DEFAULTS, obsUrl: settings.obsUrl, obsPassword: settings.obsPassword })}>Reset</button>
          </div>
        </Card>
      </div>

      <div className="space-y-4">
        <div className="relative h-[min(60vh,560px)] overflow-hidden rounded-2xl border border-navy-700 bg-[radial-gradient(circle_at_50%_30%,#1f2a5c,#070b1f)]">
          <canvas ref={preview} className="h-full w-full" aria-label="Puppet preview" />
          <span className="absolute left-3 top-3 rounded-full bg-navy-950/80 px-2 py-1 text-xs text-muted">{settings.preview ? 'Preview' : 'Preview off'} · sending {st.sendRate}/s</span>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <Card title="Bridge test (Sprint 0 gate)">
            <p className="mb-2 text-xs text-muted">Turn on demo motion, open the puppet source in OBS, and check it holds about 30/s with no drops.</p>
            <button className={st.demo ? primary : btn} onClick={() => engine.setDemo(!st.demo)}>{st.demo ? 'Stop demo motion' : 'Start demo motion'}</button>
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
              {(['output', 'captions'] as const).map(k => {
                const r = engine.remote[k]; const a = age(r?.at);
                return [<dt key={k + 't'} className="text-muted">{k === 'output' ? 'Puppet' : 'Captions'}</dt>,
                  <dd key={k + 'd'}>{r && a !== null && a < 6 ? `${r.rate}/s · ${r.dropped} dropped · p95 ${r.p95} ms${r.fps !== undefined ? ` · draws ${r.fps} fps` : ''}` : 'no report yet'}</dd>];
              })}
            </dl>
          </Card>

          <Card title="Stream controls">
            <div className="flex flex-wrap gap-2">
              <button className={btn} onClick={() => engine.trigger('brb', 'button')}>BRB freeze</button>
              <button className={btn} onClick={() => engine.trigger('live', 'button')}>Back live</button>
              <button className={btn} onClick={() => engine.trigger('hideCaptions', 'button')}>Hide captions</button>
              <button className={btn} onClick={() => engine.trigger('showCaptions', 'button')}>Show captions</button>
            </div>
            <p className="mt-2 text-xs text-muted">Hotkeys while SF6 has focus: an OBS scene with "BRB" in its name freezes Jafar; hiding a source with "caption" in its name hides captions; toggling a source named "Jafar Recalibrate" recalibrates. In this tab: Alt+B, Alt+L, Alt+C, Alt+K.</p>
            {st.lastTrigger && <p className="mt-1 text-xs text-flare" data-testid="last-trigger">last: {st.lastTrigger}</p>}
            <form className="mt-3 flex gap-2" onSubmit={e => { e.preventDefault(); if (caption.trim()) { engine.sendCaption(caption, true); setCaption(''); } }}>
              <input className={field} value={caption} onChange={e => { setCaption(e.target.value); engine.sendCaption(e.target.value, false); }} placeholder="Test caption, Enter sends final" aria-label="Test caption" />
            </form>
          </Card>

          <Card title="Live captions">
            <div className="flex flex-wrap items-center gap-2">
              {engine.captions.on
                ? <button className={btn} onClick={() => { engine.stopCaptions(); force(x => x + 1); }}>Stop captions</button>
                : <button className={primary} onClick={() => void engine.startCaptions()}>Start captions</button>}
              <label className="flex items-center gap-2 text-xs text-muted"><input type="checkbox" checked={settings.twitchCC} onChange={e => update({ twitchCC: e.target.checked })} /> Also send to Twitch CC</label>
            </div>
            <p className="mt-2 text-xs text-muted" data-testid="cap-status">
              {engine.captions.stats.state}{engine.captions.stats.lines > 0 && <> · {engine.captions.stats.lines} lines · last line {engine.captions.stats.lagMs} ms after you stopped talking</>}
            </p>
            <p className="text-xs text-muted">Runs Moonshine Tiny on this PC. Uses the Mic card's gate to tell talking from silence.</p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <label className="text-xs text-muted">Fix misheard words (one per line: <code>heard =&gt; wanted</code>)
                <textarea className={field + ' mt-1 h-28 font-mono text-xs'} value={settings.capReplace} onChange={e => update({ capReplace: e.target.value })} spellCheck={false} />
              </label>
              <label className="text-xs text-muted">Hide words (comma or one per line; shown as d***)
                <textarea className={field + ' mt-1 h-28 font-mono text-xs'} value={settings.capBlocked} onChange={e => update({ capBlocked: e.target.value })} spellCheck={false} />
              </label>
            </div>
          </Card>
        </div>

        <Card title="Add to OBS (Browser Sources, 1080×1080 and 1920×300)">
          {(['puppet', 'captions'] as const).map(k => (
            <div key={k} className="mb-2 flex items-center gap-2">
              <code className="min-w-0 flex-1 truncate rounded bg-navy-950 px-2 py-1 text-xs text-muted">{urls[k]}</code>
              <button className={btn} onClick={() => void copy(k, urls[k])}>{copied === k ? 'Copied' : `Copy ${k}`}</button>
            </div>
          ))}
          <p className="text-xs text-muted">In OBS: Tools → WebSocket Server Settings → enable. The URLs include your password, so don't show them on stream.</p>
        </Card>
      </div>
    </div>
  );
}
