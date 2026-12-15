# Jafar VTuber Live

Stream as Jafar: webcam tracking in Chrome drives a 2D puppet of the character in OBS, with live captions on the way.
PRD: https://claude.ai/artifact/DpttFgdyTVFWivaRxpLntw · Status: Sprint 3 built (see `SPRINT.md`).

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
5. **Start camera** → sit how you stream (neutral face, shoulders level, hands down) → **Calibrate**. While streaming, untick **Preview** to save GPU (OBS draws Jafar anyway).

The URLs contain your websocket password, so keep them off stream. No OBS handy? Pick **Local test** and open the URLs in other tabs of the same browser.

## Tracking (Sprint 1)
- **Face + body + hands** (default) uses MediaPipe Holistic Landmarker: face blendshapes, head angles rebuilt from face landmarks, shoulder tilt and sideways lean from the pose, and each hand read as open, point, fist or thumbs up. **Face only** is the lighter S0 tracker; the studio also drops to it by itself if Holistic won't load.
- The camera thumbnail shows what the tracker sees: shoulders in blue, your left hand in pink, right in violet.
- A pose must hold for 3 frames before the drawn hand switches, and a hand hides 0.3 s after it leaves the frame, so one-frame misreads don't flicker.
- **Shoulders + lean** scales body motion; **Track hands** turns hands off. Calibration stores both face and shoulder neutral, and old settings files still import.
- Models are self-hosted: `npm run dev` / `npm run build` copy the MediaPipe wasm from `node_modules` and download Google's official `.task` models into `public/` (gitignored, about 17 MB). Offline on first run? The studio falls back to Google's URLs; run `npm run models` once online. `npm run models -- --force` re-downloads.

## Puppet and lip-sync (Sprint 2)
- Jafar sways with your lean, drops a shoulder when you do, and shows one of 4 drawn hand poses per hand where your hand is. See `docs/s2-ten-moves.jpg`.
- **Mic** card: **Start mic**, then set the gate so the meter turns pink only while you talk. The mouth opens from the mic and takes A, I, U, E or O shapes; the camera's lip shape wins while your face is tracked.
- Cover the camera or turn away: Jafar keeps breathing, blinking and talking from the mic. He only fully idles if the studio tab stops sending (or you press BRB).

## Live captions (Sprint 3)
- **Live captions → Start captions** (starts the mic if needed). Moonshine Tiny runs on this PC in a background worker: grey partial text while you talk, a final line about 1 s after you pause.
- Captions use the Mic card's gate to tell talking from silence; set that first.
- **Fix misheard words**: one rule per line, `heard => wanted` (whole words, any case). FGC defaults included; add your own after a stream. **Hide words** shows them as `d***`.
- **Also send to Twitch CC** sends final lines through OBS as stream captions (Twitch's CC button). On-screen captions stay the main path; CC has ~2 s delay on Twitch's side.
- Model files: `npm run models` pulls Moonshine Tiny from its official npm package (28 MB) into `public/models/moonshine-tiny/`.

## Test without OBS or a webcam
```bash
node tools/fake-obs.mjs 4455 jafar-test        # stand-in OBS websocket (real v5 protocol), GET /state for counters
python3 e2e/make_actor.py /tmp/actor.y4m 18     # fake webcam: face-sheet frames talking, blinking, turning
npx vite --host 127.0.0.1                      # dev server (OBS pages load from 127.0.0.1 = separate process, like OBS)
node e2e/record.mjs /tmp/actor.y4m /tmp/rec 24  # drives the studio, records e2e/harness.html with Chrome's screencast
```
`node e2e/s1-smoke.mjs` (needs `npm run dev`) checks self-hosted assets, that demo motion's shoulders, lean and all four hand poses reach the OBS page, tracker settings persist, and that a model that can't load ends in a readable message. `node e2e/s2-smoke.mjs` checks mic-only lip-sync with no camera; `node e2e/s2-poses.mjs out.png` renders the 10 test moves. `python3 e2e/make_speech.py /tmp/speech.wav` (needs `pip install espeakng-loader`) makes a test voice; `node e2e/s3-captions.mjs /tmp/speech.wav` plays it as the mic and prints the captions. The E2E scripts need `playwright-core` (`npm i --no-save playwright-core`).

If Google's model host is unreachable, set `MP_FACE_MODEL=/path/face_landmarker.task`; `e2e/routes.mjs` also serves the MediaPipe wasm from `node_modules`.

## Budget bench
Open `/bench.html` with SF6 and OBS running. It measures Face and Holistic Landmarker fps and per-frame cost over 20 s each.

**Head angle check** runs both trackers on the same frames for 15 s while you turn, nod and tilt. Holistic has no head-pose matrix, so its angles are rebuilt from face landmarks; each axis should read r > 0.8. FLIPPED means an axis is reversed.

## Art
- `art/sheets/`: GPT turnaround, face sheet (neutral, blink, smile, angry, surprised, A I U E O) and hand sheet.
- `python3 tools/slice_art.py` cuts them into transparent frames: `art/face/` (aligned to the neutral face) and `art/hands/` (4 poses × L/R; left hands mirrored because GPT drew right hands twice).
- `art/jafar-v2.png` (from `art/sheets/base-neutral.png`, 1254 px) is the puppet's default art. Its rig was measured with `e2e/measure.html` and `tools/rig_from_landmarks.py`.
- `art/jafar.png`: v1 art, available with `?art=v1`.
- Known gap: the face-sheet frames (292×485) are too small to swap onto the 1254 px base; drawn blink and mouth frames that match the base are S2.

## Layout
| Path | What |
|---|---|
| `src/rig/` | Rig state contract, face mapping, body + hand mapping (`bodyMap.ts`), one-euro smoothing, idle fallback |
| `src/bridge/` | Message protocol + transports (obs-websocket, local BroadcastChannel) |
| `src/render/puppet2d.ts` | WebGL mesh-warp puppet (from v1) |
| `src/track/tracker.ts` | Holistic and Face trackers, self-hosted asset lookup, camera helpers |
| `src/studio/` | Control page (React) |
| `src/output/`, `src/captions/` | OBS pages |
| `legacy/v1/` | Original single-file puppet (Oct 2026) |
| `splash/`, `lore/` | Character splash page and Neo-Baghdad bible |
