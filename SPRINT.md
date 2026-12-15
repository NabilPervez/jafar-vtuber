# Jafar VTuber Live — sprint plan

PRD: https://claude.ai/artifact/DpttFgdyTVFWivaRxpLntw (Dec 15, 2026). Estimates are estimates. v1 history: `legacy/v1/SPRINT.md`.

| Sprint | Scope | Days (est.) | Exit gate | Status |
|---|---|---|---|---|
| S0 Spike | Scaffold, AGENTS.md, v1 renderer as a module, OBS bridge proof, budget bench | 1 | Bridge holds 30 Hz; budgets pass on the streaming PC | **Built** — PC checks open (see below) |
| S1 Tracking | R1 Holistic Landmarker, R2 rig state, R9 calibration/settings, self-hosted models | 2 | Mapping tests pass | **Built** — gate passed (56 tests); PC checks open |
| S2 Puppet | R3 face-sheet base + drawn frames, shoulders/lean, hand poses · R4 drawn-mouth lip-sync · R8 fallbacks | 2 | Side-by-side check on 10 moves | **Built** — 10-move sheet in `docs/`; side-by-side with you open |
| S3 Captions | R5 Moonshine v2 in a worker (starts with its budget test) · R7 Twitch CC · replace list | 1.5 | Caption lag about 1 s or less | **Built** — ~0.9 s in the sandbox; test stream open |
| S4 Stream-ready | R6 hardening, R10 hotkeys, OBS guide, README, Netlify, first real stream | 1.5 | Every DoD item checked | |

## Sprint 0 — what's done
- [x] Vite + React + TS + Tailwind app; v1 moved to `legacy/v1/` (still builds with `python3 legacy/v1/build.py`).
- [x] Rig state v1 schema + wire format; one-euro smoothing; face mapping ported from v1; idle fallback; settings with export/import.
- [x] Bridge: obs-websocket transport (BroadcastCustomEvent, SendStreamCaption, auto-reconnect, never queues rig frames) + local BroadcastChannel transport.
- [x] Output page (puppet, transparent, interpolates 30 Hz → 60 fps, idles when tracking drops, BRB freeze) and captions page.
- [x] Studio: OBS link, camera + calibrate, tuning, demo motion, bridge test readout, stream controls, copyable OBS URLs.
- [x] Bench page: Face vs Holistic Landmarker fps and per-frame cost over 20 s.
- [x] Art sliced: 10 aligned face frames, 8 hand poses.
- [x] 22 unit tests; headless E2E over the local bridge: ~27 rig msgs/s, 0 dropped, p95 19 ms; captions and BRB/hide commands work.

