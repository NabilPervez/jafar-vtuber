# AGENTS.md — Jafar VTuber Live (v2)

PRD: https://claude.ai/artifact/DpttFgdyTVFWivaRxpLntw · Sprint plan + DoD: `SPRINT.md` · v1 puppet lives in `legacy/v1/` (frozen).

## Shape
- Vite + React + TypeScript + Tailwind v4. Four pages: `index.html` studio (Chrome: camera, tracking, controls), `output.html` puppet and `captions.html` captions (OBS Browser Sources, draw only), `bench.html` budget test.
- Tracking never runs inside OBS (OBS Browser Sources can't reliably get camera/mic). Studio → `src/bridge` → obs-websocket `BroadcastCustomEvent` → OBS pages. `?bridge=local` swaps in a BroadcastChannel for same-browser testing.
- `src/rig/state.ts` is the contract between tracking and rendering. Field order is wire format: append fields, bump `RIG_VERSION`, update tests.
- Per-kind sequence numbers (rig/cap/cmd) so receivers can count real drops.

## Rules
- Pure logic (mapping, smoothing, protocol, settings) lives in plain TS modules with Vitest tests. Run `npm test` and `npm run typecheck` before every commit.
- Renderer coordinates are art pixels in a `PuppetRig` object. New art = re-measure.
- Art: originals in `art/sheets/`; `python3 tools/slice_art.py` regenerates `art/face/*`, `art/hands/*`, `art/manifest.json`. Never hand-edit sliced frames. Left hands are mirrored in code (GPT drew right hands twice).
- Settings: localStorage via `src/studio/settings.ts` only (guarded, sanitized). Exports never include the OBS password.
- Caption text is rendered with `textContent`, never HTML. Validate every incoming bridge message with `parseEnvelope`.
- MediaPipe is self-hosted: `tools/fetch-models.mjs` (runs before dev/build) copies the wasm and downloads models into `public/` (gitignored); `src/track/tracker.ts` falls back to jsdelivr/Google only when a local file is missing. Never commit the models.
- Holistic has no head-pose matrix: `anglesFromLandmarks` rebuilds it in the same convention as `anglesFromMatrix`. Keep them in step (tests compare them).
- Push to GitHub at the end of each sprint. Log meaningful work in the Notion Change Log.

## Test hooks and E2E
- `e2e/record.mjs` + `e2e/harness.html` + `tools/fake-obs.mjs` + `e2e/make_actor.py`: full sandbox run and recording (see README). Serve OBS pages from 127.0.0.1 and the harness from localhost so they run in separate processes, like OBS.
- Studio: `window.__engine.debugSnapshot()` returns raw tracker values (angles, blendshapes, tilt/lean, per-frame hand reads), the rig being sent and the tracker kind. `data-testid="cam-status"` is the camera status line.
- `e2e/s1-smoke.mjs`: Sprint 1 checks over the local bridge.
- Output page: `window.__shown()` returns the drawn rig state. `&debug` shows link rate, drops and latency.
- E2E: open studio with `transport: 'local'`, output + captions with `?bridge=local` in the same browser context.
