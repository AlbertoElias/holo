# TODOs

Use this for planned work that has not yet been started. Record verified defects in
[`BUGS.md`](BUGS.md), and leave the next-session context in
[`HANDOFF.md`](HANDOFF.md). Once work starts, its feature brief (indexed in
[`docs/features/README.md`](docs/features/README.md)) is the authority; link to
it from the item below instead of duplicating its status here.

## Now

- [x] Finish the CI determinism criteria left open by <!-- T-bd0b8f -->
  [`docs/features/archive/ci-under-5m.md`](docs/features/archive/ci-under-5m.md):
  5 identical `scripts/ci-emulate.sh` runs of the VR, AR and pipeline checks
  (5/5 passes with identical counts, 2026-10-29), and `rayClick` (B-037)
  no longer rides the clock (`clickThresholdMs` lifted).

- [x] Record real Quest hand input for `test:xr:hands` and recalibrate the <!-- T-75f355 -->
  fidelity thresholds against it. Delivered 2026-10-18:
  `apps/capture/fixtures/input-recordings/headset-open-fist-pinch-point-wave-reach.json`
  passes with the wrist-position ceiling recalibrated 2 cm → 4 cm (the tracked
  wrist out-reached the height-fitted arm; fixed 2026-11-17 by a reach stretch,
  gap 4 of `docs/features/archive/natural-avatar-motion.md`) after adding shoulder
  protraction to the arm IK. Owned by
  [`docs/features/archive/hand-tracking-fidelity.md`](docs/features/archive/hand-tracking-fidelity.md).
- [ ] On a physical headset, check only what IWER cannot emulate: real-tracking <!-- T-c32617 -->
  pinch stability (noise, self-occlusion, joint dropouts), Quest browser session
  events (permission prompt, system menu, headset removal or sleep,
  controller↔hand switching), and frame rate, latency, and comfort. IWER
  already covers pinch/release logic, VR enter/exit flows, and retargeting math
  (B-002, B-005 in [`docs/archive/closed-bugs.md`](docs/archive/closed-bugs.md)).
- [x] Make the XR locomotion command report a reliable final completion status and <!-- T-d4565f -->
  clean up all child processes locally. Delivered in
  [`docs/features/archive/reliability-foundation.md`](docs/features/archive/reliability-foundation.md).

## Next

- [ ] A hand that holds a big object with no handle (grip radius 4.8 cm or <!-- T-d6a29e -->
  more): the palm and fingers on the prop's surface at the take and during the
  carry. Two solver rounds failed; the owner queued it as a feature on
  2026-12-09. Owned by
  [`docs/features/big-object-holds.md`](docs/features/big-object-holds.md).
- [ ] VR arms, the gaps left by <!-- T-18dd51 -->
  [`docs/features/archive/vr-arm-natural.md`](docs/features/archive/vr-arm-natural.md):
  a partial `ARM_REACH_ONLY` run judges only its own segments, and the arms
  check measures the clavicle in the chest's frame (2026-11-27,
  [`vr-motion-gaps.md`](docs/features/archive/vr-motion-gaps.md)). Still open:
  with a still head the controller wrist stays 12 cm short on the far forward
  and overhead reaches (the hand 5 cm). A chest lean after the body solve did
  not ship: its bend (12°) brought the controller wrist 1.3 cm closer and the
  hand 1.3 cm, but carried the avatar's eyes 3 cm off the tracked head (the
  height check holds 2 mm) and changed a held prop's throw; a twist about the
  chest → neck axis alone, which keeps the eyes, gains nothing. A lean must
  come from the body solver, bending the spine below the neck while the neck
  stays under the tracked head; a wrist
  behind the back lies outside the recorded arms, where hands put the elbow up
  (swivel 157°) and controllers do not (80°, the more natural pose for a back
  pocket), and both flip twice there, which fails the arms check's flip gate
  on `main` too; the overall clavicle elevation range reads 36° (bar 30); the
  hand-replay swivel bar (0°–70°) may not suit a future take of mostly overhead
  reaches. The owner checks the elbows at rest, on reaches and on a full
  controller reach on a Quest 3.

- [ ] Recorded VR walk, the gaps left by <!-- T-3be7a9 -->
  [`docs/features/archive/vr-recorded-walk.md`](docs/features/archive/vr-recorded-walk.md)
  (see its Deviations). Checked 2026-11-24
  ([`vr-motion-gaps.md`](docs/features/archive/vr-motion-gaps.md)); none is
  closed. The motion-audit harness that measured them is gone, so a gait check
  for the VR walks comes first (a 9 s forward walk read by `measureGait` gives
  the head-walk mid-stance knee 42.1°, as the audit did). Open: the stick-walk
  stance share (0.62 / 0.54 in that reading, against the desktop 0.46; a
  shorter push-off hold or lift ease moves it by 0.01 only, so the cause is the
  lift timing, not the toe pivot); the walk-start, back → stop and crouch →
  crouch-walk transition peaks above the baseline, the house avatar's knee
  swing (16° under its desktop walk), the turn-walk knee (48°) and a
  crouch-walk gait window long enough to measure (all need the audit's walks:
  no check records them now); the head-walk mid-stance knee (42°, limit 40).
  The owner also checks a room-scale walk and a stick walk on a Quest.

