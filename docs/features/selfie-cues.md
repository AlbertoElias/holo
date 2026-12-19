# Feature brief: Live beat, emote & teleprompter cues in mobile selfie (Slice 2C)

**Lead:** Devin  
**Status:** Verifying (Slice 2C built and verified in emulation; device checks pending)  
**Layer:** event (the performer's facial expression pulses are baked into the recorded avatar; the teleprompter/beat card is DOM chrome only, never recorded). See `docs/product/concepts/what-a-hologram-is.md`.

## User outcome

In mobile selfie mode, a creator taps **Cues** to pick a 1-tap beat template (`Intro`, `Demo`, `Story`) or type their own teleprompter lines (one beat per line) and choose auto-advance (`Manual`, `5s`, `8s`). When they hit **Record**, the current beat appears as a clean teleprompter card at the top of the phone screen while a 1-tap live **Emote** strip (`Smile`, `Wow`, `Wink`, `Think`) sits above the dock — tapping an emote triggers a smooth 1.4s facial expression pulse on the avatar that records directly into the take.

## Scope

**Included (Slice 2C, `apps/capture` only):**
- `SelfieEmote` (`'smile' | 'wow' | 'wink' | 'thinking'`) in `apps/capture/src/types/contracts.ts`.
- `FaceDriver.triggerEmote(emote)` with a 1.4s ease-in / hold / ease-out envelope blended cleanly onto the active expression weights (max-blended so live camera tracking and lip-sync keep working underneath) before `rig.apply(...)` and `RecordingSystem`.
- `CaptureUiBridge.triggerEmote(emote)` wired in `createCaptureRuntime.ts`.
- `SelfieCuePanel.tsx`:
  - **Cues** sheet (idle, selfie mode): 3 starter templates (`Intro`, `Demo`, `Story`), editable beat-per-line script persisted in `localStorage`, pace toggle (`Manual` / `5s` / `8s`), and emote test buttons.
  - **LiveCueHud** (recording, selfie mode): top teleprompter card showing active beat + progress (`1/3`) + 1-tap **Next** beat button (and auto-advance on `recordingElapsedMs` when pace is `5s`/`8s`), plus a compact live 1-tap emote strip above the dock.

**Excluded:**
- Stages & lighting moods (Slice 2A, next).
- Desktop, VR, and AR recording HUDs (unchanged).
- Any changes to `apps/viewer-api`, `apps/viewer-web`, or `packages/authoring`.

## Acceptance criteria

- [x] In mobile selfie mode, tapping **Cues** opens the cue sheet with starter templates (`Intro`, `Demo`, `Story`), editable beat lines, pace options (`Manual`, `5s`, `8s`), and emote buttons.
- [x] Triggering an emote (`Smile`, `Wow`, `Wink`, `Think`) smoothly drives the avatar's facial morph targets via `FaceDriver` (visible in `__sampleFace().weights`) and decays cleanly back to the live/liveness face after ~1.4s.
- [x] While recording in selfie mode, the live teleprompter card displays the active beat and advances on tap (**Next**) or automatically on `recordingElapsedMs` when `5s`/`8s` pace is selected.
- [x] While recording in selfie mode, tapping a live emote button triggers the expression pulse into the recorded take without stopping recording.
- [ ] Desktop, VR, and AR flows remain unchanged; `test:xr:face`, `test:xr:ui`, and `verify:hosted` pass.
- [x] Proof video recorded under ignored `output/` showing cue setup, live teleprompter beat advance, live emote pulses during recording, and Post panel ready.

## Failure cases considered

| Failure case | Prevention or evidence |
|---|---|
| Emote overwrites live webcam lip-sync or freezes face after ending | Envelope uses max-blend (`Math.max(base, emote * env)`) and clears automatically once `elapsed >= 1.4s`. |
| Empty script when user clears textarea | Teleprompter card hides cleanly when there are no non-empty lines; live emote strip still works. |
| `localStorage` unavailable in private/sandboxed browser | Storage read/write wrapped in `try/catch` with in-memory fallback. |
| Existing desktop/VR face or UI checks affected | `Cues` dock button and `LiveCueHud` are strictly gated on `selfie` (`touch && isSelfieJourney()`). |

## Ownership

| Role | Owner | Files or modules |
|---|---|---|
| Lead & Implementer | Devin | `apps/capture/src/types/contracts.ts`, `apps/capture/src/face/FaceDriver.ts`, `apps/capture/src/ui/captureUiBridge.ts`, `apps/capture/src/runtime/createCaptureRuntime.ts`, `apps/capture/src/ui/SelfieCuePanel.tsx`, `apps/capture/src/ui/CaptureOverlay.tsx` |

## Test plan and evidence

| Acceptance criterion | Workflow or command | Inspectable artifact/result |
|---|---|---|
| Selfie cues, teleprompter advance, live emotes in `__sampleFace()`, recording | Pixel 7 Playwright proof run (`output/selfie-cues/verify-selfie-cues.ts`) | Pass (`previewWowPeak=0.85`, `beat1 -> beat2`, `liveSmilePeak=0.85`, `postReady=true`, `errors=[]`); proof video in ignored `apps/capture/output/selfie-cues-proof.mp4` |
| Capture unit, face XR, UI XR checks | `pnpm --filter @holoim/capture run test:unit && test:xr:face` | Pass (37 unit tests + `test:xr:face` in 126.4s) |
| Workspace & hosted pre-merge gate | `pnpm run doctor && pnpm run verify:hosted` | pending |

## Physical-device limits

Playwright emulates Pixel 7 touch taps and synthetic camera streams; real-phone readability of the teleprompter while holding/propping the phone at arm's length remains a physical-device check.
