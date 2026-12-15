# Jafar VTuber Live — sprint plan

PRD: https://claude.ai/artifact/DpttFgdyTVFWivaRxpLntw (Dec 15, 2026). Estimates are estimates. v1 history: `legacy/v1/SPRINT.md`.

| Sprint | Scope | Days (est.) | Exit gate | Status |
|---|---|---|---|---|
| S0 Spike | Scaffold, AGENTS.md, v1 renderer as a module, OBS bridge proof, budget bench | 1 | Bridge holds 30 Hz; budgets pass on the streaming PC | **Built** — PC checks open (see below) |
| S1 Tracking | R1 Holistic Landmarker, R2 rig state, R9 calibration/settings, self-hosted models | 2 | Mapping tests pass | **Built** — gate passed (56 tests); PC checks open |
| S2 Puppet | R3 face-sheet base + drawn frames, shoulders/lean, hand poses · R4 drawn-mouth lip-sync · R8 fallbacks | 2 | Side-by-side check on 10 moves | |
| S3 Captions | R5 Moonshine v2 in a worker (starts with its budget test) · R7 Twitch CC · replace list | 1.5 | Caption lag about 1 s or less | |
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
- **Holistic never ran in the sandbox (S1).** Google's model host is blocked here and public copies are Git LFS pointers, so S1 is verified by unit tests on synthetic landmarks plus the bench's angle check for the PC. Tuning thresholds on real hands may be needed in S2.
- **Head angles come from 5 face landmarks, not a solved head pose (S1).** Cheaper and testable; the bench angle check is the safety net.
- **Moonshine budget test moved from S0 to the start of S3.** The streaming v2 models have only third-party ONNX exports so far; picking the browser path is its own spike.
- **Studio still tracks with Face Landmarker in S0** (same as v1) so the full chain runs now; Holistic is in the bench and becomes the tracker in S1.
- **Same repo, not a new one:** Live is v2 of jafar-vtuber.
- **New base art landed early (from S2):** `art/jafar-v2.png` (1254 px) is the default, rig measured automatically (`e2e/measure.html` + `tools/rig_from_landmarks.py`). Eyelids and mouth are still painted in code; drawn frames matching this base are S2. `?art=v1` keeps the October art.