## Sandbox test run (Dec 15) — `e2e/record.mjs`
Fake webcam (face-sheet frames as the performer) → studio → `tools/fake-obs.mjs` (obs-websocket v5 protocol, password auth) → puppet + captions pages in their own process. No GPU, 2 CPU cores.
- Works end to end: auth, 432 rig/caption events relayed, 3/3 Twitch CC lines, partial → final captions, BRB freeze, wrong password retries with the reason shown.
- Sandbox numbers (not a prediction for the streaming PC): tracking 11–17 fps on CPU, puppet draws 21–30 fps, ~9 rig updates/s reach OBS, p95 ~100 ms, some updates skipped by design.
- Found and fixed: mouth opening invisible on the 1254 px art (now per-art `ryMax`); same-thread iframes starved the puppet (harness now mirrors OBS's separate process); tracker now uses CPU on software GL; studio preview can be turned off (doubles tracking fps here).
- Test actor limit: drawn mouths only score 0.14–0.25 jawOpen, so the run used Mouth 3, Head 2.

## Sprint 1 — what's done (Dec 15)
- [x] `HolisticTracker` (face + pose + hands) is the default; `FaceTracker` stays as **Face only** and as the automatic fallback if Holistic won't load.
- [x] Head angles from Holistic face landmarks (`anglesFromLandmarks`), tested against the Face Landmarker matrix convention on 6 rotations.
- [x] Shoulder tilt + sideways lean from pose (mirrored, calibrated, scaled by a **Shoulders + lean** slider; ignores low-visibility shoulders).
- [x] Hand poses: open / point / fist / thumbs up from finger straightness, size- and position-independent; hand labels checked against the pose wrists; 3-frame switch, 0.3 s hide (`HandPoseFilter`); palm position mirrored.
- [x] Rig wire format unchanged (fields were reserved in S0), so `RIG_VERSION` stays 1 and the OBS pages need no change.
- [x] Calibration stores face + shoulder neutral; settings gain tracker, body, hands; S0 settings files import cleanly.
- [x] Self-hosted wasm + models via `tools/fetch-models.mjs` before dev/build, with runtime fallback; readable error when a model can't download.
- [x] Studio: tracker switch, landmark overlay on the camera thumbnail, live readout of shoulders and both hand poses. Demo motion now also drives shoulders, lean and every hand pose.
- [x] Bench: **Head angle check** compares Holistic vs Face angles per axis.
- [x] 56 unit tests (34 new). `e2e/s1-smoke.mjs`: 10/10 in headless Chrome.

## Sprint 2 — what's done (Dec 15)
- [x] Puppet body: lean sways the upper body (anchored at the frame edge, no gap); shoulder tilt shears the torso around the neck and the head rides along a little.
- [x] Hands: the 4 drawn poses per hand, placed from the camera position, the viewer-left slot using Jafar's right hand. A raised hand gets its forearm stretched down to the frame edge so it never floats. All inside the one WebGL canvas, so OBS still has one transparent source.
- [x] Lip-sync (R4): mouth shapes for A, I, U, E, O. Camera picks the shape from blendshapes (pucker/funnel/stretch); the mic opens the mouth (gate + fast-attack envelope) and guesses a vowel from 4 voice bands. Camera wins when the face is tracked; the mic takes over when it's lost.
- [x] Fallbacks (R8): lost face = idle head + blinks + mic mouth; body and hands stay live if only the face drops; OBS page now only idles when the studio itself goes quiet or BRB is on.
- [x] Studio **Mic** card: device picker, live meter with the gate line, gate slider, "Mic moves the mouth" toggle. One mic stream, shared with S3 captions.
- [x] `docs/s2-ten-moves.jpg`: the PRD's 10 test moves rendered from rig states (`e2e/poses.html`, `e2e/s2-poses.mjs`).
- [x] `e2e/s2-smoke.mjs` 7/7: no camera + fake mic → mouth opens to 0.76 and closes between sounds on the OBS page, vowels picked, toggle off closes it. S1 smoke still 10/10. 73 unit tests.

## Sprint 3 — what's done (Dec 15)
- [x] Moonshine Tiny (quantized ONNX, from Moonshine's official npm package `@moonshine-ai/moonshine-js@0.1.29`, MIT) on ONNX Runtime Web in a Web Worker; self-hosted by `tools/fetch-models.mjs`. Loads in ~2 s, warm-up 0.2 s.
- [x] Mic → AudioWorklet tap (16 kHz, 100 ms chunks) → `Segmenter` (gate from the Mic card, 300 ms pre-roll, 0.55 s hang, 9 s max line) → partials every 0.7 s while talking, final at the pause. Stale partials dropped; finals always run in order.
- [x] Replace list (`heard => wanted`, longest first, whole words, no chain-rewrites) with FGC defaults, word filter (`d***`), junk-line filter. Settings + export.
- [x] Twitch CC (R7): finals go to OBS `SendStreamCaption`, toggle in the Live captions card.
- [x] Studio **Live captions** card: start/stop, model + lag readout, replace and hide-words editors.
- [x] `e2e/make_speech.py` (eSpeak NG test voice) + `e2e/s3-captions.mjs`: 8 finals, 26 partials, last-line lag 0.78–1.1 s on 2 CPU cores, word filter applied. 87 unit tests.

## Sprint 3 — open, needs Nabil
- [ ] Test stream: caption lag about 1 s with SF6 running; captions show under Twitch's CC button (R7 gate).
- [ ] Add your own mishears to the replace list after the first stream.

## Sprint 2 — open, needs Nabil
- [ ] Side-by-side recording on the 10 moves (R3 gate): OBS + webcam, compare against `docs/s2-ten-moves.jpg`.
- [ ] 60-second read with your head turned away half the time (R4 gate). Set the mic gate so the bar is pink only while you talk.

## Sprint 1 — open, needs Nabil's streaming PC
- [ ] `npm run dev` once online so the models download (look for two `[models] … downloaded` lines).
- [ ] Bench → **Head angle check**: yaw, pitch and roll each r > 0.8 (none FLIPPED).
- [ ] Studio, **Face + body + hands**: calibrate, then check the readout follows a shoulder shrug, a lean, and each of the 4 hand poses on both hands.
- [ ] Bench → Holistic speed with SF6 + OBS running (same 30 fps / 25 ms gate as S0).

## Sprint 0 — open, needs Nabil's streaming PC
- [ ] OBS: enable WebSocket server, add the two Browser Sources from the studio's URLs, run demo motion for 2 minutes. Pass = Puppet ~30/s, 0 dropped.
- [ ] Bench with SF6 + OBS running: Face and Holistic each 30+ fps, p95 < 25 ms. Note camera and GPU.
- [ ] Real webcam: start camera, calibrate, check the puppet follows.

## Definition of Done (whole project)
- [ ] All P0 acceptance checks pass on the streaming PC, not just in a headless browser
- [ ] One full test stream of 60+ minutes as Jafar, with captions, SF6 running and no crashes
- [ ] Unit tests cover the rig-state mapping, smoothing and caption replace list, and run in CI
- [ ] Settings export and import work, and a restart keeps calibration
- [ ] README covers OBS setup step by step (websocket, two Browser Sources, hotkeys), the architecture and known limits
- [ ] Deployed to Netlify with the badge removed. Every sprint pushed to GitHub
- [ ] Change Log row added, and the Jafar VTuber Puppet Projects row points at the PRD

## Deviations
- **Moonshine Tiny (v1 architecture), not Moonshine v2 Streaming Small (S3).** v2 streaming has no official browser build yet; Tiny is the PRD's own fallback and ships official ONNX files on npm. Streaming feel comes from re-running partials every 0.7 s. Swap later in `stt.worker.ts` (same in/out messages).
- **Moonshine runs on CPU wasm, single thread unless the page is cross-origin isolated (S3).** Plenty fast for Tiny (~0.3 s per line here); WebGPU isn't needed.
- **Mouths are drawn in code, not swapped from the face sheet (S2).** The sheet's A/I/U/E/O frames are 292 px crops and blur at the 1254 px base's 2–3× scale. Five code-drawn shapes stay sharp; larger drawn frames can replace `VISEMES` later. Blink and expression frames stay unused for the same reason (expressions are P1 anyway).
- **Vowel from the mic is a band-energy guess, not a model (S2).** The camera's read wins whenever the face is tracked.
- **Holistic never ran in the sandbox (S1).** Google's model host is blocked here and public copies are Git LFS pointers, so S1 is verified by unit tests on synthetic landmarks plus the bench's angle check for the PC. Tuning thresholds on real hands may be needed in S2.
- **Head angles come from 5 face landmarks, not a solved head pose (S1).** Cheaper and testable; the bench angle check is the safety net.
- **Moonshine budget test moved from S0 to the start of S3.** The streaming v2 models have only third-party ONNX exports so far; picking the browser path is its own spike.
- **Studio still tracks with Face Landmarker in S0** (same as v1) so the full chain runs now; Holistic is in the bench and becomes the tracker in S1.
- **Same repo, not a new one:** Live is v2 of jafar-vtuber.
- **New base art landed early (from S2):** `art/jafar-v2.png` (1254 px) is the default, rig measured automatically (`e2e/measure.html` + `tools/rig_from_landmarks.py`). Eyelids and mouth are still painted in code; drawn frames matching this base are S2. `?art=v1` keeps the October art.
