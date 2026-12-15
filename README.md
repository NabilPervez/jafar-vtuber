# Jafar VTuber Live

Stream as Jafar: webcam tracking in Chrome drives a 2D puppet of the character in OBS, with live captions on the way.
PRD: https://claude.ai/artifact/DpttFgdyTVFWivaRxpLntw · Status: Sprint 0 built (see `SPRINT.md`).

## How it fits together
```
Webcam ─▶ Studio page in Chrome (tracking, mic, captions) ─▶ obs-websocket ─▶ OBS Browser Sources
                                                                             ├─ output.html   (puppet, transparent)
                                                                             └─ captions.html (captions, transparent)
```
Tracking runs in Chrome because OBS Browser Sources can't reliably use the camera or mic. OBS only draws.

## Run it
```bash
npm install
npm run dev        # studio at http://localhost:5173
npm test           # unit tests
npm run build      # production build to dist/
```
Run the studio from localhost, not a hosted URL: Chrome may block a public page from talking to OBS on your machine.

## OBS setup (Sprint 0 test)
1. OBS → **Tools → WebSocket Server Settings** → enable, note the port (4455) and password.
2. In the studio: **OBS link → OBS websocket**, enter the password, **Connect** (dot turns green).
3. Copy the **puppet** URL → OBS **Browser Source**, 1080×1080. Copy the **captions** URL → Browser Source, 1920×300.
4. Click **Start demo motion**. Jafar should move in OBS; the Bridge test card should read about 30/s, 0 dropped.
5. **Start camera** → look straight ahead → **Calibrate**. While streaming, untick **Preview** to save GPU (OBS draws Jafar anyway).

The URLs contain your websocket password, so keep them off stream. No OBS handy? Pick **Local test** and open the URLs in other tabs of the same browser.

## Test without OBS or a webcam
```bash
node tools/fake-obs.mjs 4455 jafar-test        # stand-in OBS websocket (real v5 protocol), GET /state for counters
python3 e2e/make_actor.py /tmp/actor.y4m 18     # fake webcam: face-sheet frames talking, blinking, turning
npx vite --host 127.0.0.1                      # dev server (OBS pages load from 127.0.0.1 = separate process, like OBS)
node e2e/record.mjs /tmp/actor.y4m /tmp/rec 24  # drives the studio, records e2e/harness.html with Chrome's screencast
```
If Google's model host is unreachable, set `MP_FACE_MODEL=/path/face_landmarker.task`; `e2e/routes.mjs` also serves the MediaPipe wasm from `node_modules`.

## Budget bench
Open `/bench.html` with SF6 and OBS running. It measures Face and Holistic Landmarker fps and per-frame cost over 20 s each.

## Art
- `art/sheets/`: GPT turnaround, face sheet (neutral, blink, smile, angry, surprised, A I U E O) and hand sheet.
- `python3 tools/slice_art.py` cuts them into transparent frames: `art/face/` (aligned to the neutral face) and `art/hands/` (4 poses × L/R; left hands mirrored because GPT drew right hands twice).
- `art/jafar-v2.png` (from `art/sheets/base-neutral.png`, 1254 px) is the puppet's default art. Its rig was measured with `e2e/measure.html` and `tools/rig_from_landmarks.py`.
- `art/jafar.png`: v1 art, available with `?art=v1`.
- Known gap: the face-sheet frames (292×485) are too small to swap onto the 1254 px base; drawn blink and mouth frames that match the base are S2.

## Layout
| Path | What |
|---|---|
| `src/rig/` | Rig state contract, face mapping, one-euro smoothing, idle fallback |
| `src/bridge/` | Message protocol + transports (obs-websocket, local BroadcastChannel) |
| `src/render/puppet2d.ts` | WebGL mesh-warp puppet (from v1) |
| `src/track/` | MediaPipe trackers and camera helpers |
| `src/studio/` | Control page (React) |
| `src/output/`, `src/captions/` | OBS pages |
| `legacy/v1/` | Original single-file puppet (Oct 2026) |
| `splash/`, `lore/` | Character splash page and Neo-Baghdad bible |