- [x] Realistic avatar motion, slice 2 (follow-up to <!-- T-fca791 -->
  [`docs/features/realistic-avatar-motion.md`](docs/features/realistic-avatar-motion.md)):
  directional (back, strafe) and crouch mocap clips with phase-synced blending,
  foot pitch/roll to the slope sampled under heel and toe, pelvis drop to the
  lower foot, and the walk's knee swing (p99 77° against the CMU source's
  57–66°), and an allocation-free `TerrainLegSolver` (it still makes per-frame
  temporaries), and the desktop Idle's upper-body sway (slice 1 keeps the
  desktop body at rest; letting the Idle move the hand and eyes needs the
  desktop reach, carry, set-down and prop placement retuned). Slice 1 replaced
  only Idle and Walk. Shipped 2026-11-23; its owner decisions are listed in the
  brief and confirmed by the owner on 2026-11-27.

- [x] "The way down", version 2 (agent-authored, 2026-11-12): the same <!-- T-305363 -->
  introspection, made to go inside and hit harder. Version 1 (scene
  `introspection`, live as `cmwcte5x20005oeiqsmobz8mf`) reads as a diorama
  seen from outside, with even pacing and a traveller as large in every layer.
  Version 2: the world grows around the feed's target so the viewer descends
  into the man's chest through nested layers (gas inside him, liquid inside
  the gas, the dark at the core); a traveller about 4 cm tall against the 1.8 m
  man, the only light in the dark; a beat sheet with an intensity curve
  approved before building; one heartbeat motif across all layers; the agent
  animates both figures (the user chose this over captured performances).
  First prove the feed's framing survives an animated world scale. Keep its
  moving vertices × frames under the Quick Look extent budget (B-057).
  Lessons go to `docs/product/concepts/agent-authored-holograms.md`.
  Delivered: scene `introspection2` (five passes, draft 12), merged to `main`
  on 2026-11-12; uploaded to production as the agent account after the deploy,
  and again on 2026-11-13 with its Quick Look preview (`cmwee44na0001oeiqq93qtiim`, B-057).
- [x] "The way down", deep zoom (the user's direction on 2026-11-13): you <!-- T-029879 -->
  cannot zoom into version 2's inner layers yourself. Its descent is the 60 s
  animation scaling the world about the man's chest (morph targets, a
  `HologramZoom` node), and the feed's wheel and pinch only move the camera
  between fixed limits (`portalStore.ts` `distanceForZoom`, `MAX_INSIDE_SHARE`
  in `HologramCardCanvas.tsx`). The user chose free deep zoom: every layer
  (the man; the gas in his chest, ×100 smaller; the liquid in a gas knot, ×40;
  the dark with the child, ×40) sits at its real nested size and plays its own
  action all the time. The traveller keeps running the current 60 s loop down
  through the layers and back. The viewer can go into any layer at any moment,
  hear that layer's music, zoom back out, and find the traveller wherever the
  loop has him. Needs a viewer deep-zoom range for pieces that declare their
  nesting (aim point and depth per layer, camera near and far that follow the
  zoom, positional sound scaled to the layer, the dome left behind on the way
  in), with holograms without the declaration unchanged. Also needs a rebuild of `introspection2`
  as an always-running nesting (static per-layer node scales, so the feed's fit
  and float32 precision hold at about 160,000× depth). Overlaps the in-flight
  zoom continuum in [`docs/features/portal-view.md`](docs/features/portal-view.md);
  read it first. Start with a brief (`docs/FEATURE_WORKFLOW.md`); which
  surfaces besides the desktop feed get the deep zoom is the user's call.
  Delivered in [`docs/features/archive/deep-zoom.md`](docs/features/archive/deep-zoom.md),
  merged to `main` on 2026-11-13; the rebuilt piece is live in production as
  hologram `cmwfb17j50001oeirk4r3kjm4` (`usdzStatus` `ready`).
