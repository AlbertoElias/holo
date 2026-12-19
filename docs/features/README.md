# Feature Briefs

Index of feature briefs. The brief is the single authority for a feature while
it is in flight: scope, acceptance criteria, and evidence live there, not in
`TODOS.md` or `HANDOFF.md`. Create one from
[`../templates/FEATURE_BRIEF.md`](../templates/FEATURE_BRIEF.md) and follow
[`../FEATURE_WORKFLOW.md`](../FEATURE_WORKFLOW.md).

| Feature | Status | Brief |
| --- | --- | --- |
| Live beat, emote & teleprompter cues in mobile selfie (Option 2, Slice 2C) | Verifying | [selfie-cues.md](selfie-cues.md) |
| verify:pr runs side by side (check slots, a port block for each slot) | Delivered 2026-12-09 | [verify-slots.md](archive/verify-slots.md) |
| A hand that holds a big object with no handle (take goal on the prop's surface, thumb spread, a palm measure with the thumb base and knuckle pads) | Proposed; in the queue; design review not done | [big-object-holds.md](big-object-holds.md) |
| One contact idea and a pose look (trial: an AI author writes who touches what, with no distances or angles) | Closed 2026-12-09: pose look on `main` (03348265595f); contact stopped, the big-object hold moved to its own brief | [contact-and-pose-look.md](contact-and-pose-look.md) |
| AI prompt to hologram on mobile (BYOK + cheap LLM, Kokoro voice, private preview → revise → Post) | Delivered 2026-11-27 | [prompt-to-hologram.md](prompt-to-hologram.md) |
| 1-tap prop staging in mobile selfie (Option 2, Slice 2B) | Verifying | [selfie-prop-staging.md](selfie-prop-staging.md) |
| Live face and gestures in mobile selfie (Option 2, Slice 1) | Implementing | [selfie-gestures.md](selfie-gestures.md) |
| Lint with Oxlint and typecheck with the stable native `tsc` in every package (same rules on the same files; lint 6 to 8 times faster) | Delivered 2026-11-26 | [oxlint-tsgo.md](archive/oxlint-tsgo.md) |
| A hosted pre-merge gate: `pnpm run verify:hosted` runs the hosted test jobs on the branch merged with `origin/main`, and `main` skips the suites it passed | Complete | [hosted-branch-gate.md](archive/hosted-branch-gate.md) |
| VR motion gaps: a smooth pelvis at landings (B-087); a chest lean on far reaches tried and left out | Delivered 2026-11-27; both values owner-confirmed 2026-11-27; Quest check open | [vr-motion-gaps.md](archive/vr-motion-gaps.md) |
| verify:pr skips checks whose inputs already passed (result cache, one pass per spec file) | Delivered 2026-11-24 | [verify-result-cache.md](archive/verify-result-cache.md) |
| The mouth from the microphone in a headset (jaw and lips follow the voice when no face tracking is there) | Delivered 2026-11-24; Quest check open | [mic-mouth.md](archive/mic-mouth.md) |
| Direct, preview and revise a performance (one cast, three drivers) | In progress: slices 0, 1, 1b, 1c and 1d on `main` (1d on 2026-11-17: life as events, alive facing the viewer, still mostly frozen in profile; the owner on the video, 2026-11-17: "its a lot better" and "theres something in the mouth and eyebrows thats missing, but almost there"; the owner chose decision 6 (A), life's face (mouth and brows on life's events) was built, and the owner accepted life on its video, "Yes, accept", 2026-11-17; the profile-hold follow-up stays open; slice 1e, 2026-11-18: gestures and states by name, and attending life makes the profile hold read as alive, 2 of 3 readers; nod, head shake, rub and concerned do not read in stills); slice 1f, 2026-11-18: change in the world (a pour with a wet patch, bursts and drifts, objects that change and stay changed), watering reads as poured and revived for 3 of 3 readers; slice 1g, 2026-11-18: a wider, paler stream (1 of 3 readers see it unqualified at card size, bar 2 of 3 not met; contrast is the next lever); the owner lifted the house-avatar hold on 2026-11-17, and slice 2 is now the avatar flow (one expressive base, a trait card, finishes, the audition bar in numbers), approved 2026-11-17 (open decision 5); 2a (the audition bar) built; 2c (the house base) on `main` behind `?avatar=`: a stylised face built for big eyes (decided by the agent on 2026-11-18 with the owner away, for review; decision 7) passes the blind reading (5, 5, 5 of 7), but 2c is not complete: the audition's turn row (a body issue, also on the earlier base) fails and the motion owner's report is pending; 2d (traits) built 2026-11-18 with the owner away: the avatar-look package, three builds, loose garments, hair and glasses, every trait value auditioned (only the turn row fails, worse than before: 47 to 52 against 33, the loose garments adding to the stance issue), the blind reading with hair and glasses 5, 5, 5, and the poem pair from cards in a take that carries its looks; 2c2 (the base fitted to the sheets) on `main`; 2f (finishes) built 2026-11-19 with the owner away, for review: ink (flat colour and an outline) and light (lit from within), every trait sample passing except the same turn row, brow contrast 0.42 and 0.60, the blind reading by AI readers 5, 5, 5 (ink) and 7, 5, 5 (light), Quick Look conversion passing | [directed-performance.md](directed-performance.md) |
| Sound, voice and captions in a piece (a spoken line with lips, effects, music, captions) | In progress: slice 1a built (2026-11-18); the owner accepted all eight decisions (2026-11-19); slice 3 (captions) on `main` 2026-11-19: the muted card and WebXR show them, none in Quick Look, six choices by the agent for the owner's review; 1b and 4 to 6 next | [sound-voice-captions.md](sound-voice-captions.md) |
| Natural VR arms from recorded motion (B-073..B-075: elbows, clavicle, long reaches) | Delivered 2026-11-20; Quest check open | [vr-arm-natural.md](archive/vr-arm-natural.md) |
| The recorded walk in real VR (stick and head walks step on the avatar's own walk) | Delivered 2026-11-20 with deviations (stance share, three seams, house-avatar knee); Quest check open | [vr-recorded-walk.md](archive/vr-recorded-walk.md) |
| Your look, on a phone (slice 2e, phone part): pick the house avatar's look in capture, record and post it | Built and verified in emulation, on `main`: the phone slice with the picture picker and the headset slice (2026-11-20). Open: a Quest check of the mirror under multiview, which only the owner can do | [your-look.md](your-look.md) |
| A hologram of yourself from a phone in under 2 minutes | Slices 1 and 2 on `main` (2026-11-13); device checks pending | [phone-capture.md](phone-capture.md) |
| A scanned place around a take (split capture, first attempt) | Complete | [splat-place.md](archive/splat-place.md) |
| Record a take inside a scanned place (split capture, slice 2) | 2a on `main` (2026-11-11); 2b, 2c not started | [splat-capture.md](splat-capture.md) |
| Positional audio in holograms | Complete | [positional-audio.md](archive/positional-audio.md) |
| Author-marked hand traces (PRD-023 v1) | Complete | [authored-traces.md](archive/authored-traces.md) |
| Hand traces (PRD-023 v0) | Complete | [hand-traces.md](archive/hand-traces.md) |
| Standard avatar formats (slice 1) | Complete | [avatar-formats.md](archive/avatar-formats.md) |
| Shared XR interface and viewer VR/AR | Complete | [viewer-xr-interface.md](archive/viewer-xr-interface.md) |
| Creator accounts (IDEA-052) | Complete | [creator-accounts.md](archive/creator-accounts.md) |
| Creator pages, shareable holograms, search | Complete | [profiles-and-share.md](archive/profiles-and-share.md) |
| Find an object by asking (PRD-060) | Delivered; device checks open | [object-search.md](object-search.md) |
| Commit to deploy in under five minutes | Complete | [ci-under-5m.md](archive/ci-under-5m.md) |
| Snappy feed first load | Shipped | [snappy-feed-first-load.md](snappy-feed-first-load.md) |
| Redesign UI and interaction across capture and viewer | Shipped; Android and Quest checks Unverified | [ui-redesign.md](ui-redesign.md) |
| AR recording (the phone as a camera-only author) | Complete | [ar-recording.md](archive/ar-recording.md) |
| Summon and place while speaking | Complete | [summon-and-place.md](archive/summon-and-place.md) |
| Explain with an object | Complete | [explain-with-an-object.md](archive/explain-with-an-object.md) |
| Grab, place and throw objects with physics | Complete | [object-physics.md](archive/object-physics.md) |
| Props collide with the avatar | Complete | [avatar-prop-physics.md](archive/avatar-prop-physics.md) |
| Resize and move props on every device | Complete | [object-resize-and-move.md](archive/object-resize-and-move.md) |
| The tray on every device | Complete | [tray-everywhere.md](archive/tray-everywhere.md) |
| Portal view on flat screens | Implementing | [portal-view.md](portal-view.md) |
| Realistic avatar motion (mocap clips + IK) | Slices 1 and 2 delivered (mocap idle, walk, back, strafe and crouch clips; terrain IK and slope feet); owner decisions and the Quest check pending | [realistic-avatar-motion.md](realistic-avatar-motion.md) |
| A far object on the feed card (review-pack framing fixed; cap decision) | Approved 2026-11-17: B, a 75 % performer floor; review-tool fix merged, the floor not built | [card-framing-objects.md](card-framing-objects.md) |
| Deep zoom into nested holograms ("The way down") | Complete | [deep-zoom.md](archive/deep-zoom.md) |
| Simpler viewer chrome (control row, corner, settings) | Complete | [viewer-chrome.md](archive/viewer-chrome.md) |
| Agent upload token (standing showcase uploads) | Complete | [agent-upload-token.md](archive/agent-upload-token.md) |
| Richer holograms (raise the size budgets) | Delivered (2026-11-12); device checks and the KTX2 fallback decision open | [hologram-budgets.md](hologram-budgets.md) |
| Face and expressions on avatars | Complete | [avatar-face.md](archive/avatar-face.md) |
| Expired upload-intent cleanup | Complete | [upload-intent-cleanup.md](archive/upload-intent-cleanup.md) |
| Self-resolving pointing | Verifying | [self-resolving-pointing.md](self-resolving-pointing.md) |
| VR thumbstick locomotion and snap turn | Complete | [vr-thumbstick-locomotion.md](archive/vr-thumbstick-locomotion.md) |
| Natural full-body motion from room-scale movement | Complete (folded into the natural-motion umbrella) | [room-scale-body-motion.md](archive/room-scale-body-motion.md) |
| The avatar moves naturally, whatever drives it (umbrella) | Complete (2026-11-18); camera aim accepted rough, physical-device checks open | [natural-avatar-motion.md](archive/natural-avatar-motion.md) |
| Native IWSDK capture runtime refactor | Complete | [archive/iwsdk-runtime-refactor.md](archive/iwsdk-runtime-refactor.md) |
| IWSDK runtime prototype (evaluation spike) | Complete | [archive/iwsdk-runtime-prototype.md](archive/iwsdk-runtime-prototype.md) |
| Atlas visual narrative | Complete | [atlas-narrative.md](atlas-narrative.md) |
| Knowledge Atlas | Complete | [archive/knowledge-atlas.md](archive/knowledge-atlas.md) |
| Locomotion clips on every avatar (avatar formats slice 2) | Complete | [archive/locomotion-retarget.md](archive/locomotion-retarget.md) |
| Natural locomotion and terrain response | Complete | [archive/avatar-locomotion.md](archive/avatar-locomotion.md) |
| Bubble rendering across feed and XR | Complete | [archive/bubble-rendering.md](archive/bubble-rendering.md) |
| The cloche's rim follows the ground | Complete | [archive/cloche-rim-follows-ground.md](archive/cloche-rim-follows-ground.md) |
| Capture drops set triangles the hologram never shows | Parked | [export-trim-hidden.md](archive/export-trim-hidden.md) |
| Animated Quick Look phone demo | Complete | [archive/quicklook-phone-demo.md](archive/quicklook-phone-demo.md) |
| XR height refit and visual evidence | Complete | [archive/xr-height-refit.md](archive/xr-height-refit.md) |
| XR avatar height adaptation | Complete | [archive/xr-height-adaptation.md](archive/xr-height-adaptation.md) |
| Hand-tracking fidelity from real headset input | Complete (folded into the natural-motion umbrella) | [hand-tracking-fidelity.md](archive/hand-tracking-fidelity.md) |
| Capture AR recenter control | Complete | [archive/ar-recenter-control.md](archive/ar-recenter-control.md) |
| MetaVR setup for physical Quest automation | Complete | [archive/metavr-setup.md](archive/metavr-setup.md) |
| Live deployment (Fly + R2 + async USDZ) | Verifying | [live-deployment.md](live-deployment.md) |
| Migrate workspace typechecking to tsgo / TypeScript 7 | Complete | [archive/tsgo-typescript7-migration.md](archive/tsgo-typescript7-migration.md) |
| Put an object back and remove a tray item | Complete | [archive/tray-remove.md](archive/tray-remove.md) |
| Undo and redo for every authoring action | Complete | [archive/undo-redo.md](archive/undo-redo.md) |
| Deterministic, lean CI | Complete | [archive/deterministic-lean-ci.md](archive/deterministic-lean-ci.md) |
| Development reliability foundation | Complete | [archive/reliability-foundation.md](archive/reliability-foundation.md) |

## Rules

- Add a row when a brief is created; update only the status column as it moves.
- On completion, set the brief status to Complete and move it to `archive/`.
- Link the brief from the `TODOS.md` item it implements, when one exists.
