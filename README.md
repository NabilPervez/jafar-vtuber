# Jafar VTuber Live

Stream as Jafar. Your webcam and mic drive a 2D Jafar in OBS: his head, eyes, mouth, shoulders, lean and four hand poses follow you, his mouth keeps talking from your mic when your face is lost, and live captions appear on stream and as Twitch closed captions. Everything runs on your PC: free, offline after the first download, nothing sent anywhere.

PRD: https://claude.ai/artifact/DpttFgdyTVFWivaRxpLntw · Sprint plan and Definition of Done: `SPRINT.md` · Status: all four build sprints done; the on-PC checks and first real stream are next (see `SPRINT.md`).

![Jafar in the 10 test moves](docs/s2-ten-moves.jpg)

## How it fits together
```
Webcam + mic ─▶ Studio (Chrome tab: tracking, lip-sync, captions) ─▶ obs-websocket ─▶ OBS Browser Sources
                                                                                     ├─ output.html   puppet, transparent
                                                                                     └─ captions.html captions, transparent
```
Tracking runs in Chrome because OBS Browser Sources can't reliably use a camera or mic. OBS only draws what the studio sends: about 30 small messages a second.

## One-time setup
1. Install [Node.js](https://nodejs.org) 20+ and Chrome. Then, online:
   ```bash
   npm install
   npm run models     # downloads the tracking + caption models into public/ (~45 MB, once)
   ```
2. **OBS → Tools → WebSocket Server Settings**: tick *Enable WebSocket server*, keep port 4455, set a password.
3. Start the studio (see *Every stream* below). In **OBS link** choose **OBS websocket**, type the password, **Connect**: the dot turns green.
4. In the studio's **Add to OBS** card, copy the **puppet** URL. In OBS add a **Browser Source** named `Jafar Puppet`, paste the URL, 1080 × 1080. Copy the **captions** URL into a second Browser Source named `Jafar Captions`, 1920 × 300, placed along the bottom. Leave both sources' *Custom CSS* as is; their backgrounds are transparent.
5. Hotkeys (all work while SF6 has focus, because OBS handles them):
   - **BRB:** make a scene with `BRB` in its name. Switching to it freezes Jafar and switching away brings him back. Give it a hotkey in **Settings → Hotkeys**.
   - **Hide captions:** use OBS's own Show/Hide hotkey for `Jafar Captions`. Hidden captions also pause Twitch CC.
   - **Recalibrate:** add an empty **Color Source** named `Jafar Recalibrate` (size 1 × 1). Each time its Show/Hide hotkey toggles it, Jafar recalibrates.
   - A Stream Deck's OBS *scene* and *source visibility* actions do the same. Alt+B, Alt+L, Alt+C and Alt+K also work, but only while the studio tab has focus.
6. Twitch CC: **Live captions → Also send to Twitch CC** (on by default). Viewers turn them on with the CC button. Twitch shows them about 2 s late; the on-screen captions are the main path.

The puppet and captions URLs contain your websocket password, so keep them off stream.

## Every stream (under 2 minutes)
1. Start the studio:
   - **Windows:** run `npm run stream`, then double-click `tools\jafar-studio.cmd`. It opens the studio in its own Chrome window that keeps tracking while SF6 covers it; Chrome normally slows pages you can't see. The first time, allow the camera and mic in that window.
   - **Anywhere:** `npm run stream`, then open http://localhost:5173. Keep that window visible, or tracking may slow down. The studio shows a warning if it does.
2. **Camera → Start camera**. Sit how you stream: neutral face, shoulders level, hands down. Then **Calibrate**.
3. **Mic → Start mic**. Set the gate so the meter turns pink only while you talk.
4. **Live captions → Start captions**.
5. Untick **Preview** to free up CPU and GPU. OBS draws Jafar anyway.

## What each studio card does
- **Camera:** pick the camera. Choose **Face + body + hands** (MediaPipe Holistic, the default) or **Face only** (lighter; also the automatic fallback if Holistic won't load). The thumbnail marks your shoulders in blue, your left hand in pink and your right hand in violet. The readout shows what the tracker sees.
- **Mic:** device, level meter with the gate line, and a gate slider. **Mic moves the mouth** opens the mouth from your voice and guesses A/I/U/E/O shapes; the camera's lip shape wins while your face is tracked. Cover the camera or turn away and Jafar keeps breathing, blinking and talking from the mic.
- **Tuning:** head, mouth, blink, shoulders + lean and smoothing. Track hands, mirror and preview toggles. Export, import and reset settings as JSON (the export never includes the OBS password).
- **Live captions:** Moonshine Tiny runs on this PC in a background worker. Grey partial text appears while you talk, and a final line about 1 s after you pause. **Fix misheard words** takes one `heard => wanted` rule per line (FGC defaults included); **Hide words** shows those words as `d***`.
- **Stream controls:** BRB / live / hide / show buttons, a test caption box, and the last hotkey that fired.
- **Bridge test:** demo motion (head, mouth, vowels, shoulders, every hand pose) plus live rate, drops and latency from the OBS pages.

## Troubleshooting
| You see | Do this |
|---|---|
| OBS link stuck on *retrying* | Check OBS's WebSocket server is on, and the port and password match. It reconnects by itself once OBS is up, including after an OBS restart |
| "Couldn't download the tracking model" | Run `npm run models` once while online |
| Amber "running slowly" or "tab is hidden" banner | Use `tools\jafar-studio.cmd`, close other tabs, or turn Preview off |
| Jafar's mouth flaps on background noise | Raise the Mic gate until the meter stays blue when you're quiet |
| Captions mishear a word | Add `heard => wanted` to **Fix misheard words** |
| Hands in the wrong place, or a pose won't change | Recalibrate, check the Camera readout, and keep your hands inside the camera frame |
| Camera or mic unplugged | Plug it back in. The studio retries every 3 s and picks it up again (captions restart too) |

## Known limits
- Head angles under Holistic are rebuilt from five face landmarks; check them once with `/bench.html` → **Head angle check**.
- Mouth shapes are drawn in code. The face sheet's drawn mouth, blink and expression frames are too small for the 1254 px portrait.
- Hands are four drawn poses swapped by gesture, not live fingers. The mic's vowel guess is rough; the camera's read is better.
- Captions use Moonshine Tiny (English only), so expect mishears on game terms. The replace list is the fix.
- Chrome can slow the studio when its window is hidden or covered. That's what `tools\jafar-studio.cmd` is for.
- The Netlify copy is a demo. Stream from `npm run stream` on your PC: Chrome may ask before a public page talks to OBS on your machine, and OBS's browser may block it.

## Develop
```bash
npm run dev          # studio at http://localhost:5173 (runs `npm run models` first: copies wasm, fetches missing models)
npm test             # 95 unit tests (Vitest): rig mapping, smoothing, mouth, captions, triggers, protocol, settings
npm run typecheck
npm run build        # dist/, self-contained (models + wasm included)
```
CI runs typecheck and tests on every push (`.github/workflows/ci.yml`).

### Test without OBS, a webcam or a mic
The E2E scripts use `playwright-core` (`npm i --no-save playwright-core`) and a running dev server (`npx vite --host` for the multi-process ones).
| Script | Checks |
|---|---|
| `node tools/fake-obs.mjs 4455 jafar-test` | Stand-in OBS websocket (v5 protocol, auth, custom events, captions, scenes and items). Test URLs: `/state`, `/scene?name=BRB`, `/toggle?source=…&enabled=0`, `/restart` |
| `e2e/s1-smoke.mjs` | Self-hosted assets, body and hand fields reach OBS, tracker settings, readable model errors |
| `e2e/s2-smoke.mjs` | No camera, fake mic: the mouth moves on the OBS page (R8) |
| `e2e/s2-poses.mjs out.png` | Renders the 10 test moves (`docs/s2-ten-moves.jpg`) |
| `python3 e2e/make_speech.py /tmp/speech.wav` | Makes a test voice (needs `pip install espeakng-loader`) |
| `e2e/s3-captions.mjs /tmp/speech.wav` | Plays it as the mic and prints the captions and lag |
| `e2e/s4-soak.mjs /tmp/speech.wav 8` | Demo motion + captions for N minutes through fake OBS: hotkeys, an OBS restart midway, rate, drops and memory |
| `e2e/record.mjs` + `e2e/make_actor.py` | S0 full run with a fake webcam, recorded |

### Budget bench
Open `/bench.html` with SF6 and OBS running. It measures Face and Holistic Landmarker fps and per-frame cost (target: 30+ fps, p95 under 25 ms). **Head angle check** compares the two trackers' head angles; each axis should read r > 0.8.

### Art
- `art/sheets/`: the turnaround, face sheet and hand sheet. `python3 tools/slice_art.py` cuts them into `art/face/` and `art/hands/` (4 poses × L/R).
- `art/jafar-v2.png` (1254 px) is the puppet. Its rig (`V2_RIG` in `src/render/puppet2d.ts`) was measured with `e2e/measure.html` and `tools/rig_from_landmarks.py`. New art means re-measuring. `?art=v1` loads the October art.

### Layout
| Path | What |
|---|---|
| `src/rig/` | Rig state contract, face/body/hand mapping, mouth (camera + mic), smoothing, idle |
| `src/track/tracker.ts` | Holistic and Face trackers, self-hosted model lookup, camera |
| `src/audio/mic.ts` | Shared mic: level, voice bands, 16 kHz tap for captions |
| `src/captions/` | Segmenter, Moonshine worker, replace list and filter, captions OBS page |
| `src/bridge/` | Message protocol, transports (obs-websocket, local), OBS hotkey triggers |
| `src/render/` | WebGL mesh-warp puppet with hands and mouth shapes |
| `src/studio/` | Studio page (React) and engine |
| `src/output/` | Puppet OBS page |
| `tools/` | Model fetcher, fake OBS, art slicer, Windows studio launcher |
| `legacy/v1/` | Original single-file puppet (Oct 2026) |
| `splash/`, `lore/` | Character splash page and Neo-Baghdad bible |

## Credits
MediaPipe Tasks Vision (Apache 2.0) · Moonshine Tiny by Useful Sensors / Moonshine AI, model files from `@moonshine-ai/moonshine-js` (MIT); the decode loop in `src/captions/stt.worker.ts` follows theirs · ONNX Runtime Web (MIT) · llama-tokenizer-js (MIT) · obs-websocket-js (MIT).