- [x] Tests should not have to sign in (the user's direction on 2026-11-12). <!-- T-078a8e -->
  Delivered 2026-11-12: the e2e API runs with `TEST_OPEN_UPLOADS` (off by
  default and in production; `scripts/test-api.ts` turns it on), which accepts
  an upload without an account, credited to the submitted name with no owner.
  11 specs now upload anonymously. Three keep `signInForUpload`:
  `profiles.pipeline.spec.ts` (owned uploads, owner-only delete) and
  `bubble-capture` / `capture-to-viewer` (they drive the viewer's Upload sheet,
  which shows sign-in until a session exists; opening that gate in the viewer
  would be a product change). `sign-in-email.spec.ts` runs the API with
  `TEST_OPEN_UPLOADS=false` and still proves an anonymous upload gets 401.

- [ ] Record a take inside a scanned place (split capture slice 2, the <!-- T-e5f2df -->
  user's direction on 2026-11-10): capture loads a scan (SPZ or PLY) as the
  take's set, and the place is stored with the hologram through export →
  upload → render (a contract change: `KHR_gaussian_splatting` in the GLB or a
  file it points to). It must work on every capture device: Quest VR, Quest
  passthrough AR, phone AR and the desktop capture page. Open for the brief:
  in AR, whether the scan is lined up with the real room it was taken in or
  replaces the passthrough; how the author brings a scan into capture; scan
  size and frame rate on a phone. Slice 1, the viewer's render end, is in
  [`docs/features/archive/splat-place.md`](docs/features/archive/splat-place.md). Owned by
  [`docs/features/splat-capture.md`](docs/features/splat-capture.md).
- [x] Record a performer in Quest passthrough AR (2026-11-17, gap 5 of <!-- T-bbdd25 -->
  [`docs/features/archive/natural-avatar-motion.md`](docs/features/archive/natural-avatar-motion.md),
  the user's call): a non-handheld AR session now embodies the performer
  exactly as VR does (same body solver, chrome and Record, the set at the
  real floor's origin) and records avatar takes; only a handheld phone is a
  camera author. Split capture's slice 2d, the place in passthrough, is
  unblocked (Q1 of [`docs/features/splat-capture.md`](docs/features/splat-capture.md)).
- [x] Only one `verify:pr` runs at a time across worktrees (user, 2026-11-10; <!-- T-0afa62 -->
  delivered 2026-11-12 on `infra/ci-reliability`). `scripts/verify-lock.ts`
  holds a loopback listener on port 39417 (the kernel frees it however the
  holder dies, so no stale lock to detect); `verify:pr` and
  `scripts/ci-emulate.sh` take it, and a waiter prints the holder's PID,
  branch and worktree. Proved: two worktrees started together, one waited
  205 s and both passed; a holder killed with `kill -9` was taken over in
  5 s and the waiter passed. Moved ports plus `VERIFY_PR_NO_LOCK=1` stay the
  escape hatch.

- [ ] Find an object by asking (PRD-060, built overnight 2026-10-27 on the <!-- T-7a10d3 -->
  user's request; its provisional decisions await their approval): search
  Poly Haven from capture's tray and carry the credit into the take. Owned by
  [`docs/features/object-search.md`](docs/features/object-search.md). Next
  slices: voice input, Poly Pizza (needs its API key), the headset overlay.
- [x] Hand traces (PRD-023, approved 2026-10-28): paused headset takes show <!-- T-9f68a9 -->
  each hand's path from the last 3 s in the feed portal. Delivered
  2026-10-29 in
  [`docs/features/archive/hand-traces.md`](docs/features/archive/hand-traces.md);
  its device checks are in the brief's "Physical-device limits". Slice 2
  (detected demonstration spans) waits on the PRD's recipient trial.
- [x] Author-marked hand traces (PRD-023 v1, approved 2026-11-09): in headset <!-- T-f691da -->
  capture the Halo's Ink toggles a trace, stored as a `recorded` `trace` mark
  (`HOLOIM_meaning` v2) that replays with its original timing; v0's viewer
  Traces control and paused 3 s window are removed. Owned by
  [`docs/features/archive/authored-traces.md`](docs/features/archive/authored-traces.md);
  replace the two v0 test takes on the live feed afterwards.
- [ ] Self-resolving pointing (PRD-022, approved 2026-10-22): highlight what <!-- T-47e35a -->
  the author points at in the feed portal, from headset hands and a desktop
  point action. Owned by
  [`docs/features/self-resolving-pointing.md`](docs/features/self-resolving-pointing.md).
- [ ] Portal view on flat screens: freeze, orbit, zoom continuum, Follow/Free, <!-- T-1b4ec8 -->
  three interaction variants, and a recipient trial. Approved in
  [PRD-002](docs/product/prds/PRD-002-portal-view.md); in flight in
  [`docs/features/portal-view.md`](docs/features/portal-view.md).
- [x] Add realistic walking, crouching, and jumping animations in both XR and <!-- T-c92f1d -->
  desktop 2D, with natural transitions and movement that adapts to walls,
  inclines, and other environment geometry. Delivered in
  [avatar-locomotion.md](docs/features/archive/avatar-locomotion.md).
- [x] Add VR thumbstick locomotion and snap turn to capture. Today VR moves the <!-- T-28a8d7 -->
  avatar only through physical room-scale motion and keyboard/mock input. Move
  the world-locked camera rig with the stick (smooth move relative to head
  yaw, optional snap/smooth turn about the user's head), keep the body solver
  stepping from the resulting root motion, and add a replay check from
  recorded controller input. Builds on
  [`docs/features/archive/room-scale-body-motion.md`](docs/features/archive/room-scale-body-motion.md).
- [x] Clean up expired direct-upload intents and their `incoming/*.glb` objects so abandoned uploads do not leak storage. In flight in [`docs/features/archive/upload-intent-cleanup.md`](docs/features/archive/upload-intent-cleanup.md). <!-- T-391531 -->
- [ ] Direct, preview and revise a performance, on avatars built to express <!-- T-d84d33 -->
  (the user's direction and approval on 2026-11-13, after the agent-authored
  poem "The part I didn't say" played but did not act). An agent directs a
  take as a beat sheet, on the same bones and face channels a phone or
  headset drives; an audition every avatar must pass; a first house avatar
  to replace the stand-in. In progress: slices 0 and 1 (the acting report,
  the audition, beat-sheet direction and its CLI) are on `main`; slice 2,
  the first house base, was gated until 2026-11-17. Re-scoped on 2026-11-14 ("not the best avatar for this hologram,
  but an overall hologram creation system using this hologram as
  reference"): the review loop, defaults every piece inherits, face
  legibility numbers and a second piece authored from a written brief
  (slice 1b, on `main` 2026-11-14: the second piece reads only as
  "watering a plant" after one revision, and its gap log puts props, sets and tool use ahead of the
  house avatar). Decided 2026-11-14: faces carried by body and mouth,
  with a brow bar for any house avatar; props and sets come before slice 2.
  Props, sets and tool use in the beat sheet (slice 1c) on `main`
  2026-11-15; the readers' gaps (phone-card framing, a put's facing, the
  pour over the pot) are in the brief. Life as events (slice 1d) on `main` 2026-11-17: fresh readers call a
  hold facing the viewer alive, two people in profile still mostly frozen.
  The owner watched the before/after video on 2026-11-17: "its a lot
  better" and "theres something in the mouth and eyebrows thats missing,
  but almost there", so that video was not accepted. The owner chose
  decision 6 (A) ("A, mouth now"): life's face (lips part through a sigh,
  press or tug as a weight shift settles, brows flash as a glance returns)
  is on `main` 2026-11-17, visible in the close view, not on the card.
  The owner accepted life on its close-view face video: "Yes, accept"
  (2026-11-17). The profile-hold follow-up stays open.
  The owner lifted the house-avatar hold on 2026-11-17 ("we also need to
  figure out the avatar flow"): slice 2 is now the avatar flow, an 80/20
  of one expressive base read at phone-card size, a trait card, two or
  three finishes and the audition as the bar for any avatar, in
  sub-slices 2a to 2g; approved by the owner on 2026-11-17 ("Approve
  all", open decision 5). 2a (the bar) is built. 2c (the house base) is on
  `main` behind `?avatar=`. Its face is now a stylised one built for big
  eyes (2026-11-18, decided by the agent with the owner away, for the
  owner to review; decision 7), with no spend, and the blind reading passes
  (5, 5, 5 of 7; holding back and looking down still swap). 2c is not
  complete: the audition's turn row (the right arm in the torso, a body
  issue also on the earlier base) still fails, and the motion owner's
  report is pending. 2d (traits) was built on 2026-11-18 with the owner
  away, for review: three builds, loose garments, hair and glasses, the
  dressing package used by `direct.ts`, and the poem pair from cards; every
  trait value passes the audition except the turn row, which the loose
  garments made worse (47 to 52, was 33; the stance fix waits on the motion
  owner, then the garments' side ease). 2f (finishes) was built on
  2026-11-19 with the owner away, for review: ink and light as
  `house:<finish>`, both passing brow contrast and the blind reading by AI
  readers; open: people as readers, Quick Look on a device, and the turn
  row (motion owner).
  Owned by
  [`docs/features/directed-performance.md`](docs/features/directed-performance.md).
- [ ] Make all avatar movement look completely natural, in XR and 2D <!-- T-fa6d82 -->
  ([`docs/features/archive/natural-avatar-motion.md`](docs/features/archive/natural-avatar-motion.md),
  Complete 2026-11-18, meets its metrics on every source and skeleton, so what is left here is the
  look beyond those numbers: the wishlist below). The
  room-scale body solver
  ([`docs/features/archive/room-scale-body-motion.md`](docs/features/archive/room-scale-body-motion.md))
  is correct by its metrics but still reads as robotic. Nail the IK and the
  motion around it:
  - Full-body IK with joint limits and comfort costs (spine, shoulders,
    clavicles, elbows, wrists, knees, ankles) instead of the analytic chains,
    so poses stay anatomical at reach limits; arm IK that places the elbow
    and shoulder shrug from body posture, not a fixed hint.
  - Secondary and overlapping motion: arm swing counter to the legs, hip
    rotation and lateral sway with each step, weight shift onto the stance
    leg, heel-strike/toe-off foot roll on every step, head and torso follow-
    through after turns and stops.
  - Timing: phase-lock steps to the tracked head's bob, vary step length and
    cadence naturally, ease velocity changes so starts and stops are not
    linear ramps.
  - Consider data-driven priors (motion matching or a learned pose prior on
    licensed mocap) for the lower body and posture, with the tracked head
    and hands as hard constraints.
  - Prove it the same way: add naturalness metrics measured against real
    human motion (headset recordings plus reference mocap), such as joint
    angle distributions, arm–leg phase, center-of-mass path, and smoothness,
    and include side-by-side videos with a reference capture.
- [x] Adapt the XR avatar to the person's height, keeping its base grounded and <!-- T-68302a -->
  neutral head/hands aligned with tracked input. Delivered in
  [`docs/features/archive/xr-height-adaptation.md`](docs/features/archive/xr-height-adaptation.md).

- [x] Production persistence: media is on R2 and the current SQLite database <!-- T-dbb402 -->
  is accepted for the long pre-production period; authentication and Postgres
  are not planned work. Decided by the user 2026-10-26.
- [x] Move the generated development SQLite databases out of version control. Local <!-- T-1ce2fa -->
  setup now runs committed Prisma migrations; route tests own temporary database and
  upload fixtures; generated database files are ignored.
- [x] Add isolated API route tests for upload/static serving, pagination, deletion, <!-- T-7b70ce -->
  and USDZ-conversion failure handling.
- [ ] Expand contract-focused tests for `xr-ui-core` and capture orchestration <!-- T-79a69b -->
  only — the durable public behavior and state-transition contracts that survive
  a UI/interaction redesign. Run them in the appropriate `verify:agent` or
  `verify:pr` tier. Tests for `ui-dom`, `xr-ui-r3f`, and `xr-ui-three` are
  deferred to the redesign item below, which owns their new contracts.
- [x] Redesign all UI (2D and 3D) and interaction systems (2D and XR) in a <!-- T-5a7209 -->
  dedicated session with its own feature brief. That brief owns: the new
  contract tests for `ui-dom`, `xr-ui-r3f`, and `xr-ui-three` (currently
  `--passWithNoTests`), written against the redesigned contracts rather than
  the current single-file APIs; and the port of the capture XR check scripts
  (`.mjs`, ~880 lines plus `scripts/lib/`) to TypeScript scenario groups,
  since the scripts drive the app through the interaction hooks the redesign
  will change. Preserve the `xr-ui-core` state contracts and the IWER
  behavior checks (`test:xr:*`) across the redesign. Design it through
  `docs/product/concepts/what-a-hologram-is.md`: include the portal viewer
  and Follow/Free, and start marks with "this/here" links read from pointing.
  Brief: [`docs/features/ui-redesign.md`](docs/features/ui-redesign.md).
  Shipped 2026-10-26; its Android and Quest device checks are Unverified
  (the brief's "Physical-device limits").
- [ ] Add a VR viewing mode to `apps/viewer-web`: holograms on their stages <!-- T-a4f65a -->
  in the blue-hour room, lit by their own gold light (styleguide 9.1), using
  the redesign's components. Split out of the UI redesign brief on
  2026-10-24 as a separate feature; it needs its own brief.

- [x] Support the standard avatar formats, not one hardcoded skeleton. Slice 1 <!-- T-1f728c -->
  delivered 2026-10-27 in
  [`docs/features/archive/avatar-formats.md`](docs/features/archive/avatar-formats.md);
  locomotion retargeting is the next item. Before it, the
  rig found bones by exact names in about five places
  (`AvatarRig.ts`, `VrBodySolver.ts`, `BodyTracking.ts`), matching the shipped
  Ready Player Me export (`LeftArm`, `LeftHandIndex1`); a raw Mixamo download
  (`mixamorigLeftArm`) loses arms, hands, and fingers silently. Ready Player Me
  has shut down, so treat its export as a legacy asset, not a target.
  - One canonical humanoid bone resolver that maps any skeleton to a single
    internal bone set; replace every hardcoded lookup with it.
  - Per-standard maps: Mixamo, VRM 0.x and 1.0 (read the `VRM`/`VRMC_vrm`
    humanoid extension; handle 0.x axis flip), Unity Humanoid, Unreal
    (UE4/UE5 mannequin), Meta Oculus/Movement SDK, Apple (ARKit body skeleton
    and RealityKit/USDZ), and OpenXR `XR_FB_body_tracking`. Track any
    ratified Khronos, OMI, or Metaverse Standards Forum avatar work.
  - Bind-pose normalization (T-pose vs A-pose, bone axes) so retargeting does
    not assume the shipped rig's rest pose.
  - Prove it end to end: one fixture avatar per standard through the replay
    harness, checking hand fidelity and export → upload → render.
- [x] Retarget the locomotion clips (Idle, Walk, Jump, Fall) onto avatars that <!-- T-0b6e5b -->
  lack their own, with the per-bone T-pose correction that needs: slice 2 of
  [`docs/features/archive/avatar-formats.md`](docs/features/archive/avatar-formats.md).
  Delivered 2026-11-10 in
  [`docs/features/archive/locomotion-retarget.md`](docs/features/archive/locomotion-retarget.md).
- [x] Face and expressions on avatars, as the foundation for phone-driven <!-- T-37d544 -->
  avatars. Delivered 2026-10-24 in
  [`docs/features/archive/avatar-face.md`](docs/features/archive/avatar-face.md); device validation is listed in `HANDOFF.md`. Define one canonical expression set and map
  it to VRM expressions, Apple ARKit's 52 blendshapes, Meta's face blendshapes
  and visemes, and Unity/Unreal facial rigs; include gaze and eyelids. Shares
  its avatar format work with the item above, and its product question with
  [PRD-008](docs/product/prds/PRD-008-hybrid-embodiment.md) and
  [PRD-046](docs/product/prds/PRD-046-lifelike-presence.md).
- [ ] Capture yourself with a phone while your body controls an avatar: the phone <!-- T-eb76cd -->
  camera tracks the face and expression (ARKit blendshapes on iPhone, an
  equivalent on Android) and drives the avatar's face, while headset or body
  tracking drives the rest. Needs a PRD first
  ([IDEA-078](docs/product/IDEAS.md)); depends on the two items above.

- [x] Replay the implicit state machines `/find-implicit-state-machines` <!-- T-da2f66 -->
  found but did not yet model (2026-11-12). Each is a hypothesis from a
  read of the code, not a verified defect: model it, replay the bug path
  against the real code, and record a defect in [`BUGS.md`](BUGS.md) only
  when every step can happen. One session per machine, ranked by user harm:
  1. Done (2026-11-12): capture take lifecycle, B-049 in
     [`docs/archive/closed-bugs.md`](docs/archive/closed-bugs.md). Two of three
     suspected defects reproduced and are fixed; the third did not.
  2. Done (2026-11-12): default AR shell anchor adoption, fixed with the
     fallback shell under B-048.
  3. Done (2026-11-12): place gate, B-053. Neither suspect reproduced as
     framed (a late scan never shows; the gate's `timeout` is never
     overwritten). The replay found the real defect: a card that becomes
     first after its dome is fitted took the place late. Fixed on `main`; B-053
     is closed (green hosted CI, all three deploys).
  4. Done (2026-11-12): portal tilt permission, B-056. All three orders
     reproduced under a held `requestPermission` shim (answer after the card was
     left, denial after leaving, older denial after a newer grant) and are fixed
     with a request epoch in the portal store; unmount while pending is not
     observable.
  5. Done (2026-11-12): upload panel, B-058. The suspected picker race did not
     reproduce (the picker, name, switch and drops are shut mid-upload). The replay
     found a real one: closing the sheet mid-upload and reopening it gave a live
     panel that could start a second upload; fixed by passing the feed's
     "uploading" status to the panel.
  6. Done (2026-11-12): XR session mode, `xrEntry.ts`. Did not reproduce, no
     defect recorded. `requestedMode` does go stale (a refused request leaves
     it set) but it is read only when the session reports no
     `environmentBlendMode`, which the WebXR spec requires and every browser
     and IWER supply. With IWER's real blend mode, four held-answer replays
     (AR refused then a browser-offered VR session, an offer while an AR request
     waits, a second press while one is pending, VR refused then AR granted)
     all kept the dock's mode equal to the live session. Only a shim that hides
     the blend mode shows `ar` over a VR session. The code comment that claimed
     the request counts only while pending was corrected; the replay was not
     kept (nothing to regress). Evidence in the shared notes folder.
  7. Done (2026-11-12): mic permission, B-059. B-049 had already made one UI
     writer; two answer orders still reproduced under held `getUserMedia`
     answers (a take's refusal then the older probe's grant; a take's grant and
     stop then the older probe's refusal) and are fixed by numbering each
     request and dropping an answer older than one already heard. The union
     mismatch (`unsupported`) is naming only: the shared type had no reader and
     was deleted.
  8. Voice input, `apps/capture/src/objects/voiceInput.ts`: Done
     (2026-11-13), B-062. A refused recognition on a page with no
     `getUserMedia` left Find on "Stop listening"; `startRecorder` now sets the
     state idle (replay `desktop-voice-orders` in `test:xr:summon`). A result
     after `abort()` is spec-forbidden, and a late transcript or
     `getUserMedia` answer after cancel is already dropped (abort signal,
     generation), so none of those is a defect.
     Locomotion (capture's VR thumbsticks, `VrLocomotionSystem`): Done
     (2026-11-13), B-064 closed. A stick held while its controller went away
     (or hands took over, or the session ended) kept the avatar walking by
     itself; fixed, check `loco-states`. Not covered: the viewer's VR gallery
     locomotion (the IWSDK locomotor, no app-owned mode state) and a physical
     headset.
     Desktop reach (`DesktopReach` with `ObjectInteraction.updateDesktop`, input
     in `InputController`): Done (2026-11-13), B-065. The statechart skill is
     user-invoked only, so the machine was read from the code instead. The
     input-end orderings do not reproduce: blur, a hidden tab, a lost pointer
     lock and a take start or stop with the button down, and V and F during a
     reach, all end as the semantics say (replay `desktop-reach-interruptions`
     in `test:xr:object`). Entering AR while a prop was carried froze the hold in
     the air (`ObjectSystem` returned early for the spectator frame); the AR
     frame now lets the hold go and steps physics. Not covered: the pointing
     machine (its own checks), the viewer's reach row and a physical headset.
     Held modes (`packages/xr-ui-core/src/heldMode.ts`,
     `apps/capture/src/xr/HeadsetHolds.ts`, the phone's `TouchInput`): Done
     (2026-11-13), B-066. The statechart skill is user-invoked only, so the
     machine was read from the code. A mark that ends early (the take
     stops, the hand or controller leaves) kept its source in `swallow`, and
     only the release of that source clears it, which a pinch never sends: the
     holding hand's ray selects stayed eaten until the next mark. Reproduced
     in three orders and fixed (check `held-states`). The overlap, stale-mode
     and missed-end suspects on the touch hold, the desktop point holds and
     the Halo did not reproduce. Not covered: a physical headset.
  Result: eight machines replayed; defects found in 1 (B-049), 2 (B-048),
  3 (B-053), 4 (B-056), 5 (B-058), 7 (B-059) and 8 (voice B-062, locomotion
  B-064, desktop reach B-065, held modes B-066); 6 (XR session mode) did not
  reproduce.
  The skill and its rules live in
  [`.agents/skills/find-implicit-state-machines/SKILL.md`](.agents/skills/find-implicit-state-machines/SKILL.md).

Ambition review (2026-11-16). The owner is the only user, so these favour a
capture "wow" over measurement. Each item is its own project in its own
session, not a child of the review.

- [ ] Set latency targets for the moments that make a hologram feel instant <!-- T-6d8aa4 -->
  and hold them with lean, measured checks: a shared hologram playable on a
  throttled 4G phone within 1 s of opening the link; take ends → share link
  ready; GLB → USDZ ready for Quick Look. Measure today's numbers first
  (the API cold start is already down from about 17 s to 4 s), then pick
  targets with the owner, then close the biggest gap. One check per
  target, no broad performance suite.
- [ ] Study how professionals capture each purpose a hologram can serve <!-- T-b15cdc -->
  (holograms are a general communication channel: a message, a memory, a
  performance, a demonstration, a place) and borrow their methods. Examples:
  how mocap stages, documentary crews, sports broadcasters, theatre and
  volumetric studios frame, light, block and direct a take. Output: a short
  concept doc in `docs/product/concepts/` that turns each borrowed method into
  a ranked list of capture changes, the first of which is shipped.
- [ ] Agent-authored holograms that tell a story (the owner's verdict on <!-- T-56b978 -->
  2026-11-20, after slice 7 of `docs/features/directed-performance.md`: "none
  are good enough… theres no context… the loaf just appears. there's no slip…
  there's storytelling missing here"). Every slice 7 piece passed the build
  bars but none told a story. Needed: a setup a viewer gets without words (who
  the person is and where), an event that happens (an object that falls, tips
  or is dropped; a prop that comes from somewhere), then the reaction; arms
  that handle things like a person; and a skill that asks the agent for a
  story before beats. Judge it with a blind viewer on setup, event and
  reaction. Gaps and causes: the owner's verdict under "Slice 7 evidence".
- [ ] Agent-authored showcase holograms through the real pipeline: use the <!-- T-32ce24 -->
  Blender MCP to author a few short, deliberately "wow" holograms aimed at
  different purposes, and send each through capture export → upload → render
  (feed, AR, Quick Look) as the agent account. Each one is a stress test of the
  pipeline and a target for what captured takes should reach. Lessons go to
  `docs/product/concepts/agent-authored-holograms.md`.

## Later

- [ ] Capture drops scene triangles the hologram never shows: geometry <!-- T-258218 -->
  hidden below the ground's top surface and outside the bubble, at export.
  Parked (user, 2026-10-29): on `scene.glb` it saves at most ~13% of the
  set's triangles and under 0.3% of the file, and the buried pass would
  change what the cut edge and Quick Look show. Revisit only if sets grow
  large enough to matter. Measurements, review and code (branch
  `feature/export-trim-hidden`) in
  [`docs/features/archive/export-trim-hidden.md`](docs/features/archive/export-trim-hidden.md).
- [x] Dismiss a placed object and remove a tray item (raised building the <!-- T-47328c -->
  tray everywhere, 2026-10-28). Nothing clears between takes now, so a
  carried object stays in every later take and the tray only grows to its
  five slots; the author needs a way to take one out of the scene or the
  tray. See [`docs/features/archive/tray-everywhere.md`](docs/features/archive/tray-everywhere.md); brief [`docs/features/archive/tray-remove.md`](docs/features/archive/tray-remove.md).
- [x] Typecheck the viewer's e2e specs. `@holoim/web`'s `typecheck` covers <!-- T-5b91d1 -->
  `tsconfig.app.json` (src, functions, configs) only, so a spec's missing
  import shows only when Playwright runs it (found in the slice 0 review,
  2026-10-26, on `feature/xr-shared-screen-input`). A probe
  `tsconfig.e2e.json` (extending `tsconfig.app.json`, `types: ["node"]`,
  `allowImportingTsExtensions`, including `e2e` and `playwright.config.ts`)
  reports 12 errors in seven specs: `exactOptionalPropertyTypes` in
  `bootstrap.ts`, `portal-helpers.ts`, `xr-viewer.spec.ts`; in-page imports of
  `/node_modules/.vite/deps/three.js` in `ar-bubble.spec.ts` and
  `redesign.spec.ts`; `never`/`HTMLElement | SVGElement` narrowing in
  `xr-viewer.spec.ts` and `portal.spec.ts`; and `import.meta.env` in capture
  sources the pipeline specs import. Done: `apps/viewer-web/tsconfig.e2e.json`
  is part of `typecheck`, and the errors are fixed (the in-page `three.js`
  imports no longer exist).

- [x] Evaluate IWSDK-native ECS. Capture now runs on IWSDK World with ordered <!-- T-00bbf3 -->
  ECS systems, keeping Rapier and its algorithms
  ([brief](docs/features/archive/iwsdk-runtime-refactor.md)). Native scene composition
  remains unused until a concrete authoring workflow requires it.
- [x] Evaluate MetaVR as an explicit opt-in for physical Quest automation after <!-- T-d3cb55 -->
  reviewing its device access, native dependencies, and install-script requirements.
  Set up as the opt-in `metavr` MCP server in
  [`docs/features/archive/metavr-setup.md`](docs/features/archive/metavr-setup.md); host install
  and the one-time on-headset USB-debugging accept remain operator steps.
- [x] Migrate the capture TypeScript config to the shared config chain and run <!-- T-0f740b -->
  the whole workspace on stable TypeScript 7. The stated blocker was stale:
  `tsgo` resolves package `extends`; the real fixes were dropping `baseUrl`
  (removed in TypeScript 7) and declaring `@holoim/config-ts` in capture.
  Delivered in
  [`docs/features/archive/tsgo-typescript7-migration.md`](docs/features/archive/tsgo-typescript7-migration.md):
  catalog `typescript@^7.0.2` everywhere, `typescript-eslint` 8.71.2 bridged
  on the `@typescript/typescript6` sidecar until it supports the TS7 API.
  The sidecar and `typescript-eslint` left on 2026-11-24, when lint moved to
  Oxlint ([brief](docs/features/archive/oxlint-tsgo.md)).
- [x] Decide whether the capture app needs a user-visible AR recenter control for <!-- T-dc56b7 -->
  device-specific placement recovery. Delivered as a "Recenter AR" overlay
  button shown only in AR mode in
  [`docs/features/archive/ar-recenter-control.md`](docs/features/archive/ar-recenter-control.md).
- [x] AR recording (phone as a camera-only author): on `main` since <!-- T-7110d6 -->
  2026-10-27, brief
  [`docs/features/archive/ar-recording.md`](docs/features/archive/ar-recording.md);
  its device checks are listed in `HANDOFF.md` under "Unverified / device-only".
- [ ] AR recording follow-ups, waiting on the user: whether capture should <!-- T-818a20 -->
  skip the microphone request at AR entry on a headset (today every AR entry
  asks, and a Quest in passthrough releases it once the session is not
  handheld), and whether the phone's ink line should be wider (the
  cross-vendor review suggested a 1.5 px stroke; it is faint in the proof video).
- [ ] The Halo in phone AR capture (stop, undo and redo of a held mark there), <!-- T-fabd06 -->
  after AR recording lands: cut from
  [`docs/features/archive/ar-recording.md`](docs/features/archive/ar-recording.md) by its
  design review on 2026-10-25; the idiom is the phone's (press and hold the
  dock's Halo glyph, drag) through the shared screen-input bridge.
- [ ] Props in AR capture, with real-floor and WebXR `plane-detection` <!-- T-ef625c -->
  colliders: cut from
  [`docs/features/archive/object-physics.md`](docs/features/archive/object-physics.md) by its
  design review on 2026-10-27, because a phone AR camera take never handles
  props (a headset in passthrough is a performer since 2026-11-17, but props
  there are unverified against the real floor). Start once AR recording
  carries objects.
- [ ] Select one `IDEA-###` from [`docs/product/IDEAS.md`](docs/product/IDEAS.md) for a bounded PRD; <!-- T-badb74 -->
  do not begin implementation until the user outcome
  and success signal are explicit. The lens points to IDEA-045 (portal view)
  or IDEA-032 (self-resolving pointing) first; PRD-001 is parked.

## Maintenance

- Check off finished items in the same change that implements them.
- Add newly discovered, reproducible defects to `BUGS.md`; do not add speculative
  risks as bugs.
- Before pausing work, refresh `HANDOFF.md` with only the exact next action and
  the validation that remains; keep feature status in its brief.
