# Jafar VTuber Live — sprint plan

PRD: https://claude.ai/artifact/DpttFgdyTVFWivaRxpLntw (Dec 15, 2026). Estimates are estimates. v1 history: `legacy/v1/SPRINT.md`.

| Sprint | Scope | Days (est.) | Exit gate | Status |
|---|---|---|---|---|
| S0 Spike | Scaffold, AGENTS.md, v1 renderer as a module, OBS bridge proof, budget bench | 1 | Bridge holds 30 Hz; budgets pass on the streaming PC | **Built** — PC checks open (see below) |
| S1 Tracking | R1 Holistic Landmarker, R2 rig state, R9 calibration/settings, self-hosted models | 2 | Mapping tests pass | Next |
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
- **Moonshine budget test moved from S0 to the start of S3.** The streaming v2 models have only third-party ONNX exports so far; picking the browser path is its own spike.
- **Studio still tracks with Face Landmarker in S0** (same as v1) so the full chain runs now; Holistic is in the bench and becomes the tracker in S1.
- **Same repo, not a new one:** Live is v2 of jafar-vtuber.
- **Puppet still uses the v1 art.** Face-sheet frames are 292×485 each, small for a 1080 px OBS source; S2 needs a larger neutral base (see README "Art").
