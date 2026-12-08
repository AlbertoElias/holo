# Closed Bugs (archive)

Closed entries moved from `BUGS.md` so the live tracker stays scannable.
`BUGS.md` remains the authority for open, verified defects.

### B-070 — Quick Look check: CPU budget fires after a successful conversion

- **Area:** apps/viewer-api/tools (`glb_to_usdz.py` budget timer and CLI exit)
- **Severity:** P2 (macOS only: the check before USDZ-tool changes, and the pipeline specs, failed sound changes)
- **Observed:** 2026-11-18 (2 runs of `check_usdz_tools.sh`), 2026-11-26 (2 of 4 `verify:pr` runs, 1 of 4 conversions
  by hand) and 2026-12-07 (`place-capture.pipeline.spec.ts:617`, 1 of 3 runs and one full `verify:pr`). Each log has
  "Successfully converted …", then "Quick Look conversion used more than its 100-second CPU budget", after about 5 s
  of CPU. Any Mac, loaded or not; the rate changed from about 1 in 3 to 0 in 70 with the machine's state.
- **Cause (measured 2026-12-07, macOS 27.2.1, M1 Max):** the macOS kernel sends false `SIGPROF` signals to a process
  with more than one thread when it arms or clears `ITIMER_PROF`, also after the clear returns. The converter's
  handler failed the conversion on each `SIGPROF`. It has 13 OS threads when it clears the timer after "Successfully
  converted", so the false signal came in the `finally` block. After the handler went back to the default action, a
  false signal killed the process (exit 155).
  - `race.py` (8 busy threads; arm 100 s, spend 1 ms, clear): 16 false signals in 20,000 cycles, at most 0.042 s of
    CPU after the arm. 0 with no worker threads, 0 with no timer armed. 3 in 15,000 came in the 1 ms after the clear.
  - Linux (`node:24-bookworm`, linux/amd64): 0 in 20,000 cycles with and without workers. Production does not get them.
  - Not the cause: child processes (the timer counted 0.001 s while a child spent 3 s), CPU time that goes back
    (none in 15 million reads), or a timer that counts too fast (0.02 to 0.07 s less than `getrusage` in 30 runs).
  - At exit, CPython sets each signal with a Python handler back to the default action before it unloads numpy and
    USD. A child that sent `SIGPROF` in a loop killed a process at that point in 20 of 20 runs, and in 0 of 20 with
    `os._exit`.
  - Probe scripts and results: the ignored `output/b070/` of the fix worktree (not kept).
- **Fix:** a `SIGPROF` only makes the handler read the process's own CPU time since the arm (`getrusage`, all
  threads, not children, as `ITIMER_PROF` counts). It fails the conversion when that time reaches the budget, and
  otherwise sets the timer again for what is left (at least 0.01 s). After the conversion the handler does nothing,
  and it stays installed unless the caller had its own. The CLI flushes stdout and stderr and ends with `os._exit`,
  so finalization cannot set the default action back. The budget (100 s), the wall limit (900 s), both messages
  and the ffmpeg process-group kill do not change.
- **Proof (macOS unless noted):**
  - The real `convert_glb_to_usdz` timers, 1 ms body, 8 busy threads: old 22 false budget errors in 45,000 calls;
    new 0 in 40,000, exit 0, nothing on stderr.
  - The CLI on the walk take, `SIGPROF` sent in a tight loop from 2 s after start: old fails at 2 s with the budget
    message and exits 155 (3 of 3); with only the handler fix, the USDZ is written and the process exits 155 at
    finalization (3 of 3); fixed, exit 0 with the same USDZ contents (3 of 3; same members and CRCs as old
    without signals).
  - A real over-budget conversion (budget set to 2 s in the test process only): fails at 2.006 s of CPU with the
    budget message and no USDZ, also with a false `SIGPROF` every 0.2 s. On Linux (the API image's base, amd64):
    old 2.105 s, new 2.028 s; with the 100 s budget both convert.
  - `check_usdz_tools.sh` on the walk take: 15 of 15 passed (7 cases each; runs 1–8 started before the exit change),
    none SKIPPED, no budget message. `place-capture.pipeline.spec.ts:617`
    (`--repeat-each=15`, before the exit change): 15 of 15 passed. `verify:pr`: passed (pipeline and usdz-tools steps ran).
  - A real scene that spends more than 100 s of CPU was not run.

### B-114 — CI: packages.microsoft.com answers 403 and the Playwright browser install fails

- **Area:** CI (`scripts/ci-apt.sh`, called by `.github/actions/setup`)
- **Severity:** P2 (two red `main` runs; no product effect)
- **Observed:** 2026-11-27, hosted run 46036780190 (8b258730, job "Portal view end-to-end") and run
  46037776491 (b15acf58, "Viewer VR gallery … shard 2/2"): `playwright install --with-deps chromium` failed
  with "Failed to fetch https://packages.microsoft.com/…/InRelease 403 Forbidden" and "The repository … is
  no longer signed", exit 100. The other 24 jobs of the first run got past the same step.
- **Cause:** the runner image lists Microsoft's apt repository, and its index is already cached. When that
  host answers 403, `apt-get update` fails, so the install fails. The retry in `ci-apt.sh` changes only the
  Ubuntu mirror (B-024), so it failed the same way.
- **Fix:** before its first apt call, `ci-apt.sh` renames each apt source file that names packages.microsoft.com
  to `*.ci-disabled`, which apt ignores. The install needs only Ubuntu's packages.
- **Proof:** in an Ubuntu 24.04 container with the Microsoft source cached and a local server answering
  403 for that host, the old script exits 100 with the two errors above; the new one turns the source off
  and exits 0 on the first attempt. From a Mac the same URL returns 200: the 403 hits only runner IPs.

### B-087 — VR head walk: the pelvis drops in one frame at each foot landing

- **Area:** apps/capture (`VrBodySolver` pelvis height in the gait)
- **Severity:** P3 (found by measurement, not yet seen by the owner)
- **Observed:** 2026-11-20, on `bug/vr-legs-direction`
- **Evidence:** `test:xr:walk-direction`, head rows, with the head moved on every XR frame. In the steady walk the hips'
  vertical acceleration averages 1.8–4.1 m/s², but single frames at a foot landing reach 12.8 (forward), 20.7 (left),
  16.8 (back), 20.2 (right), 18.8 and 18.6 m/s² (diagonals). The head bobs smoothly (2 cm).
- **Expected:** the pelvis rises and falls smoothly with the stride, with no single-frame drop.
- **Reproduction:** `pnpm --filter @holoim/capture run test:xr:walk-direction`, then the hips' vertical second
  difference against the sample time `t` in `output/ci-walk-direction/head-samples.json`.
- **Cause:** when the trailing planted foot ran out of reach before push-off, the pelvis reach drop's target jumped
  about 3 cm, and its first-order ease (0.06 s) made the pelvis speed jump. On the stick walk, the recorded hips
  bob's sharp heel-strike dip added to it.
- **Fix:** the reach drop follows its target on a critically damped spring (ω 30 rad/s while the drop grows, 14 while it shrinks), and the recorded bob that
  only the VR solver reads is smoothed (circular Gaussian, σ 6 samples). The walk-direction check fails a phase
  whose hips move more than 12 m/s² up or down in one frame.
- **Proof:** head 14.0–20.0 → 5.1–10.7 m/s², stick 16.3–27.2 → 5.3–9.3 m/s²; the new gate fails all 12 rows on the
  old solver. Brief: `docs/features/archive/vr-motion-gaps.md`.

### B-111 — Authored face: held lids cover the iris when the eyes look up (goodbye white eyes)

- **Area:** apps/capture (`scripts/authoring/lib/direct.ts` the face pass, `scripts/authoring/lib/eye-view.ts`)
- **Severity:** P2 (the owner saw white eyes in the goodbye piece)
- **Observed:** 2026-11-24, goodbye v39 at 4.9 to 6.1 s: her eyes show only white.
- **Evidence:** at 5.2 s her eyeBlink is 0.53 (held 0.2 and eyes-down 0.55 × 0.6), while the look of beat r-after turns
  the gaze up. The upper lid covers the iris. The eyes bar passed, because the eye meter measured open lids.
- **Cause:** the director had no lid-gaze coupling. A held blink stayed the same at any gaze pitch, and the eye meter
  sampled the aperture with the lids open.
- **Fix:** `eyeView` measures the eye aperture at five blink levels. `blinkCap(view, pitch)` gives the largest held
  blink that keeps the pupil in view at that pitch, and the face pass lowers a held blink (below `BLINK_SHUT` 0.85) to
  that cap. A full blink and the life blink do not change. `EyeMeter.sample` now uses the held lids, so the eyes bar
  sees what the card shows.
- **Proof:** goodbye v40 (the same sheet): the only morph change is her eyeBlink L/R at 4.90 to 6.10 s; renders at 4.9,
  5.2 and 5.6 s show the iris. The approved faces do not change: slip sO (laugh), stone sD (sad, smile, hope,
  eyes-down) and expressions.json have max |Δ| 0.0000 on every morph channel over 169, 301 and 421 frames.

### B-100 — Authored crouch: the right arm steps about 8 mm in one frame as the take starts (1.73 s)

- **Area:** `apps/capture/scripts/authoring` (`lib/direct.ts` reach solve, `src/ik/ArmIkSolver.ts` reach stop)
- **Severity:** P3 (a small draft fault; no bar sees it, the opus review saw a probable stammer at the shin)
- **Observed:** 2026-11-23, crouch v27 to v43 (`output/authoring/gesture-proof/crouch.json`)
- **Evidence:** from the shoulder, the right elbow and wrist move 13 mm in the frame at 1.73 s against 2 to 5 mm in the
  frames around it (v36). The cause has two parts. (1) The wrist goal loop in the reach solve does not converge near
  full stretch: with a whole step per round the goal swings between two arm lengths 3 mm apart, so the pose depends
  on the round that ends the loop. Fixed in B-099: the goal moves by half the error, 16 rounds (`EFFECTOR_GAIN`);
  the step is now 8 mm. (2) At 1.77 s the hand gets to the solver's hard stop 1 cm short of the arm's length and stops
  there (424 mm from the shoulder). Easing the goal into that stop (tanh over 8 or 20 mm, v41 and v42) did not make
  the step smaller and put a finger 7 mm into the ball (`arms.held.me` FAIL), so it was taken out.
- **Expected:** the arm moves on with no one-frame step as the take starts.
- **Reproduction:** `node --conditions=development --import tsx scripts/authoring/make.ts output/authoring/gesture-proof/crouch.json --quick`
  in `apps/capture`, then the per-frame step of `rightElbow` and `rightWrist` less `rightShoulder` in `motion.me.json`.
- **Cause found (2026-11-24, crouch v43 sheet, trace of the reach solve):** the elbow does not jump because of the
  clavicle or the hint. The reach goal runs ahead of the arm. At 1.77 s the arm is at its stop (424 mm upper arm to
  hand), and the goal continues: the effector is 5 mm short at 1.80 s, 24 mm at 1.97 s and 37 mm at 2.00 s, and then
  it comes back to 5 mm at 2.10 s. While the arm comes straight, the bend changes fast, and the bend stops when the
  arm is at its stop. That stop is the step. A soft stop in the solver (an exponential knee from 1 cm to 1 mm short,
  authoring only) made it worse: the elbow steps went to 14 to 16 mm, and `arms.held.me` and `turn.me` failed. So
  that change was taken out.
- **Next fix:** keep the reach goal within the arm's reach while the body goes down. The hand must not leave for the
  ball before the shoulder is low enough. Do one of these: delay the reach weight `w` against the crouch, or let the
  trunk lean toward the goal when the goal is more than the arm's length from the shoulder. Measure the effector
  error per frame. It must stay under about 5 mm through the take.
- **Tried (2026-11-24, crouch-v43, `solver-regression.ts crouch-v43`, trace of the reach solve per frame):** the
  palm point is 505 mm from the shoulder at 1.70 s and 531 mm at 1.90 s. The palm stops at about 514 mm (the
  wrist stop at 425 mm plus the palm's offset). The error is 5.6 mm at 1.80 s, 24 mm at 1.97 s and 0.5 mm at
  2.13 s. Baseline elbow step (per frame, from the shoulder): 8 mm at 1.77 s, then 2 mm. Largest change of the step
  between frames: 6.3 mm.
  - A soft limit on the point at the reach sphere (tanh knee of 3 or 6 cm below an estimated reach): the error and
    the step did not change (the estimate was too large); turn.me 244°/s (pin 231), or smooth.me 51 % (pin 58 %)
    with the 6 cm knee. Taken out.
  - A lean for the point on its way (the line from the hanging hand to the goal), as well as for `e` of the goal's
    shortfall: the error from 1.80 to 2.10 s was the same to 0.1 mm. smooth.me 18 % and turn.me 271°/s failed.
    Taken out.
  - Why the lean did nothing: `leanFor` measures the shoulder as the bind shoulder plus `hipsLocal`. That includes
    the crouch's drop and its hips back, but not the crouch's forward spine lean. So `leanFor` puts the goal 82 to
    89 cm from the shoulder through the take, while the solve's real shoulder is 77 cm from it at 1.60 s and 48 cm
    at 2.20 s. The lean need is wrong in size and does not track the real gap.
  - The shoulder with the crouch's and the bend's spine lean (the hips-to-shoulder vector turned forward by
    `BEND.deg * bend + CROUCH.deg * crouch` in `leanFor`), with and without the lean for the point on its way:
    `leanFor` now puts the goal 71 cm from the shoulder at 1.70 s and 56 cm at 2.20 s. The lean gets smaller, so
    the hand stops short of the ball: the effector error grows to 64 mm from 2.0 s on and does not close.
    grip.pick 66 mm, arms.held.me 17 mm and arms.support.me 3 % fail where they passed at the pin; jump.props
    1.26 m/s (pin 1.17). The elbow step falls to 7.5 mm and its largest change to 4.1 mm. Taken out.
  - What this shows: the take reaches the ball only because the old shoulder is too far back and the lean is too
    large. The real lean gap is in the spine that the lean itself bends: the lean, the crouch and the bend all
    turn the same spine bones, and `leanFor` sizes its lean before the crouch's own turn is known to the solve.
- **Next fix:** measure the shoulder from the posed bones (pose the spine with the crouch and the bend first, read
  the upper-arm world position, then size the lean), so the lean need is the real gap. Then re-tune
  `COMFORT_REACH` only if the pinned cases ask for it. Measure the effector error per frame (under about 5 mm),
  the elbow step, and guard all six pinned cases.
- **Tried (2026-11-24, crouch-v43):** the lean sized from the posed shoulder. `leanFor` now runs after the hips,
  the twist, the breath, the state, the bend and the crouch have posed the spine; it reads the upper arm's world
  position, then moves the hips by its shift and turns the spine. A first estimate from the bind shoulder sets only
  how much a sigh gives way, and does not record a shortfall.
  - `COMFORT_REACH` 0.94 (as now): the elbow step falls from 8 mm to 7.1 mm and its largest change from 6.3 to
    4.7 mm. grip.pick 8 mm (pin 0.3 mm) and arms.held.me 7.3 mm at 2.13 s (a finger in the ball) fail.
  - `COMFORT_REACH` 0.90 (more lean): step 7.2 mm, change 4.9 mm; grip.pick 2.6 mm and arms.held.me 4.7 mm fail.
  - Taken out. The step does not go below its bar, and a pinned number gets worse either way. The real shoulder
    makes the lean smaller, and then the hand comes to the ball late and off its grip. A fix must also change how
    the reach weight `w` comes in against the crouch (the hand does not leave until the shoulder is low enough),
    and that changes the approved crouch v43, so it needs the owner's choice.
- **Closed (2026-11-24):** crouch v43 stays as it is; the owner accepted it ("crouch accepter"). The 8 mm elbow step
  at 1.77 s stays. No fix tried above kept the pinned crouch numbers, and the owner judged the take as good.
### B-107 — Quick Look check: the cloche refit is 9 cm off the baked cloche on walk takes

- **Area:** apps/viewer-api/tools (`glb_to_usdz.py` `fit_points`, `inspect_usdz.py` cloche refit, `cloche.py`)
- **Severity:** P3 (a false failure of the usdz-tools gate; no person has seen a wrong cloche)
- **Observed:** 2026-11-23 once, then from 2026-11-24 on every local `test:usdz-tools` run on the owner's Mac,
  on new takes and on a clean `origin/main`. Hosted Linux CI passed.
- **Evidence:** all five challenged cases: "Cloche foot exceeds tolerance 0.005" (0.0887) and "Cloche radii exceeds
  tolerance 0.0387" (0.104); the refit foot's z moved from −0.328 to −0.417.
- **Cause:** the diorama clip scales each cut point of the environment onto the bubble's sphere and stores it as
  float32, so those points are on the edge to within micrometres. Both fits keep a point only if it is not further
  from the bubble's centre than its radius, and the two sides compose that centre from different matrices (about
  4e-9 m apart). On the kept take one boundary point at z 5.789 m was 3e-10 m inside for the converter and
  2.7e-9 m outside for the inspector. The fit is a bounding box, so that one point moved the dome's far side and
  foot by 9 cm. Which side of the edge a point lands on depends on the last bits of the arithmetic, so it changed
  with the take and the machine.
- **Fix:** `cloche.inside_bubble` is the one bubble test for both sides; it counts points up to
  `BUBBLE_EDGE_METERS` (0.1 mm) past the radius as inside. The check tolerances did not change. The web's
  `drawnPoints` still uses the strict test; 0.1 mm does not change a visible dome.
- **Also seen:** the challenged face's points differ by up to 1.3 cm between the two sides. They are inside the
  box on this take, so the fit does not change, but the same kind of failure can come back if the face sets an
  extreme.
- **Proof:** on the kept failing take (the main checkout's ignored `apps/viewer-api/output/b107-2026-11-24/walk.glb`),
  three `test:usdz-tools` runs in a row pass; the refit foot matches the baked foot to 8e-7 m and the radii to
  1.4e-6 m (before: 0.089 m and 0.104 m). No proof video: the change is in a Python gate with no visible behavior.

### B-110 — verify:pr lock: waiters do not get the lock in arrival order

- **Area:** `scripts/verify-lock.ts` (the machine-wide lock of `verify:pr` and `scripts/ci-emulate.sh`)
- **Severity:** P2 (a run can wait for hours while later runs pass it)
- **Observed:** 2026-11-23: one `verify:pr` waited 1 h 40 min while runs that started later got the lock.
- **Cause:** each waiter tried the lock port every 5 s. When the holder exited, the first waiter to poll got the
  lock, whatever its arrival time; a run that started later and polled at a lucky moment went first.
- **Fix:** each waiter writes a ticket (arrival time and PID) to `holoim-verify-lock-queue-<port>/` in the git common
  directory, which every worktree shares, and tries the port only while its ticket is the oldest ticket of a live
  process. The first waiter polls every 1 s. A ticket of a dead PID, or one older than a day, is removed. The
  ticket goes when its run gets the lock or exits.
- **Proof:** a scratch check starts a holder (1.5 s), then a waiter that polls every 5 s, then a later waiter that
  polls every 0.1 s. Before the fix the later waiter got the lock first (4 s before the earlier one); after it the
  earlier waiter got the lock 13 ms after the release and the later one followed.

### B-109 — The area selector skipped suites that read the changed file

- **Area:** `scripts/ci-changed-areas.sh` (the mapping `verify:pr` and hosted CI use), `scripts/check-ci-areas.ts`
- **Severity:** P2 (a change could merge and deploy without the suite that exercises it; no bad merge is known)
- **Observed:** 2026-11-23, in the design review of `docs/features/archive/verify-result-cache.md`
- **Evidence:** three kinds of file selected fewer suites than read them. (1) `packages/meaning`,
  `packages/objects`, `packages/avatar-look`, `packages/tooling-scripts` and `packages/config-ts` selected
  only `quality`, but capture, the viewer and the API depend on them. (2) `apps/capture/public/gltf/*` did
  not select `web`, but six mocked viewer specs load `avatar.glb` from there. (3) `apps/viewer-api/*` did not
  select `portal`, but the portal suite starts the test API. (4) `scripts/test-api.ts`, the API that the
  pipeline and portal suites start, selected only `quality` (found by the code review of the fix).
- **Cause:** the mapping named the shared packages one by one, so a package added later fell to a
  quality-only catch-all. `check:ci-areas` checked only that each file selects something.
- **Fix:** every package but `config-eslint` selects all browser suites and deploys (a new package too).
  The avatar folder also selects `web`. The API also selects `portal`. `scripts/test-api.ts` also selects
  `pipeline` and `portal`.
- **Proof:** `pnpm run check:ci-areas` now reads each app's `package.json` and fails when a workspace
  dependency (direct or through another package) does not select the app's suites and deploy. It also holds
  one case for the avatar model and one for the API, and it fails when an app's `package.json` or Playwright
  config starts a root script that has no case. Run against the old selector, it fails 12 times.

### B-090 — Phone tilt check cannot click Return on a loaded runner

- **Area:** `apps/viewer-web/e2e/portal.spec.ts` ("tilt: turning the phone turns the camera, past a small deadzone", line 213)
- **Severity:** P2 (fails under `CI_EMULATE_LOAD=2`; red hosted `main` run 45269930460 on 2026-11-23)
- **Observed:** 2026-11-21, while closing B-089
- **Evidence:** under `CI_EMULATE_LOAD=2`, one worker, the check failed 8 of 8 on `main` (a0ad1998) and 5 of 6
  after the trials below: `locator.click` on "Return to the author's view" times out ("element is not
  stable", once "detached from the DOM") until the 60 s test timeout. All other phone checks pass.
  Tried without success: `pressReach` for both presses (1 of 5 failed: tilt did not turn on after the
  press), pressing only while tilt is off (3 of 6), and `force: true` on Return (5 of 6).
- **Suspect:** `usePlayHeldMiddle` (`HologramCard.tsx`) shifts the controls chip on each resize so Play
  stays centred, and the timecode's width changes while the hologram plays, so Return keeps moving.
  Not confirmed.
- **Cause:** the test, not the product (the suspect above was wrong). Under load the portal controls fold
  (B-043) before the click. Playwright's click then scrolls the control into view again with another
  alignment; the feed scrolls smoothly, so the glide passes half a card, focus moves to the next card and
  the tested card resets to Follow with tilt off. A person cannot cause this scroll.
- **Fix:** 9a73943f (merged in 80afb248): `pressShown` brings the controls out, clicks with no scroll and
  checks that the press took effect, else it tries again.
- **Proof:** on `main` 3db0ba1b, the reproduction below with `--repeat-each=5`: 5 of 5 pass (8 of 8 failed
  before). Hosted runs 45286309843 and the three after it passed the portal job.
- **Expected:** the check presses Return once Free mode is on, on a loaded runner too.
- **Reproduction:** `CI_EMULATE_LOAD=2 scripts/ci-emulate.sh env VITE_IWER_SEM_SCENE=office_small XR_TEST_MODE=iwer pnpm --filter @holoim/web exec playwright test e2e/portal.spec.ts -g "past a small deadzone" --repeat-each=6 --workers=1`

### B-105 — Desktop avatar: the head turns 90° to the side at each stop and in the idle

- **Area:** apps/capture (`scripts/build-mocap-clips.ts`: the `Idle` clip from 113_21; the slice 2 sway action)
- **Severity:** P1 (the owner: "why is the neck movement so weird?")
- **Observed:** 2026-11-23, by the owner after slice 2 (b809399).
- **Evidence:** desktop-motion samples: in the idle and every stop the head looks 90–96° to the side of the torso
  with a −30° roll (the walk: about 5°); at the stops it turns on the torso at 1000–3900°/s.
- **Cause:** 113_21's head data is not a person's pose: the head stands 37–103° (mean 77°) off its neck. Slice 1
  hid it (the desktop idle kept only its arm tracks); the slice 2 sway plays the idle's neck and head again.
- **Expected:** the head stays on the neck as the walk holds it; the gaze stays steady.
- **Reproduction:** `node --import tsx scripts/run-xr-checks.ts desktop-motion` (apps/capture), rows
  `slice2.idleHeadOffWalkDeg` and `slice2.headTurnRateMaxDegS`.
- **Fix:** f50f141a2625. The `Idle` clip takes its neck and head keys onto the walk's mean neck and head pose
  (`headFrom: 'Walk'`), so the sway keeps the idle's small motion on a head that sits on the neck. No limit changed.
- **Proof:** desktop-motion, shipped and stock: idle head 4.0° and 3.8° off the walk pose (limit 10°), head turn
  at most 214°/s and 223°/s (limit 400°/s); before: about 90° and 3900°/s.

### B-106 — Desktop avatar: the back walk's legs are stiff

- **Area:** apps/capture (`scripts/build-mocap-clips.ts`: `WalkBackward` from 143_39)
- **Severity:** P1 (the owner: "the backwards movement has the leg super stiff")
- **Observed:** 2026-11-23, by the owner after slice 2 (b809399).
- **Evidence:** back walk at runtime: knee 27–52° on both legs (a 23° range), ankle lift 6 cm; the forward walk
  4–62° and 16 cm.
- **Cause:** the mirror build took the source cycle's first half (the right step, knee swing 48°), and the
  low-pass cut it to 47°. The second half (the left step, frames 71–81) swings the knee to 58° and lands at 10°.
- **Expected:** the back walk's knee moves as the source's left step moves it.
- **Reproduction:** the desktop-motion check, rows `slice2.backKneeSwingFlexDeg` and `slice2.backKneeFlexRangeDeg`.
- **Fix:** f50f141a2625. `WalkBackward` builds its mirrored loop from the source cycle's second half
  (`secondHalf: true`). The longer left step plays at a lower cadence at the same 0.6 speed, so the back-cadence
  floor went from 160 to 135 steps/min (measured 150 and 144). The second settle step after the back walk lands at
  700 ms, so the held window for jitter starts at 800 ms (was 600 ms).
- **Proof:** desktop-motion, shipped and stock: back knee swing 57.9° and 62.1° (limits 54–76°), knee range 36.1°
  and 38.5° (was 23°, limit ≥30°).

### B-086 — The house avatar sinks to the floor on a floor reach

- **Area:** `apps/capture/src/avatar/AvatarRig.ts` (crouch drop), `apps/capture/src/objects/ObjectInteraction.ts`
  and `DesktopReach.ts` (desktop grab and set-down)
- **Severity:** P2
- **Observed:** 2026-11-20, the capture `object` suite on the house base: the hips went down to 0.08–0.18 m
  above the floor (limit 0.27 m), a knee dropped below its ankle and a thigh turned 11.3–11.6° in one step.
- **Cause:** three parts. (1) The crouch and squat drops were fractions of the avatar's height, tuned on the
  stock rig; the base's legs are shorter for its height, so the same drop folded them past the knee limit.
  (2) The desktop reach took a prop as soon as the palm was 0.1 m from its bounds, also from below, so the
  prop rode 0.10 m above the hand and a set-down squatted to full depth to bring it to the floor. (3) The
  set-down squat went on at full rate until the let-go, and the relax took another 0.07 m of hips to stop it.
- **Fix:** every crouch drop scales by the avatar's own leg (thigh plus shin, per metre of height) against the
  stock rig's (0.507), clamped to 0.7–1.3. The reach takes the prop only when the palm is level with the
  prop's middle or the shoulder, whichever is lower. The set-down squat slows over the hand's last 0.1 m
  (to 20 % of its rate), so it is near rest at the let-go. No check limit changed.
- **Proof:** `OBJECT_ONLY=desktop,mouse,phone,reach,resizeIwer` on the house base and on the stock avatar
  (`XR_AVATAR_URL=/gltf/models/avatar.glb`): no hips, knee or thigh failure on either (house put-down hips
  0.287 m); the remaining failures are B-069's. The stock avatar's desktop-object-bracket now passes; on the
  house base it fails as B-069 lists for the stock avatar (a glancing walk-in, 0.014–0.096 m across runs).

### B-089 — Phone portal checks: the feed rests 1 px past the last card

- **Area:** `apps/viewer-web/src/styles/global.css` (`.feed-sentinel`), `apps/viewer-web/e2e/portal-helpers.ts` (`settleScroll`)
- **Severity:** P2 (red `main` run)
- **Observed:** 2026-11-21, hosted run 44880742510 attempt 1 (a0ad1998), job "Portal view end-to-end":
  `portal.spec.ts:246` threw "feed scroll did not settle: 845, 845, 845, 845, 845". Attempt 2 passed.
- **Cause:** the product. The load-more sentinel (1 px) sat below the last card, so a two-card feed was
  1689 px tall on an 844 px phone and could scroll to 845. Scrolling to the last card sometimes came to
  rest at that end, 1 px past the card's snap point, and the check waits for a card boundary. A viewer
  on a short feed saw the same 1 px offset.
- **Fix:** the sentinel takes a `-1px` top margin, so it overlaps the last card's bottom pixel and adds no
  scroll room; it still meets the viewport at the end of the feed, so the next page still loads.
  `settleScroll` now prints each child's offset and height, the scroll height and the snap type when it
  throws.
- **Proof:** before the fix, the phone checks failed 25 of 64 under `CI_EMULATE_LOAD=2` (one worker), 16
  of them "did not settle" in the tilt-permission checks. After it, 0 settle failures in 4 runs of the
  whole `portal.spec.ts` (5–6 repeats each) under the same load. A temporary probe that
  pages a two-card feed passed 44 of 44 at 390×844 and 1280×800: no scroll room past the last card, and
  scrolling to it loads the next page. The tilt check at line 213 fails under that load with or without
  the fix; it is B-090.

### B-001 — XR locomotion runner lacks an observable final result

- **Area:** `apps/capture` test tooling
- **Severity:** P2 — test confidence / developer workflow
- **Observed:** 2026-08-10
- **Evidence:** `pnpm run test:all` created the expected locomotion screenshots,
  but the enclosing command returned without the final pass/fail transcript or the
  subsequent viewer test output.
- **Expected:** The command exits with a clear pass/fail status after all capture
  and viewer test stages, and leaves no child server or browser process behind.
- **Reproduction:** Run `pnpm run test:all` on a desktop host where Playwright can
  launch Chromium.
- **Fix:** The runner now prints explicit final `PASS`/`FAIL` output, preserves a
  non-zero status on failure, timeout, or interruption, and terminates the dev-server
  and browser process group. The tooling integration suite proves a hung command is
  bounded and a descendant cannot survive a successful direct-child exit. `pnpm --filter @holoim/capture run
  test:xr:flows` passed with final cleanup output, and port 5174 was immediately
  available afterward.

### B-002 — Avatar fingertips do not meet during tracked pinch

- **Area:** `apps/capture` hand/finger retargeting
- **Severity:** P1 — core VR embodiment quality
- **Observed:** 2026-08-15
- **Evidence:** A physically coherent IWER source pinch reduced thumb/index distance
  from 9.01 cm to 1.30 cm, while the avatar initially retained a 5.52 cm gap.
- **Expected:** The avatar preserves the tracked hand's relative pinch closure and
  reaches fingertip contact on both hands.
- **Reproduction:** Run `pnpm run test:xr:capture` with the pre-fix retargeter and
  coherent joint-position fixture.
- **Fix:** Current uncommitted working tree adds automatic open-hand reference
  learning plus calibrated fingertip contact correction. `pnpm run test:xr:capture`
  passes at 1.19 cm right / 0.90 cm left; capture `verify:fast` and `verify:full`
  also pass.

### B-003 — Scheduled XR locomotion flow is slow and flaky on CI

- **Area:** `apps/capture` test clock and XR harness
- **Severity:** P1 — CI reliability
- **Observed:** 2026-09-28 to 2026-10-11 (10 of 14 nightly runs failed)
- **Evidence:** the flow took 268–606 s on GitHub runners against 60 s locally,
  tripping the 180 s and then 600 s guards; the 2026-10-05 timeline shows a queued
  jump that never applied. A 2-vCPU Docker reproduction of `main` took 372 s and
  failed the same `jump-airborne` step.
- **Cause:** realtime frames ticked and rendered between deterministic steps (and
  window events cleared edge-triggered input); every simulated step drew a
  software-GL frame; IWER composited and GPU-synced every device frame.
- **Fix:** capture's manual clock (`__setManualClock`) stops realtime ticks,
  stepping no longer draws, tests freeze page timers after XR entry, and inputs
  apply in the same page turn as their first step. Same reproduction: 31 s for
  both capture XR suites, with identical results across runs. Details in
  [`../features/archive/deterministic-lean-ci.md`](../features/archive/deterministic-lean-ci.md).

### B-004 — VR hand targets land near the room origin instead of the avatar

- **Area:** `apps/capture` XR camera rig
- **Severity:** P1 — VR embodiment broken on device whenever the avatar is away from the origin
- **Observed:** 2026-10-17 by the new headset-input replay (`test:xr:hands`)
- **Evidence:** wrist error 2,104 cm; IK targets at y≈1.5 while the avatar stood at y≈22.
- **Cause:** `SceneBootstrap` parented `renderer.xr.getCamera()` to the camera
  rig. three.js writes that camera's world pose into its position, so
  `getWorldPosition()` applied the rig twice and `updateHandTrackingTargets`
  subtracted a head position one rig-offset too high. VR crouch read the same
  camera's world height as tracking-space height.
- **Fix:** stop parenting the XR camera; read tracking-space head height from the
  rig-local user camera. Wrist error dropped to 8.7 cm; reintroducing the
  parenting fails `test:xr:hands` at 2,083 cm.

### B-006 — Viewer AR never placed the model; tests passed on a preview status

- **Area:** `apps/viewer-web` AR placement
- **Severity:** P1 — hit-test placement never ran on any device
- **Observed:** 2026-10-17 while adding placement geometry checks
- **Cause:** the hit-test effect reported `searching` but never set the runtime
  placement stage, so the frame loop, timeout fallback, and IWER assist all
  waited forever in `unplaced`. The controller's IWER/timeout preview reported
  `placed` anyway, which satisfied the old checks; the hit-test-disabled check
  patched an `XRSession` prototype IWER never used.
- **Fix:** enter `searching` in the runtime state; accept only upward-facing
  hit-test surfaces; report the placed position. Checks now require a
  model-reported position in front of the viewer on a surface, and disable
  hit-test through IWER's supported features.
- **Follow-up (2026-10-17):** removed the IWER-only placement assist. It raced the
  real hit-test on slow runners and could place the model outside the emulated
  room; IWER implements `frame.detectedPlanes`, so the standard path covers it.

### B-005 — Avatar finger shape and wrist placement diverge from tracked hands

- **Area:** `apps/capture` hand retargeting and arm IK
- **Severity:** P1 — VR embodiment fidelity
- **Observed:** 2026-10-17 by `test:xr:hands` (finger curl off by 30–68°, wrist 7.5 cm and 49° off)
- **Causes:** (1) the index–pinky mapping aimed each phalanx along the segment one
  joint earlier (the proximal phalanx followed the metacarpal); (2) `toBindAimInParent`
  reused its caller's scratch vector, so every finger bone aimed with its parent
  segment's axis; (3) `captureTrackedHandJoints` reused the caller's scratch
  vector, so the hand target became the pinky tip, ~10 cm past the wrist;
  (4) hand rotation came from hand-tuned Euler offsets instead of the tracked palm.
- **Fix:** anatomical mapping generated per finger; dedicated scratch vectors;
  hand rotation aligns the avatar palm frame (wrist, index/middle/pinky
  knuckles) to the tracked palm frame. On IWER's relaxed/point/pinch poses: curl
  error thumb 8.4°, others ≤ 3.9°, correlation ≥ 0.98, wrist 0.0 cm / 0.0°,
  segment jitter 1.01× tracked. CI now enforces 15°, 0.9, 2 cm, 10°, 1.5×.

### B-007 — Viewer AR spams `GL_INVALID_OPERATION` during IWER sessions

- **Area:** `apps/viewer-web` AR depth occlusion
- **Severity:** P3 — rendering correctness; on device the occlusion draw could be rejected
- **Observed:** 2026-10-17 in `test:xr:viewer`
- **Evidence:** `glDrawElements: Active draw buffers with missing fragment shader
  outputs`, 56 times per AR session until Chromium suppressed it. A draw-call
  trace (`getError()` after each draw) pinned it to three.js's WebXR
  depth-sensing `ShaderMaterial`, drawn to the XR framebuffer with color writes on.
- **Cause:** three's `WebGLRenderer` draws `xr.getDepthSensingMesh()` itself in
  every XR render once the session grants GPU depth sensing. Its shader writes
  only `gl_FragDepth`. `ARDepthOcclusion` made the mesh depth-only
  (`colorWrite = false`) only when occlusion was enabled, and occlusion is
  disabled under IWER, so three drew the unconfigured mesh and WebGL rejected
  the draw. When enabled, the component also added the mesh to the scene,
  which drew it a second time.
- **Fix:** `ARDepthOcclusion` makes three's mesh depth-only whenever it exists,
  uses `visible` as the on/off switch, and no longer adds it to the scene. The
  viewer e2e fixture now fails on `GL_INVALID_OPERATION` console warnings; the
  pre-fix component fails the placement test that way. With occlusion forced on
  under IWER, the depth pass draws every frame with the color mask off and no
  GL errors. `test:xr:viewer` (2 passed, 0 GL errors), `test:smoke:pipeline`, and
  `verify:agent` pass. This is emulation evidence, not a headset run.

### B-009 — On a headset, VR hand targets land ~21 m from the avatar (B-004 in device frame order)

- **Area:** `apps/capture` XR head pose (`XrSessionService`)
- **Severity:** P1 — VR hands broken on device while IWER checks passed
- **Observed:** 2026-10-18 while investigating room-scale body motion
- **Evidence:** with the simulation ticked inside the XR frame (a headset's
  order), wrist error 21.0 m in an IWER probe and 2,082 cm in `test:xr:hands`;
  in the harness's old manual-clock order, 0.0 cm.
- **Cause:** during an XR frame three.js leaves `renderer.xr.getCamera()`
  holding the tracking-space left-eye pose until `render()` calls
  `updateCamera`; `updateHandTrackingTargets`, `getCurrentHeadLocalY`, and the
  hand-side scoring read it as world space. The replay harness ran
  `updateCamera` before each simulation step, which hid it.
- **Fix:** `XrSessionService.updateHeadPose()` reads the eye midpoint and
  orientation from the XR views' tracking-space transforms
  (`getCamera().cameras[i].matrix`) and maps them through the rig, independent
  of render order; all head consumers use it. The hands and body replays now
  tick inside XR frames (`__setFrameStepping`), and `test:xr:hands` fails at
  2,082 cm with the old read. Emulation evidence, not a headset run.

### B-010 — Hand sensor spheres block the character in VR

- **Area:** `apps/capture` physics (`CharacterMotor`)
- **Severity:** P1 — VR movement stalls or is cut short
- **Observed:** 2026-10-18 by the room-scale body replay
- **Evidence:** with 3 cm of movement requested per frame, the capsule moved
  0 on alternating frames; the controller reported collisions with the hand
  sensor colliders, which sit inside the capsule's radius in front of the body.
  The VR locomotion check passed partly because of this: its sideways trial
  travelled only a short way.
- **Cause:** `computeColliderMovement` included sensor colliders.
- **Fix:** movement queries pass `QueryFilterFlags.EXCLUDE_SENSORS`. The VR
  locomotion check now runs on the flat test floor, since freed movement on the
  default scene's spawn slope runs off a drop.

### B-011 — A standing character creeps down slopes

- **Area:** `apps/capture` physics (`CharacterMotor`)
- **Severity:** P2 — drift while idle; exposed by the B-010 fix
- **Observed:** 2026-10-18 by `test:xr:mock` (dropout recovery fingertip
  3.8 mm off; limit 2 mm)
- **Evidence:** on the default scene's spawn slope the avatar slid 2.3 mm/s
  with no input.
- **Cause:** the character controller slides the grounded gravity step along a
  walkable slope; the hand sensors had been holding the capsule in place.
- **Fix:** a grounded character with no movement keeps its horizontal
  position. `test:xr:mock` passes; the probe shows no drift over 2.4 s.

### B-012 — Room-scale motion does not reach the avatar's body in VR

- **Area:** `apps/capture` VR embodiment (`CameraController`, `CharacterMotor`,
  `AppOrchestrator`)
- **Severity:** P1 — VR embodiment and recordings
- **Observed:** 2026-10-18 (investigation for the room-scale body brief)
- **Evidence:** walking the IWER headset 1 m left the avatar where it stood;
  the camera rig sat 0.08 × avatar height in front of the eye anchor along the
  look direction, so turning in place swung the world around a ~14 cm circle;
  body yaw copied head yaw every frame; the avatar head never pitched or
  rolled; feet slid under a fixed-rate walk clip.
- **Fix:** `VrBodySolver` (root follows the head through the physics
  controller, body yaw with a neck allowance and turn lag, planted stepping
  feet, leg IK, pelvis and spine solved to put the avatar's eyes on the
  tracked eyes, head orientation) and a world-locked rig. `test:xr:body`
  measures it; its fault run shows each behavior's metric failing when broken
  (for example the old rig placement fails world lock). See
  [`../features/archive/room-scale-body-motion.md`](../features/archive/room-scale-body-motion.md).

### B-013 — XR replay tooling: fixtures with unmoved wrists, slow and order-dependent frames

- **Area:** `apps/capture` and `packages/tooling-testing` test tooling
- **Severity:** P2 — test fidelity and CI time
- **Observed:** 2026-10-18
- **Evidence:** (1) `iwer-poses-relaxed-point-pinch.json` held both wrists at
  IWER's default (−0.25, 1.5, −0.4) although the generator moved them; (2) a
  CPU profile of a replay spent 5.3 s of 8.4 s in `getParameter`; (3) once
  frames were fast, replays started before three's XR loop and the first
  sample's time varied (19, 32, 34 ms) between runs.
- **Causes:** (1) IWER's DevUI rewrites device and hand transforms every
  frame unless `controlMode` is `programmatic`; (2) IWER reads the clear
  color, depth, and stencil with `gl.getParameter` around every emulated frame,
  and each read stalls software GL; (3) three awaits a real-time
  `makeXRCompatible()` before starting its XR loop, and the frozen clock's
  16 ms frame grid is phased by real time.
- **Fix:** generators set programmatic control (the hand fixture was
  regenerated, `test:xr:hands` passes); `attachXrEnvironment` tracks clear state
  so those reads do not stall (about 6× faster frames); `waitForXrRenderLoop`
  waits for steady XR frames and aligns the frozen clock to a 48 ms boundary
  before a replay. Three runs of the same replay produce byte-identical samples.

### B-014 — Avatar falls through the scene in the production capture build

- **Area:** `apps/capture` build + physics
- **Severity:** P1 — capture unusable at the deployed URL
- **Observed:** 2026-10-19 at https://holoim-capture.pages.dev
- **Evidence:** A Node simulation running the real `CharacterMotor` against
  the built `scene.glb` fell from y 22.26 to y 1.91 in 5 s; against the
  source GLB it stayed grounded at 22.25. The optimizer's output flipped
  winding on ~850 of 5570 trimesh triangles (up-facing 3702 → 2852) and
  mirrored some meshes, and its public-dir path ignores `exclude`.
- **Cause:** `optimizeGLTF` rewrote `scene.glb`; Rapier reads downward
  triangles as ceilings, so floors stopped colliding. Development never
  optimized the asset, so local and CI flows stayed grounded.
- **Fix:** `scene.glb` joins `avatar.glb` in the copy-verbatim preserve
  mechanism in `vite.config.ts`; `buildWorldTrimeshData` also aligns each
  triangle's winding with its vertex normals as defense. New
  `CharacterMotor.test.ts` covers flipped-winding floors; the rebuilt
  `dist/gltf/models/scene.glb` is byte-identical to source and the
  simulation stays grounded. Redeployed to Pages and verified live.
### B-015 — VR Start Recording pill invisible / unclickable on headset

- **Area:** `packages/xr-ui-three`, `apps/capture` VR HUD
- **Severity:** P1 — recording could not be started in VR
- **Observed:** 2026-10-18 on Quest 3; reproduced in IWER (`test:xr:mock` screenshots showed no pill)
- **Cause:** three stacked defects: UIKit's px→unit conversion plus the group scale `0.0013` rendered the pill 4.4 mm wide; UIKit's instanced glyphs drew blank text on device; the select ray started at the hand, which can sit past the 0.55 m panel plane; pills were `depthTest: false` (always over the hands).
- **Fix:** plain Three.js pills with canvas-drawn text (0.44 m), hover and press feedback, a visible aim ray per controller, select along the controller's aim line extended 0.6 m behind the hand, and touch-to-toggle (tracked hand within 14 cm of the record pill, re-armed after 1.2 s); depth-tested. Found and first fixed in the device session (which hit-tested from the head; replaced so the drawn ray and the selectable target agree), ported in `infra/iwsdk-runtime-refactor`. Verified in IWER: select with the hand 0.8 m out, touch toggle, and the height check's real-VR refit select ([screenshot](../evidence/iwsdk-runtime-refactor/b015-vr-pills.png)); recording on device in the original session.

### B-016 — Stop/export hangs forever in "exporting"

- **Area:** `apps/capture` recording stop path
- **Severity:** P1 — UI locked, avatar size locked, headset input recording lost
- **Observed:** 2026-10-18 on Quest 3
- **Cause:** stop awaited `requestAnimationFrame` before saving the headset input; with the headset asleep or the session ended that frame never fires. The same unbounded wait sat in `GltfExportComposer`.
- **Fix:** the input save runs first on stop; frame waits fall back to 100 ms (`shared/async.ts`); GLB export is capped at 60 s and the input upload at 15 s. Regression check `test:xr:recording` (in `test:xr`) stalls frames during stop and fails without the fix. Verified on device in the original session (fixture saved, `meta.source: headset`).

### B-008 — Mobile Upload button covers the hologram title

- **Area:** `apps/viewer-web` feed layout
- **Severity:** P2
- **Observed:** 2026-10-18
- **Evidence:** At a 390×844 viewport the collapsed Upload button sits on top of
  the card's title pill; only "By Albe…" and the time stay visible.
- **Expected:** The hologram name and author are fully readable on phones.
- **Reproduction:** `pnpm run dev:viewer`, upload any GLB, open
  `https://localhost:3174/` at 390×844.
- **Fix:** `a664ebe2f9dd` reserves a mobile bottom row for Upload/audio and
  constrains metadata between side controls. The original 390×844 layout fails
  the browser overlap assertion; 320×568, 390×844, 667×375, and 768×1024 pass
  with readable titles/bylines, portal-control clearance, and working Upload
  expansion/collapse. `verify:agent` and `verify:pr` pass on Node 22 using
  isolated browser ports (the knowledge port override is local to verification).

### B-017 — Viewer AR placement wait intermittently times out with no model position

- **Area:** apps/viewer-web (AR placement preview, `useArController`)
- **Severity:** P2 (CI flake in the only intermittent viewer check)
- **Observed:** 2026-10-19 (CI runs 39186342259, 39368121357, 39424935399, 39484635802 on four branches)
- **Evidence:** `e2e/hologram-feed.spec.ts` "AR places the model…" fails in `waitForPlacement`
  with `placement-wait-timeout`; the stuck state is always `placed`/`floor`/`plane-detected`,
  sequence 1, `position: null`, with 10 tracked planes.
- **Expected:** the model's own placement (with position) stays the reported status.
- **Cause (confirmed):** the controller's plane-detected preview interval in
  `useArController` read `placementStatus` from its effect closure and wrote with a
  plain `setPlacementStatus`. On the 2-CPU software-GL runner the model's placement
  commit took >200 ms, so a tick with the stale `searching` closure overwrote it.
  Timeline from `scripts/ci-emulate`-style Docker repro (2 CPUs):
  `17624ms placed|hit-test|hit-test-stable|1|-0.000,1.299,-0.860` then
  `17834ms placed|floor|plane-detected|1|` (no position); the anchored model never
  re-emits, so the position stays lost.
- **Reproduction:** `CI_EMULATE_CPUS=0 scripts/ci-emulate.sh` loop of the spec: 6/30 runs
  time out this way (≈1/80 at 2 CPUs); never on macOS hosts.
- **Fix (cd54bc23):** the preview tick re-resolves inside a functional update, so it never replaces a
  status the model already reported. Same 1-CPU loop: 0/30; 2 CPUs: 0/150.

### B-018 — Entering AR stalls the main thread 10–16 s on software GL

- **Area:** apps/viewer-web (AR entry under the IWER emulator)
- **Severity:** P2 (residual Viewer AR flake: `enterMockAr`'s 10 s `waitForIwerSession`
  times out when the stall overlaps it)
- **Observed:** 2026-10-21 (`scripts/ci-emulate.sh` loops; likely CI run 39368121357)
- **Evidence:** a long-task observer shows one 10–16 s task in every 1-CPU run (≈1/120
  failures at 2 CPUs). CPU profiles: it was IWER `computeDepthSensing` → synchronous
  `readRenderTargetPixels` (17 s of 21 s); with depth sensing no longer requested under
  IWER the stall moves to `WebGLRenderer.forceContextLoss` when the feed card canvas is
  disposed on navigation to `/ar` (13.6 s), so it is a software-GL backlog flushed at
  the first synchronous GL call.
- **Partial fix:** request `depthSensing` only outside IWER (occlusion is already off
  there): 1-CPU session-start failures 5/90 → 0/60. Smaller viewports do not help
  (390×844 still 11–12 s; the feed's AR trigger is unclickable at 320×180).
- **Cause (confirmed):** a Chrome trace (categories `gpu`, `gpu.angle`) shows the feed
  card's first frames cost 12–16 s of SwiftShader GPU time at 1 CPU
  (`vkQueueSubmit` chunks of ~2 s each). The tests clicked AR as soon as the trigger
  appeared, before those frames finished, so the AR page's synchronous GL calls (the
  card's `forceContextLoss` on unmount, the AR canvas's context creation) waited behind
  them on the shared GPU thread. Disabling the context loss only moved the wait into
  the session (up to 8 s tasks). Once the card has finished drawing, entry is fast.
- **Reproduction:** `CI_EMULATE_CPUS=0 scripts/ci-emulate.sh` loop of "AR places the model"
  with a `longtask` PerformanceObserver (a 13–18 s task in every run before the fix).
- **Fix:** the e2e helpers `observeFeedCardRenderer` / `waitForFeedCardPresented`
  (`apps/viewer-web/e2e/bootstrap.ts`) wait, before the AR tap, until the card is
  rendered and a WebGL fence on its context has signalled (polled, never blocking).
  Used by `enterMockAr` and the ar-bubble feed → AR test. 1-CPU Docker loop: longest
  task 2.8 s (was 13–18 s), 0 failures; `test:e2e:mocked` green at 2 CPUs.

### B-019 — Desktop pointing take ends its link early on hosted CI, blocking deploys

- **Area:** apps/capture (pointing desktop take), apps/viewer-web pointing pipeline e2e
- **Severity:** P1 (the CI gate skips every deploy while it fails)
- **Observed:** 2026-10-24, main CI on `cbf22beb`, `935f02e1` and `3538a339`
- **Evidence:** `e2e/pointing.pipeline.spec.ts:145` › desktop-recorded take:
  `B: link 4.8–5.75 s is not within 0.35 s of the hold 4.8–6.2 s`, the same
  numbers on every run. Passes locally on macOS and under `scripts/ci-emulate.sh`
  (pipeline shard 1, 6/6).
- **Expected:** the recorded link ends within 0.35 s of the scripted hold.
- **Reproduction:** push to `main` with a pipeline-area change; pipeline shard 1
  fails. Not reproduced off the hosted runner; the cause was found by logging
  the take's DOM events under an x86_64 `ci-emulate.sh` container.
- **Fix:** Linux headless Chromium grants the real pointer lock (the take
  assumed it never did) and then reports the cursor warping between the
  viewport origin and centre as trusted mousemoves of ±(480, 270) px at
  wall-clock moments; each turns capture's look by over a radian. The take
  re-aims only at fixed steps, so a warp landing after hold B's last re-aim
  (on the fast runner, during its screenshot) moved the aim off B and the link
  ended at the last on-target sample. The desktop take now releases a granted
  lock and always uses its DOM-level stand-in, so input is identical on every
  host, and fails if any trusted mouse movement reaches capture under the lock.
  CI's pipeline failure artifact now includes the take reports. Verified with
  `test:xr:pointing` on macOS and pipeline shard 1 (6/6) under x86_64 emulation.

### B-022 — Recorded floor is not the viewer's floor (feed cloche, AR placement)

- **Area:** `apps/viewer-web` (feed cloche, R3F AR); same pattern on
  `feature/viewer-xr-interface` (`features/xr/hologramAssets.ts` `standOnFeet`)
- **Severity:** P1 (every capture with a scene; a recorded person stands on the floor)
- **Observed:** 2026-10-25, reported by the user on https://holoim-viewer.pages.dev
- **Evidence:** the floor check in `e2e/bubble-capture.pipeline.spec.ts` on a
  real capture export: feed cloche foot 2.77 m below the recorded floor; AR
  recorded floor 12.5 m above the placement surface. Live uploads are
  consistent (ground 3–15 cm under the foot bones), so export is not at fault.
- **Expected:** the capture scene's ground under the author is the floor the
  viewer uses: the cloche's foot and shade on it, and in AR, it on the room floor.
- **Reproduction:** open a capture with a scene in the feed (the dome's foot
  sits under the terrain, so the grass reads at mid-height of the hologram) or
  in AR (the author floats far above the room floor). AR stood the model on the
  lowest point of the whole scene bubble (terrain flanks, the 6 m bubble
  sphere); the cloche stood on the lowest drawn point inside the bubble.
- **Fix:** `7e67238c82cc`. The recorded floor is the `RecordedAvatar` origin
  (capture stands it on the ground under the author). AR no longer lifts by
  scene bounds when a file has one and sizes by the person, not the scene;
  `fitCloche` takes `floorY` and fits the dome to what is above it, in the
  feed (world floor) and AR (the group's origin). Validation: the floor check
  in `e2e/bubble-capture.pipeline.spec.ts` (cloche foot and AR placement within
  5 cm of the recorded floor; before: 2.77 m and 12.5 m), `verify:agent`,
  `test:e2e:mocked`, `test:e2e:pipeline`. Not fixed on
  `feature/viewer-xr-interface`: `standOnFeet` there grounds on the whole
  scene and needs the same rule when that branch merges.
  The recorded ground below the author's floor (slopes, water) stays visible
  under the dome and below the room floor, unclipped (user decision, 2026-10-25).
  Superseded in the feed by B-033 (user decision, 2026-10-27): there the dome
  wraps that ground too, its foot on the lowest drawn ground; AR keeps the
  recorded floor on the room floor.
- **Physical:** 2026-10-26, after checking desktop and an iPhone (the feed
  and Quick Look), the user: "i think we fixed b022". AR placement on a
  Quest or an Android phone is Unverified, skipped by the user's choice (no
  Android device; the Quest is away).

### B-026 — Emulated clicks and taps are now and then lost when frames are slow

- **Area:** `apps/viewer-web/e2e/xr-viewer.spec.ts` (`rayClick`, `phoneTap`), IWER input on IWSDK's pointers
- **Severity:** P3
- **Observed:** 2026-10-26, hosted CI run 40406523825 and `scripts/ci-emulate.sh`
- **Evidence:** a ray click on Play, Recenter or a shelf tile, or a phone
  tap, changes nothing about 1 time in 10 on a 2-CPU runner or at load 20
  locally; the same step passes on retry. Timing the press by rendered
  frames (in a frame callback, by the renderer's counter, or held in the
  page) lost more clicks than the 80 ms press and sometimes selected a tile
  twice, so the cause is still unknown. The spec now presses again, keyed on
  the target state, at most twice (`pressFor`), and reports a
  `clickRetries` annotation per test.
- **Cause:** IWSDK's ray stamps a press and its release with the render
  loop's frame time and counts a press longer than 800 ms as no click (the
  phone bridge: 500 ms of real time). The spec pressed and released on
  wall-clock sleeps, so the press lasted at least one frame, and on a
  loaded 2-CPU machine one emulated frame lasts 0.5–1.3 s. Its other waits
  had the same flaw: a 700 ms stick hold slid one 50 ms step (CI's `slid
  0.160 m`), a button aimed before its reach row had opened and laid out
  was missed (CI: recenter and the gallery's Play), and a fade could finish
  between two sampled frames. Separately, audio and motion ran on separate
  clocks: the container's audio clock ran 2% slow, 77 ms behind after 4 s.
- **Expected:** one emulated press is one click. Unknown whether real
  devices drop inputs this way too (HANDOFF device checks).
- **Reproduction:** run the VR gallery or locomotion test with `--repeat-each=3` at load 20 with `pressFor`'s retries removed.
- **Fix:** branch `claude/xr-viewer-spec-flake-e86824`. The dev probe
  counts XR frames and the spec waits on them: a click presses on one
  frame and releases on the next with the emulated rays' long-press rule
  lifted (the spec drives the controls, not that rule), a phone tap lands
  within one frame, buttons are aimed once their row has settled, stick
  holds, the fade and the teleport aim hold for frames, VR runs on a
  480×270 canvas, and `pressFor`'s retries are gone. Product: the playback
  system restarts audio from the clip clock once it drifts over 30 ms, and
  the probe samples the audio offset on the clip clock's frame.
  The gallery's timeline seek is read on a held clock (a playing clock
  steps a whole frame's delta past a ±8% window), and the slow steps have
  time budgets sized for 1.4 s frames. Validation: `xr-viewer.spec.ts` 8/8
  in six consecutive local runs at load 16–39 (6.5–12.5 min) and the last
  two `scripts/ci-emulate.sh` runs (15.4, 15.2 min; amd64 on arm64, about
  1.4 s a frame). Earlier container runs failed only on what was then
  fixed: the seek window, preview loads past 15 s, and two test budgets.
  `verify:fast` for `@holoim/web`. Still a device question: a
  press spanning a frame hitch over 800 ms is no click (HANDOFF).

### B-027 — Three immersive viewer checks fail on hosted runners

- **Area:** `apps/viewer-web/e2e/xr-viewer.spec.ts` "VR gallery:", "VR foot controls:", "VR locomotion:" (and, once split from locomotion, "VR recenter after moving:")
- **Severity:** P2
- **Observed:** 2026-10-26, CI runs 40406523825 and 40436776761 on `main`
- **Closed:** 2026-10-26, with B-026 on branch `claude/xr-viewer-spec-flake-e86824`
- **Cause:** B-026: the spec held its input for wall-clock time while IWSDK
  reads it on frame time, so a slow runner lost clicks and long frames
  stretched the locomotion slide past its window.
- **Fix:** the spec waits on rendered frames (B-026). The four checks keep
  their own CI job, `xr-viewer-vr` (`test:e2e:xr-viewer-vr`), now without
  `continue-on-error` and back in the CI Gate.
### B-030 — Quick Look conversions fail while production's shared CPU is throttled

(Filed as a second B-022, which `349b5e9` and the comment in
`usdz-worker.ts` still call it; renumbered 2026-10-26, and again to B-030 on
2026-10-27 because AR recording had filed B-028 meanwhile. B-022 is the floor
bug above.)

- **Area:** `apps/viewer-api` USDZ worker and `rebuild:usdz` (`glb_to_usdz.py`'s 100 s alarm, the converter's 120 s limit)
- **Severity:** P2
- **Observed:** 2026-10-25, during the production ql3 rebuild
- **Evidence:** after a few minutes of sustained conversion and inspection
  on `holoim-api` (shared-cpu-2x), the long take `cmvmig68e0000oejsj9pd83rz`
  converted past 100 s three times (12.6 s on a laptop) and its inspection
  ran past 900 s (75 s on a laptop): Fly's shared CPU drops to its baseline
  once the burst balance is spent. The record went to `failed`, so Quick
  Look returned 202 until a later request re-queued it on a recovered CPU.
- **Expected:** a conversion that fails only because the CPU is slow is
  retried later, not marked failed; or the limits follow the work.
- **Reproduction:** drain the burst balance (several conversions in a row,
  or the rebuild with both inspections), then request
  `/api/holograms/<id>/usdz` for a long take whose preview is not current.
- **Fix:** the worker now tells timeouts apart from real failures
  (`isUsdzConversionTimeout` in `usdz-converter.ts`: the converter's
  "exceeded 100 seconds" stderr, `ETIMEDOUT`, or a `SIGTERM` kill). A
  timed-out record stays `processing` with a fresh claim time and the
  reason kept in `usdzError`, so the stale-claim path reclaims and retries
  it after `USDZ_STALE_CLAIM_MS` instead of parking it at `failed`; genuine
  failures still go to `failed`. Regression test "defers timed-out
  conversions for a later retry instead of failing them" in
  `apps/viewer-api/test/hologram-routes.test.ts` failed before (`failed`)
  and passes after, including the retry succeeding once the claim goes
  stale. `pnpm --filter @holoim/api run verify:fast` passes (26 tests).
  The one-off `rebuild:usdz` keeps its journal + `--retry-failed` flow,
  where a timeout leaves the old preview served.

### B-021 — The AR bubble render check sometimes times out waiting for the card

- **Area:** `apps/viewer-web` e2e (`test:xr:viewer`)
- **Severity:** P3
- **Observed:** 2026-10-24
- **Evidence:** `e2e/ar-bubble.spec.ts:70` fails at
  `toHaveAttribute("data-model-state", "rendered")` after 5 s with
  `"ready"`: 1 of 12 repeats on `main` (`eebf013`) and 3 of 18 on the
  slice 0/1 branch of `docs/features/ui-redesign.md`, with other sessions
  loading the machine.
- **Expected:** the card renders within the wait every time, or the wait
  follows the work it waits on rather than a fixed 5 s.
- **Reproduction:** `VITE_IWER_SEM_SCENE=office_small XR_TEST_MODE=iwer npx
  playwright test e2e/ar-bubble.spec.ts:70 --workers=1 --repeat-each=6`
  from `apps/viewer-web`.
- **Fix:** the failing wait had moved into `waitForFeedCardPresented`
  (`apps/viewer-web/e2e/bootstrap.ts`) and still used Playwright's 5 s
  default, which B-018's 12–16 s software-GL first frames cannot meet
  under load. It now polls with `FEED_CARD_RENDERED_TIMEOUT_MS` (30 s,
  matching the pipeline specs' waits for the same state), so it returns
  as soon as the card renders; the same constant covers the identical
  wait in `hologram-feed.spec.ts`. Verified: `test:e2e:mocked` 19/19,
  the ar-bubble test 6/6 on `--repeat-each=6`, and viewer-web
  `verify:fast` (lint, typecheck, 40 unit tests).

### B-023 — The live API rejects Pages preview origins

- **Area:** `holoim-api` CORS (`WEB_ORIGINS` secret, `apps/viewer-api/src/lib/cors.ts`)
- **Severity:** P3
- **Observed:** 2026-10-26, verifying the GLB probe fix on a Pages preview
- **Evidence:** `curl -H "Origin: https://bug-glb-probe-cache.holoim-viewer.pages.dev"
  "https://holoim-api.fly.dev/api/holograms?limit=1"` returns no
  `access-control-allow-origin`, so a preview's feed fails with a CORS
  error. `isAllowedWebOrigin` does match wildcards, so the secret most
  likely lacks the `https://*.holoim-viewer.pages.dev` entry that
  `docs/DEPLOYMENT.md` sets (not checked: secret values are not readable).
- **Expected:** previews at `*.holoim-viewer.pages.dev` load the live feed.
- **Reproduction:** the curl above; or open any preview deploy of the viewer.
- **Fix:** the API now allows this project's Pages preview hosts itself,
  without the secret: `isAllowedWebOrigin` accepts exactly one label under
  `holoim-viewer.pages.dev` or `holoim-capture.pages.dev` over HTTPS
  (`apps/viewer-api/src/lib/cors.ts`). `test/cors.test.ts` drives the built
  app with simple and preflight requests: preview deploy and branch origins
  get `access-control-allow-origin`, while `evil.pages.dev`,
  `holoim-viewer.pages.dev.evil.com`, nested labels, `http:` and ports get
  none. The secrets are unchanged.

### B-029 — The portal tilt check cannot find the pressed tilt toggle

(Filed as a second B-022; renumbered 2026-10-26. B-022 is the floor bug above.)

- **Area:** `apps/viewer-web` e2e (`test:portal`, part of `verify:pr`)
- **Severity:** P2 (fails `verify:pr` on `main` for every branch)
- **Observed:** 2026-10-25
- **Evidence:** `e2e/portal.spec.ts:109` ("phone › tilt") clicks "Look
  around by tilting the phone", then finds no button named "Stop looking
  around by tilting" within 5 s. It fails every run on `main` (`31c082a`)
  and on `02d0282`, the redesign commit with "fewer controls", so it
  arrived with that commit. Unknown whether the toggle itself broke or
  only the check's expectation is stale.
- **Expected:** tilting the phone can be turned on and off from the card,
  and the check passes.
- **Reproduction:** `VITE_IWER_SEM_SCENE=office_small XR_TEST_MODE=iwer npx
  playwright test e2e/portal.spec.ts -g tilt` from `apps/viewer-web`.
- **Closed:** 2026-10-26, not reproducible
- **Validation:** the check passes alone at every commit it was said to fail
  on and around them: `02d0282`, `31c082a`, `e413c26` and its parent (1 of 1
  each), and `main` at `b4de940` (3 of 3, `--repeat-each=3`), all on private
  ports (3675/3676/5675). CI's "Portal view end-to-end" job, which runs it,
  passed on `main` (run 40282648462). The toggle's names in
  `controlNames.ts` are unchanged since slice 3. Unconfirmed explanation: the
  failing runs reached another agent's dev server on the shared default ports.

### B-031 — The camera-take loop check times render jitter, not playback

- **Area:** `apps/viewer-web` e2e (`camera-take.pipeline.spec.ts:453`, the
  pipeline shard of CI)
- **Severity:** P1 (fails `main`'s CI, so nothing deploys)
- **Observed:** 2026-10-27, CI run 40455936695 on `a8dc19b`
- **Evidence:** "time passes as the wall clock does across each wrap"
  received 0.085 s against `CLOCK_TOLERANCE_S` 0.08; the two later tests in
  the file fail only because this one left no take. `sampleLoop` compares,
  frame by frame, the mixer's advance with `performance.now()` read in its
  own `requestAnimationFrame` callback. The mixer advances by the R3F
  clock's delta, read in R3F's callback before it renders, so each sampled
  interval also carries the change in that frame's render time: on a 2-CPU
  runner one slow frame next to a fast one exceeds 80 ms while playback
  runs at real speed.
- **Expected:** the check fails when playback runs at the wrong speed or
  wraps at the wrong length, and not when frames take uneven time.
- **Reproduction:** `scripts/ci-emulate.sh pnpm --filter @holoim/web exec
  playwright test e2e/camera-take.pipeline.spec.ts --workers=1` with
  `RUN_E2E_PIPELINE=1 XR_TEST_MODE=iwer`.
- **Fix:** `sampleLoop` samples inside the card's `mixer.update` for the
  watch (an own-property wrapper, removed when it ends), so each step pairs
  the mixer's advance with the wall clock read at that update, free of the
  frame's other renders. The per-step bound stays 80 ms: it still shows a
  hold, pause or jump at a wrap. A new rate check (the clip's unwrapped
  advance against the wall clock over the whole watch, within 2%) catches a
  wrong playback speed, which no per-step bound at real frame rates could.
- **Validation:** in `scripts/ci-emulate.sh` the unchanged check failed
  (0.240 s); the fixed spec passed 20 of 20 (`--repeat-each=5`, worst step
  error 3.5 ms, rate 1.00015). Native: worst 0.2 ms, rate 1.00002. A
  mutation run with the mixer at 1.05× passed the per-step check and failed
  the rate check (1.0500×).

### B-032 — A 1 s phone hold on TargetA came out "too brief" on CI

- **Area:** `apps/capture` AR recording (`ar-record` XR check, `marks-a`;
  `PointResolver.ts` `rejectReason`, `POINT_DWELL_SEC` 0.4 s)
- **Severity:** P1 (failed `main`'s Capture XR shard 1, so nothing deploys)
- **Observed:** 2026-10-27, CI run 40460444582 on `2f3067a`
- **Evidence:** `hold-on-target-a` (`phoneHold`, 1000 ms of wall time) made no
  link: the resolver's unlinked runs end with `"too brief"`, so the take had 2
  links, and the check paired the walking hold (12.083–12.683 s) with the
  stationary one's touch (11.233–11.533 s). The run recorded 789 camera keys;
  three emulated shard runs (`scripts/ci-emulate.sh`, `XR_SHARD=1/2 pnpm run
  test:xr:capture`) recorded 942–978 and passed, so the hosted runner was
  slower than the emulation and the failure did not reproduce. The same job
  passed on `a8dc19b`.
- **Expected:** a 1 s hold on a target makes its link whatever the frame rate,
  or the check says why it cannot; if a slow phone can lose a deliberate mark,
  that is a capture defect, not only a check's.
- **Reproduction:** two causes, each reproduced on demand. (1) The check: under
  the manual clock it advanced the take 150 ms per touch step, so a slow host
  fit fewer steps into the 1 s wall-clock hold; with every step slowed 350 ms,
  `marks-a` lost all three holds as "too brief". A 6x CPU throttle did not
  reproduce it: it slows the page, not the steps. (2) Capture: at about 4 fps
  on the realtime clock, with the lift delivered before the frame's callbacks
  (as Chromium fires XR input events), a 507 ms hold left no hold at all (no
  step came between the 300 ms delay ending and the lift), and a 1 s hold's
  span ended a frame early (0.77 s), stamped with the previous step's time.
- **Fix:** `ScreenHolds` judges a lift as a step would: a finger down past the
  hold delay and inside the slop at the lift holds then, even when no step saw
  the delay end (so a Stop before the next step still closes it), and the next
  step, the lift's own frame, ends the hold; a cancelled touch (pinch, session
  end) still closes at once. The slop at the lift compares the touchdown and
  lift directions in the viewer's own frame (`ScreenTouchEnd.viewDirection`,
  new, read from the lift event's frame), because that frame has no viewer
  pose of its own. The independent verifier (Codex) found three faults in
  earlier versions, each now covered by a scenario that failed on that
  version: a finger that slid past the slop as it lifted became a hold, a Stop
  before the next step lost the hold, and a phone turned in the lift's frame
  read as finger movement. The check advances the take by at least the wall
  time since its last step while a finger is down, as a phone's clock runs. A
  new `marks-low-fps` phase holds on TargetA at about 4 fps on the realtime
  clock with browser-order lifts (`phoneFingerUp(page, { aheadOfApp: true })`,
  new in the shared phone harness, with `at` and `headPose`): 0.5 s and 1 s
  holds and one whose phone turns 4 degrees as it lifts each link, spanning
  the touch within a frame, and a finger that slides 100 apx as it lifts makes
  none. The half-second hold failed before the fix; the slowed `marks-a`
  passes with the new stepping; all 16 `ar-record` phases pass. Inferred
  pointing's dwell is unchanged: it runs in a headset at 72 Hz or more, where
  a frame is under 14 ms.

### B-033 — The feed cloche wraps only the avatar on a take that starts on a hilltop

- **Area:** `apps/viewer-web` feed cloche (`HologramCardCanvas.tsx`),
  `packages/xr-ui-core` `fitCloche`
- **Severity:** P1 (every take whose ground falls away from the author)
- **Observed:** 2026-10-26, reported by the user on
  https://holoim-viewer.pages.dev (`cmvmm7i6q0000oeju1y8pu7eo`,
  "avatar-recording-1792859402009")
- **Evidence:** the take starts on a hilltop (recorded floor y 21.33) and walks
  3.6 m downhill in a 6 m bubble. B-022's fit kept only the points at or above
  the recorded floor: 562 of 1262, which left the author's own points, so the
  dome was 2.0 × 2.0 m inside a 12 m bubble of scenery. A take on flatter
  ground (`cmvo1tcvc0000oejtzuhpu726`) lost less and still looked whole.
- **Expected:** the halo wraps the whole scene the bubble draws, not the avatar.
- **Fix:** the feed fits the cloche to everything drawn, its foot on the
  lowest drawn ground (user's choice, 2026-10-27, from both renders of this
  take). With a floor (AR and the XR viewer, the room floor), `fitCloche` lifts
  points below it onto the floor instead of dropping them, so they still widen
  the foot. A camera take keeps its set's origin as the feed's floor, as
  `e2e/camera-take.pipeline.spec.ts` requires. The take's dome is now 11.7 × 10.6 m. Validation: the floor check in
  `e2e/bubble-capture.pipeline.spec.ts` now requires the feed's foot on the
  lowest drawn ground, never above the recorded floor, and every drawn point
  of the recorded scene under the glass; AR's foot stays on the recorded floor.

### B-034 — The viewer's deploy health check fails on Pages' switchover

- **Area:** `.github/workflows/ci.yml` and `deploy.yml`, the Pages health checks
- **Severity:** P2 (marks a good deploy as failed and turns the CI gate red)
- **Observed:** 2026-10-27, CI run 40576218115 on `main` at `d83b0a3a3258`
- **Evidence:** wrangler printed "Deployment complete" at 20:30:00.21 and the
  health check's single `curl -fsS` ran at 20:30:00.37 and got a 500. The site
  and that deployment (`0ea600cc.holoim-viewer.pages.dev`) answered 200
  minutes later, with the feed snapshot in the page. The feed function
  (`apps/viewer-web/functions/index.ts`) never calls the API and serves the
  plain page on any error of its own, so the 500 came from Pages moving the
  `holoim-viewer.pages.dev` alias to the new Functions bundle.
- **Expected:** a deploy that serves its page passes; a site that stays down fails.
- **Fix:** all four Pages health checks (viewer and capture, in `ci.yml` and
  `deploy.yml`) use `curl --retry 6 --retry-delay 5 --retry-all-errors`, so
  they wait up to 30 s. Validation: the same command against a local server
  that answers 500 twice and then 200 exits 0 on the third request, and
  against one that always answers 500 exits 22 after seven tries.

### B-035 — A fresh visit lands on the last hologram instead of the newest

- **Area:** `apps/viewer-web` feed (`FeedPage.tsx`), edge first page (`functions/index.ts`)
- **Severity:** P1 — the feed opens on the wrong hologram
- **Observed:** 2026-10-27, on the deployed viewer (desktop browser, fresh load)
- **Evidence:** With an edge snapshot that holds only the oldest hologram and
  the live API holding five, the deployed feed ends at `scrollTop` 2880 of a
  720 px card (card 5 of 5); a snapshot missing the newest one or two lands
  one or two cards down. Scroll snapping holds the card that was snapped when
  the live list inserts newer cards above it; `overflow-anchor: none` does not
  change it.
- **Expected:** A reader who has not scrolled stays on the newest hologram when
  the API's list replaces the edge snapshot.
- **Reproduction:** Serve `/` with a `__HOLOIM_FEED__` older than the API's
  first page and load it.
- **Fix:** The feed returns to the top when a new first card arrives while the
  reader is still at the top (`useStayOnNewest`); a reader who has scrolled
  keeps their card. The edge-snapshot test in `e2e/hologram-feed.spec.ts` now
  requires the newer card in the viewport and the feed at the top; it fails
  without the fix.

### B-020 — Capture's height check is not repeatable

- **Area:** `apps/capture` XR checks (`test:xr:height`)
- **Severity:** P3
- **Observed:** 2026-10-24
- **Evidence:** two runs of `main` (`eebf013`) with
  `XR_CHECK_CONCURRENCY=2` give `output/ci-xr-height/height-report.json`
  positions up to 0.45 mm apart (`baseWorldY`, sensor and bone positions),
  found while comparing the slice 0 port in
  `docs/features/ui-redesign.md`. The check still passes.
- **Expected:** identical reports, as `AGENT_CONTRACT.md` says of the XR
  checks; `compare-xr-reports.ts` tolerates 1 mm in this file meanwhile.
- **Reproduction:** run `pnpm --filter @holoim/capture run test:xr:height`
  twice and compare the two output folders with
  `node --import tsx scripts/compare-xr-reports.ts`.
- **Fix:** The check loaded the page on the real-time clock and only
  switched to the manual clock before its baseline, so the character's
  settling slide (up to 0.45 mm) depended on how long the page ran
  before that, which varies with host load. The page now loads with
  `?manualClock=1`, like the other replay checks, so it never ticks on real
  time. Three back-to-back runs give byte-identical reports, and
  `compare-xr-reports.ts` no longer tolerates differences in this file.

### B-036 — An object search can take 20 s when one Poly Pizza download stalls

- **Area:** `apps/viewer-api` object search (`src/services/polypizza.ts`)
- **Severity:** P2 — Find shows nothing for 20 s on some searches
- **Observed:** 2026-10-28, on the deployed API
- **Evidence:** New searches for "sofa" and "teapot" took 20.6 s and 20.5 s
  (Fly logs: `responseTime` 20288 ms and 20212 ms), while "chairs", "lamp" and
  "guitar" took 0.9–1.05 s. Poly Haven alone answered "sofa" in 2.0 s and had
  no "teapot" results, so the wait was Poly Pizza's: its search downloads and
  vets every candidate before answering, and one stalled download held it for
  the 20 s fetch timeout.
- **Expected:** A search answers within a couple of seconds even when one
  model's file host is slow.
- **Fix:** Poly Pizza's search answers at a 2 s deadline with the models that
  have passed vetting (unless none has yet, when it waits for the first) and
  keeps vetting the rest, so a repeated search lists them. Validation: the new
  stalled-download tests in `test/object-routes.test.ts` (the deadline test
  fails without the fix), and the same "chair" search with a 20 s stall took
  20.1 s before and 2.0 s after, with the same six results.

### B-025 — Portal "desktop freeze" check finds the feed back at the top

- **Area:** `apps/viewer-web/e2e/portal.spec.ts` ("desktop freeze: … scrolling away resets"), portal scroll capture
- **Severity:** P3
- **Observed:** 2026-10-26, on `main` at `ac700f0f`
- **Evidence:** `expect(await feedScrollTop(page)).toBeGreaterThan(0)` at
  `portal.spec.ts:408` receives 0. Fails 3 of 3 on `main` when the whole
  `portal.spec.ts` runs (`--repeat-each=3`, one worker), passes 3 of 3 when
  the test runs alone. The paused card's capture may undo the instant
  `scrollIntoView` before the reset lands.
- **Expected:** scrolling to the next card from a paused card stays there.
- **Reproduction:** `E2E_BASE_URL=https://localhost:3274 E2E_API_PORT=3101 VITE_IWER_SEM_SCENE=office_small XR_TEST_MODE=iwer pnpm --filter @holoim/web exec playwright test e2e/portal.spec.ts --repeat-each=3 --workers=1`
- **Closed:** 2026-10-28
- **Cause:** a real product bug, not test-order pollution. In `freeze`, a
  mouse drag on a playing card scrolls the feed; on release a settle
  suspends snapping, glides to the card and waits up to 800 ms for the
  glide's `scrollend`. A drag that left the feed on its card had no glide,
  so no `scrollend` came, and the 800 ms fallback then put the feed back on
  that card, undoing any scroll away made in between. The whole spec runs
  fast enough on a warm server to land inside that window; alone it did not.
- **Fix:** a release that leaves the feed on its card lands at once
  (snapping back, nothing pending), and a wheel or key in the feed during a
  settle takes it over instead of being pulled back
  (`usePortalTriggers.ts`). The new `portal.spec.ts` check "desktop freeze:
  scrolling away just after a drag on a playing card stays scrolled" fails
  without the fix (feed back at 0) and passes with it; the whole spec passed
  27 of 27 (`--repeat-each=3`, one worker).

### B-037 — AR recenter click sometimes misses on a hosted runner

- **Area:** `apps/viewer-web/e2e/hologram-feed.spec.ts` ("AR places the model on a surface … recenter places again"), `rayClick`
- **Severity:** P2 (fails CI and holds back the viewer deploy)
- **Observed:** 2026-10-28, run 40617371918 (viewer shard 1/4), on `931710be7bbd`
- **Evidence:** the first placement anchors at 8.9 s; after `recenterFromFoot`
  no placement with a higher sequence arrives in 15 s
  (`hologram-feed.spec.ts:463`). Passed 8 of 8 in `scripts/ci-emulate.sh`
  (alone ×5, the whole shard ×3) and on runs 40612369043 and 40616950365.
  Likely cause: `rayClick` presses and releases the trigger one real frame
  apart, and IWSDK counts a press held past 800 ms of frame time as no
  click, so one long frame on a slow runner drops the Recenter select.
- **Expected:** the press and release land deterministically: step the page
  clock (as the xr-viewer checks do) rather than ride real frames.
- **Reproduction:** a 900 ms real-time stall between the press and the
  release in `rayClick` (what one long runner frame looks like to IWSDK)
  fails the test locally with the same signature at the same line.
- **Fix:** `rayClick` lifts the emulated rays' `clickThresholdMs`, as
  `xr-viewer.spec.ts` does since B-026: any press and release on one target
  is a click, whatever the frame times; the spec drives the controls, not
  IWSDK's long-press rule. Stepping a frozen page clock (the suggested fix)
  also passed, but installing the clock before the feed loads let the feed's
  reach controls fold (`tokens.glyph.idleAfter`) before Playwright's click on
  View in your room landed on a slowed page, a new race. With the fix, the
  900 ms stall passes locally and in `scripts/ci-emulate.sh` (×2), the test
  alone passes 5 of 5 there, and the whole viewer shard 1 passes 2 of 2.

### B-038 — Phone "drag" check can leave the feed resting off a card

- **Area:** `apps/viewer-web/e2e/portal.spec.ts` ("drag (default): a swipe off the hologram scrolls …"), `scrollFeedToTop`
- **Severity:** P3
- **Observed:** 2026-10-28, on `bug/portal-freeze-scroll` (`46c523f0` + B-025 work)
- **Evidence:** once in 3 runs of the whole spec, `settleScroll` threw
  "feed scroll did not settle: 300, 300, 300, 300, 300" at
  `portal.spec.ts:190`: after the test stops a smooth glide to 300 with a
  tap and puts `scroll-snap-type` back, the feed stays at 300 instead of
  snapping to a card. Passed in the other 2 runs and in a later 3 of 3.
- **Expected:** restoring snapping lands the feed on a card (or the test
  returns it to a card itself) before `scrollFeedToTop`.
- **Reproduction:** `E2E_BASE_URL=https://localhost:3294 E2E_API_PORT=3121 VITE_IWER_SEM_SCENE=office_small XR_TEST_MODE=iwer pnpm --filter @holoim/web exec playwright test e2e/portal.spec.ts --repeat-each=3 --workers=1` (intermittent)
- **Closed:** 2026-10-28
- **Cause:** the test's own restore, not the product. The check turns
  snapping off and glides to 300 with a programmatic smooth scroll; the tap
  does not stop that glide, and snapping was put back after a fixed 400 ms.
  When the glide was still running (a loaded machine), Chrome finished it at
  300 and never re-snapped; snapping put back after its `scrollend` lands on
  a card every time (probe: mid-glide 2 of 2 stuck at 300, after `scrollend`
  2 of 2 at 0). The app itself only puts snapping back on a glide's
  `scrollend`, on its instant-landing fallback, or when a user scroll takes over.
- **Fix:** the check waits for the glide's `scrollend` before putting
  snapping back. The same spec's desktop wheel check also took a scroll
  that had not started yet for "settled at the top" under load (2 of 6 at
  load ~60); it now waits for the scroll to begin before settling. The
  whole `portal.spec.ts` passed 54 of 54 (`--repeat-each=6`, one worker),
  the drag check alone 8 of 8 at load ~45.

### B-036 — Knowledge live-update check fails after other browser suites

- **Note:** this number also labels the object-search entry above, filed a
  day later; this one is the Knowledge check cited in `ci-under-5m.md`.
- **Area:** `apps/knowledge/e2e/atlas.spec.ts` ("any docs Markdown is discoverable and live updates through atomic replacement and rename")
- **Severity:** P3
- **Observed:** 2026-10-27, `scripts/ci-emulate.sh` on `infra/ci-under-5m`
- **Evidence:** `toBeVisible` finds no element after the atomic replacement
  when `test:knowledge` runs after three viewer mocked shards in one
  container; passes 4 of 4 when it runs first (CI's order, viewer shard 4).
  Likely a file-watch event missed or late under load.
- **Expected:** the live update lands regardless of earlier load.
- **Reproduction:** `scripts/ci-emulate.sh bash -c 'VITE_IWER_SEM_SCENE=office_small pnpm --filter @holoim/web run test:e2e:mocked:shard1 && pnpm run test:knowledge'`
- **Fix:** No watcher event was missed. Logging chokidar's raw polls in the
  emulated run showed every edit, atomic replacement and rename reached Vite
  within 0.5 s, and the reload loaded the new content. Each live update is a
  full reload, and boot parsed all docs Markdown (about 1.2 MB) with remark
  before the first render. In the container after the viewer shards that took
  more than the 5 s `expect` budget: the failing trace showed the new module
  fetched 0.4 s after the write and no card 5 s later, and even the first
  `page.goto` took 7.8 s. The Vite plugin now computes each document's title
  and description in Node, cached per file so an update re-parses only the
  changed file, and the client parses a document's tree only when a page reads
  it. A local reload to the first card dropped from about 1,230 ms to 80 ms.
  The reproduction plus two further `test:knowledge` runs in the same container
  all passed.

### B-024 — CI's pipeline shard can spend its whole timeout installing ffmpeg

- **Area:** `.github/workflows/ci.yml` pipeline job (`apt-get install ffmpeg`), `scripts/ci-emulate.sh`
- **Severity:** P2
- **Observed:** 2026-10-26, runs for `4178f157` and `da4a008b`
- **Evidence:** in both runs shard 1/2 never started its tests: the
  "Install Quick Look conversion dependencies" step pulled ffmpeg's ~90
  packages from `azure.archive.ubuntu.com` at minutes per package and the
  job hit `timeout-minutes: 20` (cancelled; CI Gate failed, deploy
  skipped). Shard 2/2 installed the same packages in seconds. The same
  tests pass locally in 5.2 min. Separately, `ci-emulate.sh` cannot run
  this suite: it installs Chromium through `@holoim/capture`, but the
  pipeline launches `chromium_headless_shell-1208`, which is missing.
- **Expected:** a slow apt mirror does not cancel the run; e.g. a
  static ffmpeg binary or a cached `.deb` set, and a step timeout so the
  failure names the install rather than the job.
- **Reproduction:** intermittent on hosted runners; see the two runs above.
- **Fix:** `scripts/ci-ffmpeg.sh` installs pinned static ffmpeg and ffprobe
  (eugeneware/ffmpeg-static `b6.1.1`, ffmpeg 7.0.2; `inspect_usdz.py` needs
  ffprobe), checked against their sha256 and kept in `actions/cache`, so no
  apt mirror is on the path: a warm install takes about 2 s. It runs as its
  own "Install ffmpeg" step with `timeout-minutes: 2` in the pipeline and
  Quick Look tool jobs, so a stall names the install. `scripts/ci-emulate.sh`
  ran whatever `node:24-bookworm` the host had pulled, with one Playwright
  volume for every architecture: it held an arm64 `chromium-1208` beside an
  x86 headless shell, each marked installed, so neither was redone. It now
  pins `linux/amd64` like the runner, names its architecture-specific
  volumes per platform, installs the viewer's Chromium and headless shell and
  launches one before the command, and uses the same pinned ffmpeg. Every
  pipeline shard passes inside it.

### B-028 — A take drops set geometry whose vertices are far apart, such as a large floor

- **Area:** `apps/capture/src/recording/SceneBubbleSampler.ts` (`triangleInsideBubble`)
- **Severity:** P2
- **Observed:** 2026-10-25, while building AR recording (`docs/features/archive/ar-recording.md`)
- **Evidence:** the bubble clip keeps a triangle only when two of its
  vertices lie within 6 m of a sample. `fixtures/scenes/pointing-targets.gltf`'s
  `PointingFloor` is a 14 m box with 12 vertices, so no triangle qualifies:
  `output/ci-marks/desktop.glb` and `controllers.glb` (performer takes, the
  same code as `main`) and the camera take `output/ci-ar-record/phone-a.glb`
  hold `TargetA` and `TargetB` but no floor. The capture view shows the floor
  under the author.
- **Expected:** set geometry the take stood on or near is kept whatever its
  tessellation (for example, a triangle is kept when it comes within the
  radius of a sample, not only its vertices).
- **Reproduction:** `pnpm --filter @holoim/capture run test:xr:marks`, then
  list the node names of `apps/capture/output/ci-marks/desktop.glb`: there is
  no `PointingFloor_RecordedBubble`.
- **Fix:** `triangleInsideBubble` keeps a triangle when its closest point
  lies within the radius of a sample (any vertex inside settles it cheaply;
  otherwise a box rejection, then `Triangle.closestPointToPoint`). A kept
  triangle that reaches past the bubble with an edge over 1 m is split by
  midpoints (up to six levels) and only the pieces inside are kept, so a
  coarse floor ends about a metre past the bubble, as a dense one always
  did; the viewer still clips drawing to `RecordedBubbleSphere`. Each
  clipped mesh now carries only the vertices its triangles use (split
  vertices blended from their source triangle), where before it carried
  the source's whole vertex buffer, so its bounds are the kept geometry's.
  The marks check now requires `PointingFloor_RecordedBubble` in every
  phase's take and the AR record check in `phone-a`/`phone-b`; ar-record's
  floor hold, which had "no referent" only because the floor was missing,
  now names the floor with a highlight radius (four links, four
  no-referent holds).
- **Framing rule (user's call, 2026-10-28):** a camera take's feed card
  centres the dome, and the dome wraps the whole floor the take keeps, so
  the standing set sits small above the card's middle rather than being
  framed on its own ("A: whole floor", chosen over framing the standing set
  with the floor running out to the card's edges). `camera-take.pipeline.spec.ts`
  checks that the set's drawn vertices lie inside the viewing box and that
  the dome's middle (where the card aims), not the set, is centred.
- **Validation:** `test:xr:marks`, `test:xr:ar-record`, `recording` and
  `terrain` pass, as do the camera-take pipeline spec and `verify:pr`; a
  proof video replays a take in the viewer feed with its floor.

### B-039 — The face XR check fails intermittently: the page has no IWER gaze device

- **Area:** `apps/capture/scripts/ci-face-playwright.ts` (eye-gaze sweep), IWER device setup
- **Severity:** P2 (it breaks `verify:pr`'s `test:xr:smoke`)
- **Observed:** 2026-10-28, while verifying `feature/object-resize`. The check fails the same way on `origin/main` (`69f0795382b9`), in a clean worktree.
- **Evidence:** `page.evaluate: TypeError: Cannot set properties of undefined (setting 'connected')` at `ci-face-playwright.ts:230`, because `window.IWER_DEVICE.gaze` is undefined. Every other check in `test:xr:smoke` passes.
- **Intermittent:** the same check passed in a later `test:xr:smoke` run of the same day (ports 5295/5296/3295), so the gaze device is sometimes there.
- **Expected:** the face check's eye-gaze sweep finds a gaze device, or it sets one up.
- **Reproduction:** `cd apps/capture && pnpm run test:xr:face`.
- **Root cause:** `waitForServer` accepted any HTTP 200 from the port, even when
  the server it had just started lost the port (`--strictPort` exit) to another
  run's server. When that was a Quest 3 default build, the face check got a page
  with no gaze device. Reproduced deterministically with a stub server holding
  the port: `waitForServer` accepted it.
- **Fix:** `startTestBuildServer` pipes the server's stdout and exposes `listening`,
  resolved when Vite prints its `Local:` line (only after this process holds the
  port); `waitForServer` waits for it, so a lost port now fails fast with
  "Process exited before readiness check passed".
- **Evidence:** stub-server repro now rejects; `test:xr:face` passed 10 of 10 on
  the rebased branch (and 7 of 7 before the rebase); `test:xr:smoke` capture checks
  pass; `verify:pr` exits 0 on `a86fd2c23163` plus the fix (viewer e2e 30 passed).
  Closed 2026-11-09 by the fix commit on branch `claude/b039-face-gaze-84de5a`.
- **Harness note:** the viewer pipeline and knowledge e2e hardcode default ports
  (`E2E_BASE_URL` 3174, `E2E_POLYHAVEN_PORT` 3199, `E2E_CAPTURE_URL` 5175,
  `KNOWLEDGE_E2E_PORT` 4176); parallel sessions must set all of them.
- Follow-up (2026-11-10): the first push to `main` failed both capture XR
  shards with "Server did not become ready". With `CI` set, Vite colours its
  `Local:` line even into a pipe (`\x1b[1mLocal\x1b[22m:`), so the readiness
  match never fired; local runs print it plain. The match now strips colour
  codes first. Reproduced and fixed locally with `CI=1`: `test:xr` on capture
  passes in both modes.

### B-040 — The e2e shard check once listed two VR tests at other line numbers

- **Area:** `scripts/check-e2e-shards.mjs` (CI "Quality, unit tests and build")
- **Severity:** P2 (blocks deploy when it fires)
- **Observed:** 2026-11-10, CI run 42755796134 on `57d72f0`
- **Evidence:** the full mocked suite listed `xr-viewer.spec.ts:1574` and
  `:1690` ("VR locomotion", "VR recenter after moving"), while
  `test:e2e:xr-viewer-vr:shard2` listed the same titles at `:1831` and `:1964`.
  At that commit the file has them at 1574 and 1690, so the shard's listing
  reported other lines.
- **Expected:** every listing reports source lines, and the check passes.
- **Reproduction:** `PWTEST_CACHE_DIR=<a new empty directory> pnpm run
  check:e2e-shards` after a build, repeated. It failed 2 of 5 times from a
  cold cache on the merge of `feature/positional-audio` (once naming
  `spatial-audio.spec.ts:249` for a test at line 236, once 18 lines about
  `redesign.spec.ts`), and passed every time on a warm cache.
- **Closed:** 2026-11-10
- **Cause:** the check listed the full suite and every shard at once. On a
  cold transform cache one listing reported a spec's tests at other line
  numbers, most likely because it read a spec another listing had just
  compiled before its source map was there (inferred from when it happens;
  the cache files were not inspected). The check matches tests by
  `file:line:col › title`, so the same tests no longer matched.
- **Fix:** the full suite lists alone first, which fills the cache; the
  shards then list in parallel as before.
- **Evidence:** 14 of 14 cold-cache runs pass with the fix (each with a new
  `PWTEST_CACHE_DIR`). Not yet watched over several hosted CI runs.

### B-041 — Avatar object checks release props just over the 3 cm limit on `unreal-cm`

- **Area:** `apps/capture` avatar-formats suite (`scripts/ci-avatar-formats-playwright.ts`, `test:xr:avatars`)
- **Severity:** P2 (local suite only; hosted CI does not run `avatars`, so it fails on `main` unnoticed)
- **Observed:** 2026-11-10 on `main` `623e4645f986`; first seen by the locomotion retarget session, which also saw `reoriented-axes` and `no-fingers` fail their object checks
- **Evidence:** 3 of 3 runs fail with identical numbers, `unreal-cm: object check failed`:
  `desktop-object-bracket` "the put-down object was let go 0.0322 m above the floor (limit 0.03 m)",
  plus "walking into the resting object moved it only -0.0001 m along the walk (expected at least 0.1 m)";
  `desktop-mouse-object` 0.0324 m; `phone-touch-object` 0.0306 m. The other object checks pass.
  Report and frames in `apps/capture/output/ci-avatars/unreal-cm/object/`.
- **Expected:** a still release puts the prop down within 3 cm of the surface on every fixture, and walking into it moves it.
- **Reproduction:** `XR_AVATAR_ONLY=unreal-cm pnpm --filter @holoim/capture run test:xr:avatars` (about 160 s). Not yet rerun for `reoriented-axes` and `no-fingers`. Suspect: the palm-derived grip offset (`OBJECT_ON`) sits 0.3–2 mm too high on centimetre-scaled rigs, or the limit is too tight; the failed walk-into suggests the prop was not at rest.
- **Fix:** five causes, none of them the 3 cm limit (`ca93cf80fc3d`, `54dfc07eb5e6`):
  1. `unreal-cm` drop height: every rig's squat hand bottoms out and the prop is let go by timeout. The crouch bent only
     mapped spine bones, and `unreal-cm` maps chest to the inserted `spine_03` (4 cm above the default chest), so its
     unmapped `spine_02` stayed straight (torso 40.5° vs 42.2°). `AvatarRig` now shares each mapped bone's bend with
     the unmapped joints below it: drop 0.0233 m, still release 0.0234 m.
  2. Walk-into: the take lined the root up 9 cm left of the prop, so a shin 7.5 cm off centre missed it. It now aims
     the rig's own right shin. That exposed a character-controller snag. Rapier's combined down-and-across shape cast
     sometimes hit flat floor at time zero and stopped the avatar for a step. `CharacterMotor` retries a move
     cancelled on walkable floor only as across, then down. Contact speed now holds at 3.18 m/s, and the prop is
     shoved 1.2–1.6 m on every rig, including the default.
  3. `no-fingers` bat: a hand with unnamed finger joints had no palm collider. `AvatarColliders` now ends the palm at
     the centroid of the hand's child joints: 0.237 → 0.857 m/s.
  4. `no-fingers` throw: the harness sometimes runs two frames on one pose, and the newest-weighted release fit read
     the repeated last pose as a stop (2.40 vs 3.07 m/s). `ObjectPhysics.fitVelocity` drops a stalled last pose:
     3.02 vs 3.07.
  5. `reoriented-axes` surface "not at rest": the scenario's 3 m/s rig walk left the VR body solver's feet 3–4 m
     behind. Strides were clamped to the other, stranded foot, and the urgent step always picked the right foot,
     so the legs lay level behind the body at hip height and the dropped prop rested on them. `VrBodySolver` now
     measures a stride only from a foot within a stride of its slot, and steps the foot furthest behind first.
     The prop now touches the avatar for 3–8 steps instead of about 150, and it sleeps.
  Evidence: `test:xr:avatars` passes on all 17 fixtures (762 s, 2026-11-10).
  Residual, left on purpose: while the rig walks backwards at 3 m/s, about twice a room-scale walk, the feet still
  trail the body. Each catch-up swing is capped at 3 m/s on average. Thumbstick walking uses the clip-driven legs and
  is unaffected.

### B-045 — Creator sign-in never sends its email, and uploads do not need it

- **Area:** `apps/viewer-api/src/services/auth.ts`, `apps/viewer-web/src/features/auth`, `apps/viewer-web/src/features/upload`
- **Severity:** P1 (nobody can sign in on the live app)
- **Observed:** 2026-11-11, live viewer. Settings → "Email me a sign-in link" shows "Check your inbox", and nothing arrives.
- **Cause:** creator accounts shipped with a mailer seam and no mailer (`deliverMagicLink` only logged). Production sets no `AUTH_*` secret, so the request succeeded and the link went nowhere. The form also boxed one panel inside another, off the Upload sheet's fields.
- **Fix (`bug/creator-sign-in`):** `deliverMagicLink` sends through Resend (free tier) or Cloudflare Email Service and throws when it cannot, so the route answers 503 and drops the unsent token; the form says "sent" only after a send. The form reuses the Upload sheet's fields and word-and-glyph control. Uploads now need a signed-in account (API 401 otherwise; the Upload sheet shows sign-in), and are always credited to the account name. `showcase:upload` reads a session token from `HOLOIM_SESSION`. On a phone, a long feed notice (the empty feed) no longer covers the Settings chip, and the empty notice stays off Settings' sheet.
- **Closed 2026-11-11:** merged to `main` (`0e20b8c`) and deployed (API, viewer, capture). On the live app an anonymous upload answers 401, and a sign-in request for the user's address answered 202 and arrived in the inbox from `signin@mail.holostud.io` (not spam). CI's gate was red only for B-043's `bubble-capture` shard.
- **Operator setup (done 2026-11-11):** sending domain `mail.holostud.io` verified in Resend, `RESEND_API_KEY` and `AUTH_EMAIL_FROM` set as Fly secrets (`docs/DEPLOYMENT.md`, "Sign-in email").

### B-048 — AR views: a late anchor pulls the model back to a spot it left

- **Area:** `apps/viewer-web/src/features/ar/ARHologramModel.tsx` (`requestWorldAnchor`), reached through `/ar/:id?shell=r3f`, the fallback shell; and `apps/viewer-web/src/features/xr/placementSystems.ts` (`ArPlacementSystem.adoptAnchor`), the default IWSDK shell
- **Severity:** P3 (needs `createAnchor` to answer after a re-placement; both shells)
- **Found:** 2026-11-11 by a TLA+ model of the placement stage, then replayed against the real view
- **Cause:** `createAnchor`'s answer was accepted whenever the placement mode was set, so an anchor asked for at one spot was adopted after the model had moved. The frame loop then set the model to the anchor's pose. Two orderings:
  1. Placed on a surface, anchor pending, the viewer turns away and the visibility fallback puts the model in front of them, the anchor arrives: the model jumps back to the unseen surface spot, and the status reads `visibility-fallback` with `anchored: true`.
  2. Placed, anchor pending, Recenter places it again elsewhere, and the old anchor arrives after the new one (WebXR does not order the answers): the model jumps back to the first spot.
- **Fix, on `bug/ar-late-anchor`:** `anchorRequestEpochRef` counts placements; `clearActiveAnchor` (every re-placement, reset and anchor loss) and the visibility fallback bump it, and an answer from an older epoch is deleted instead of adopted. The other modes (`hit-test`, `plane-detected`, `floor`) place and anchor as before.
- **Replay:** `apps/viewer-web/e2e/ar-late-anchor.spec.ts` holds `XRFrame.createAnchor` open with a shim and steps exact frames (clock frozen). Before the fix, orderings 1 and 2 failed (model back at `[0, 1.299, -0.86]` from `[0, 1.38, 1.53]`, and from `[1, 0.129, -1.8]`); after it all three checks pass. Reports in `output/ar-late-anchor/` (`run-before.log`, `run-after.log`, `*.json`; ignored). Wired into `test:e2e:mocked` and its shard 1. `verify:agent` (lint, typecheck, unit tests) passes.
- **Model's second claim did not hold:** "an anchor overwrites a `locked` model, and anchored models get no monitoring". Replayed (the third check): the anchor resolves after the 45-frame lock, the stage label goes `locked` → `anchored`, and the model does not move (it was anchored at the spot it stood on). Nothing reads the label but the `data-placement-stage` attribute and `arController`, which treats both as placed, so there is no user-visible defect and no change was made. Frames spent with an anchor skip the visibility monitor, so looking away does not trigger the fallback (also pinned by the third check); that fits the placement being a point in the room the viewer chose. The model was wrong to treat `locked` as terminal: the code never said so. A device that answers `createAnchor` within a few frames never reaches the fallback for surface placements; that is by design, not a recorded requirement either way, so it is left as a note.
- **Default IWSDK shell, same defect (`bug/ar-late-anchor-iwsdk`, 2026-11-12):** `ArPlacementSystem.adoptAnchor` discarded an anchor only while the hologram was `searching` or gone, so an answer for a spot the hologram had left was adopted, and the frame loop then followed it. Three orderings, all replayed before the change:
  1. Floor tap (`placeAtTap`) after the first anchor was asked, the old anchor answers (before or after the tap's own): the hologram moved from the tapped `[0.6, 0, -0.2]` back to `[0, 0, -0.6]`. With the old answer last it also replaced the tap's anchor.
  2. Two-hand move after the anchor was asked, the old anchor answers during the move: after the hands let go and re-grounding ended, the hologram went from `[0.5, 0.77, -0.6]` back to `[0, 0, -0.6]`.
  3. Recenter has the same shape (an old answer arriving after the new placement) but was not replayed on its own; the change covers it, since it bumps the same count. No other path asks for an anchor.
  Fix: `ArRecordState.anchorEpoch`, as in the R3F view. A request remembers the count it was asked at; `invalidateAnchor` (tap, grab start, Recenter, forget) bumps it and lets go of the anchor, and `adoptAnchor` deletes an answer from an older count. Hit-test, floor, stage placements and anchored following are unchanged.
  Replay: `apps/viewer-web/e2e/ar-late-anchor-iwsdk.spec.ts`, the same `createAnchor` shim (patching `XRFrame` and `XRHitTestResult`), clock frozen, exact frames. Phone AR for the taps, Quest-style AR with two controllers for the hand move. Before the fix all three failed (`output/ar-late-anchor-iwsdk/run-before.log`, `run-before-grab.log`); after it all three pass (`run-after.log`, `*.json`; ignored). Wired into `test:e2e:mocked` and its shard 1.
  In IWER the first placement falls back to the floor (`hit-test-timeout`), so its anchor is the frame's `createAnchor`; a hit-test result's `createAnchor` (the `hit.createAnchor` call in `searchAhead`) is patched by the shim but was not exercised. It carries the same epoch.
- **Not done:** emulation (IWER) only, no physical headset or phone.
- **Closed 2026-11-12:** both shells fixed and replayed.

### B-047 — Hosted CI on `main` fails on a different browser test each push, so deploys are skipped

- **Area:** `apps/viewer-web` e2e (hosted CI shards), `apps/viewer-web/src/features/feed/HologramCardCanvas.tsx`
- **Severity:** P1 (the CI Gate failed, so the viewer, capture and API deploys were skipped; production stayed at `2fba1e6`)
- **Observed:** 2026-11-11, three pushes in a row (runs 43098856282, 43103556566, 43112916268).
- **Cause:** four separate causes. Each depended on how long a frame or the page load took on a loaded runner:
  1. `camera-take.pipeline.spec.ts`, "the initial is drawn in deep sea": counted centre pixels darker than a hard
     cutoff. The 18 px initial covers pixels in part, and where its edges fall on the grid moves ink between
     neighbours. Count on macOS 9, in Linux emulation 7, on CI 4 (threshold 6).
  2. `bubble-capture.pipeline.spec.ts`, "feed sphere follows recorded motion": the 1.5 s walk take moves only for
     its first 70%, and the looping feed was sampled from wherever the upload and load had left it. On a slow
     runner both samples could fall in the still tail.
  3. `spatial-audio.spec.ts`, "resumed, every source starts where the motion is": the motion time came from the
     last frame and the audio clock from now, read between frames, so one stalled frame counted as skew
     (0.1506 s against 0.15).
  4. Pipeline shard 1 cancelled (run 43103556566): GitHub never assigned a runner (no runner name, no steps,
     cancelled at 15 min). Not a test.
  Emulation also found a fifth, in the app: the feed fitted the cloche on its first frame, after
  `mixer.update(delta)` had already moved the take. A long first frame fitted the dome over different ground
  ("cloche foot on the lowest drawn ground", 0.0537 m against 0.05).
- **Fix (`bug/b-047-ci-flakes`):**
  1. The face check sums each centre pixel's share of deep sea (integrated ink) instead of counting pixels past
     a cutoff: 13.3 px native, 11.8 px in Linux emulation, threshold 6; an empty face has none.
  2. After freezing the clock, the test starts the feed's take from 0, so both reads fall in the walk. The message
     now prints clip times and `isRunning`.
  3. `voicesInStep` samples in animation frames, after the card's own loop, over 5 frames, and takes each voice's
     median error.
  4. No change; a runner-capacity cancellation is retried by the next push.
  5. `HologramCardCanvas` holds the take at its first pose until the dome is fitted (or found to have nothing to
     wrap), so the dome no longer depends on the first frame's length.
- **Evidence:** `scripts/ci-emulate.sh` (4 CPU, 16 GB, Linux), all fixes: `test:e2e:pipeline:shard1` ×6, 6 passed
  (10.8 min); `test:e2e:pipeline:shard3` ×3, 21 passed (13.3 min); `test:e2e:mocked:shard2` ×5, 50 passed
  (14.5 min). Before the fixes, shard 1 failed 1 run in 4 in emulation. `verify:agent` passes.
- **Not this bug:** B-043 (an overlay intercepts the AR button click after the avatar-format uploads) has a
  different cause and stays open.

### B-049 — Capture take lifecycle: a starting take reads as idle, and a late mic refusal reads as "no microphone"

- **Area:** `apps/capture/src/recording/RecordingSession.ts`, `AudioRecorder.ts`
- **Severity:** P3 (the start window lasts as long as the microphone prompt; the second needs two `getUserMedia` calls that disagree)
- **Found:** 2026-11-12 by a TLA+ model of the take lifecycle (`TakeLifecycle.tla`, in the side-session notes for this run), each claim replayed against the real page
- **Reproduced 1, `isTakeBusy()` was false while a performer take started:** Record pressed, the microphone not yet answered: `ui.recordingState` is `idle`, size is locked (`sizeLocked`), and `isTakeBusy()` (`startingCamera !== null || recordingState !== 'idle'`) is false. Its consumers read it as "no take", so `CapturePlace.load` accepted a scan (`?placeCapture=1`) under the starting take instead of refusing it as it does while recording. The same gap was in a camera take letting go of the microphone after a hidden page or a session end (`await audio.stop()` with the size still locked). The camera start itself was covered by `startingCamera`.
- **Reproduced 3, the shown microphone state came from whichever request spoke last:** `requestMicPermission()` (page load) and the take's own request (`getOrCreateStream`) are two `getUserMedia` calls; each wrote `micPermission`. The take's request granted and recording began, then the probe's refusal arrived: `micPermission` `denied`, and the overlay said "No microphone: takes save without sound." over a take that records sound (the export does carry `KHR_audio`). Needs the two calls to disagree (a transient device error on one), so it is rare; the replay answers them by hand.
- **Fix, on `bug/take-lifecycle`:** `RecordingSession` keeps one `TakePhase` (`idle | starting | recording | exporting | abandoning`) in place of `sizeLocked`, `startingCamera`-as-busy and the `recordingState` reads. `isTakeBusy()` and `isSizeLocked` are `phase !== 'idle'`, `toggle()` acts only in `idle` (start) and `recording` (stop). `ui.recordingState` is unchanged for everything the user sees. One writer, `publishMicPermission()`, sets `micPermission` from `AudioRecorder.getPermissionState()`, which is `granted` while a stream is live whatever a separate request last heard; the probe's refusal no longer overwrites a live stream's grant. `render_game_to_text` gains `heightAdaptation.recordingTakeBusy`. No change to the exported GLB.
- **Replay:** `pnpm --filter @holoim/capture run test:xr:take` (`apps/capture/scripts/ci-take-lifecycle-playwright.ts`; desktop, manual clock, the microphone answered by hand). Before the fix `start-window` and `mic-order` failed (scan load accepted during the start, `isTakeBusy` not true, UI `denied` while recording); after it all four phases pass. Reports in `output/take-lifecycle/` (`run-before.log`, `run-after.log`, `report.json`; ignored). The fixed model (`TakeLifecycleFixed.tla`) holds every rule.
- **Did not reproduce, suspected 2:** "`endCameraTake()` ignores performer takes, so a page hide or an XR session end mid-start leaves a take running or half-started." The omission is real but not a defect. The `performer-ends` phase hides the page and ends a VR session while the microphone is pending: the start completes, the take records on the desktop, a hidden page mid-take does not stop it, and Stop exports one GLB and unlocks size. Nothing is stuck. The documented promise (`docs/features/archive/ar-recording.md:253`) is for camera takes, which stop and export; the model's rule for them (`CameraTakeEndsWithSession`) holds, and the existing `ar-record` phases (`hidden-at-start`, `ended-at-start`, `session-end`, `page-hidden`) cover it. Not replayed: a performer take across a long hidden page on the real clock (the manual clock cannot show a time gap).
- **Also checked, no defect:** a double Record in one task makes one start and one microphone request; a double Stop makes one export and one download (`toggle-races`); the model found no way for a second take to begin while one is starting, recording or exporting.
- **Not done:** emulation (IWER) and Chromium's fake microphone only, no physical headset or phone. While the microphone prompt is open Record is refused without a message and there is no way to cancel a starting performer take (unchanged; if the prompt is never answered the take never starts). The model leaves out the input-recording await (test builds only), the held microphone's release, and the export's own steps.

### B-043 — The bubble pipeline test cannot click its card's AR button after the avatar-format uploads

- **Area:** `apps/viewer-web` e2e (`test:smoke:pipeline`, part of `verify:pr`)
- **Severity:** P2 (fails `verify:pr` locally; the pipeline stage is not in hosted CI)
- **Observed:** 2026-11-11 on `main` `623e4645f986` and on `bug/b041-avatar-objects`
- **Evidence:** `e2e/bubble-capture.pipeline.spec.ts:44` "real capture bubble exports, uploads and draws in feed and
  immersive AR" times out after 6 min at `bubble-capture.pipeline.spec.ts:126`: clicking the new card's
  `.ar-trigger-button` keeps hitting `<div data-reach="hidden" class="portal-controls" data-portal-mode="follow">`
  (and `.portal-controls-side`), which "intercepts pointer events". 2 of 2 full-stage runs on the branch and 1 of 1 on
  `main` fail the same way; the other 27 tests pass.
- **Update 2026-11-12:** it also fails intermittently when the spec runs alone on clean `main` `fff8507`
  (same click, same overlay, 6 min timeout): in two simultaneous runs of `main` and of `main` plus unrelated
  CI-script changes, round 1 failed on both and round 2 passed on both, so it is a timing race, not tied to
  the avatar-format uploads alone. Under heavy machine load it failed 0 of 5, then passed on a quiet retry
  (`test:smoke:pipeline` 34 passed, 5 skipped).
- **Expected:** the card's AR button is clickable whatever other cards the feed already holds.
- **Reproduction:** `pnpm run test:smoke:pipeline` (about 17 min). The spec alone passes
  (`RUN_E2E_PIPELINE=1 XR_TEST_MODE=iwer pnpm exec playwright test e2e/bubble-capture.pipeline.spec.ts` in
  `apps/viewer-web`, 57 s), so it depends on the three `avatar-formats` uploads that run before it. Suspect: a
  portal-controls overlay marked `data-reach="hidden"` still takes pointer events over the neighbouring card.
- **Cause:** the reach controls fold 4 s after the last cursor move and, folded, take no presses (`pointer-events: none`). `pressViewInAr` hovered, then clicked; on a page stalled between the two (a loaded machine, the pipeline's 3D feed) the controls folded first, and Playwright waited on the `data-reach="hidden"` overlay without ever moving the cursor again. Logged under CPU load: reach shown 68 ms after the move, hidden about 25 s later, before the click's hit test. The app behaves as designed (styleguide 1.2); the avatar-format uploads were not involved.
- **Fix:** `pressReach` (`e2e/bootstrap.ts`) moves the cursor and presses together and retries both when the controls fold; `pressViewInAr` uses it. Regression check: `portal.spec.ts` "desktop reach" folds the controls just before the first press; it fails on the old helper with the exact overlay error and passes now.
- **Closed 2026-11-12:** `verify:pr` passed (pipeline stage included), and the spec passed under `scripts/ci-emulate.sh`. A separate load-only flake remained: the click can sit at Playwright's "stable" check when the page produces no frames on a starved machine; not seen on a quiet one.

### B-050 — The Poly Haven object-search case fails inside the full pipeline and passes alone

- **Area:** `apps/capture` (`src/objects`, `scripts/lib/summon-take.mjs`), `apps/viewer-web` e2e (`object-search.pipeline.spec.ts`)
- **Severity:** P2 (fails the `pipeline` step of `verify:pr`)
- **Observed:** 2026-11-12, in several full `test:smoke:pipeline` runs and in `verify:pr`; also alone at a load average of about 45
- **Evidence:** `object-search.pipeline.spec.ts:168`: `TimeoutError: page.waitForFunction: Timeout 10000ms exceeded` in `trayHolds`, the tray never holding the second item.
- **Cause:** the second tray item's thumbnail readback (`readRenderTargetPixelsAsync`: a PBO, a fence, then a `clientWaitSync` poll) stalls between capture's own marks `tray:drawn` and `tray:read` (compile and draw done). Measured 0.1 s normally, 3-7 s, 32-35 s and twice no answer within 90 s, only under heavy machine load (load average 30-113); the page was starved (heartbeat gaps of 2.6-3 s with no long task). The thumbnail is cosmetic, but the tray load awaited it with no bound and the e2e wait was a fixed 10 s. The OS/GPU-level reason for the delayed fence was not isolated.
- **Fix:** `d83eab182830`. `trayThumbnail.ts` waits at most 5 s for the read (its own pixel buffer; a late read calls back); `CaptureObjects.ts` adds the item with its fallback glyph and attaches the late thumbnail, republishing the tray; `trayHolds` waits on the condition with a 30 s ceiling and reports the items, loading flag and `tray:<step>` marks when it times out.
- **Validation:** new `tray-stall` phase of `test:xr:summon` (the fence reports "not ready" until released): before the fix the tray never holds 2 items in 30 s and the marks end at `tray:drawn`, B-050's signature; after it the tray holds in about 12 s and the thumbnails arrive on release. The case passes alone and in two full `test:smoke:pipeline` runs on the fixed tree. Other failures in those runs were not caused by the change: `hologram-budgets.pipeline.spec.ts:341` (both runs; the same load flake recorded in B-051's landing note: the stored place's detail never reading `ready` in 120 s), `profiles.pipeline.spec.ts:175` (B-052), and the summon check's `desktop-anytime` phase (filed as B-054, it fails without the fix too).
- **Closed:** 2026-11-12.

### B-052 — The profiles "copy link" check fails locally and passes on hosted CI

- **Area:** `apps/viewer-web` e2e (`e2e/profiles.pipeline.spec.ts:175`), pipeline shard 8
- **Severity:** P3 (fails the `pipeline` step of a local `verify:pr`; hosted CI passes it)
- **Observed:** 2026-11-12 on macOS: inside a full `test:smoke:pipeline` and, run alone twice, on this tree and on clean `origin/main` (`eb9add54d707`), with the ports moved off their defaults; the other four tests of the spec pass
- **Evidence:** "copy link and delete wait out of sight until the card is reached; delete is the owner's alone": `expect(getByRole("status")).toContainText("Link copied")` times out after 5 s, "element(s) not found" (`profiles.pipeline.spec.ts:190`). Hosted CI shard 8 passed it in runs 43272311181 and 43260608085, then failed it once on run 43319865598 (`37a99105`, no source change) and passed on rerun.
- **Expected:** the status line appears after "Copy link" is pressed, as on CI.
- **Reproduction:** `RUN_E2E_PIPELINE=1 XR_TEST_MODE=iwer pnpm --filter @holoim/web exec playwright test e2e/profiles.pipeline.spec.ts --workers=1` from a clean `main` worktree on a Mac.
  Suspect (disproved): the clipboard write or its permission differs locally (the status appears only after `navigator.clipboard.writeText` resolves), or the moved base URL origin.
- **Cause (2026-11-12):** reproduced under `scripts/ci-emulate.sh` (the file alone failed 3 of 3; the one test alone passed). The press never reached the button: a debug run showed it landing on a `DIV` and the status never appearing. The reach row folds 4 s after the last cursor movement and, folded, takes no press; the spec's hand-timed `pressReached` (cursor steps, then a press once two box readings 150 ms apart matched) could fire on a row that had folded or not yet started to unfold. The same stall as B-043, which `pressReach` in `e2e/bootstrap.ts` already handles.
- **Fix:** `pressReached` now calls `pressReach` (cursor over the card, then Playwright's own click, which waits for a stable target that receives the press). A first attempt that only moved the cursor first still failed on hosted CI (run 43330664456). Shard 8's files pass under `ci-emulate` with this version. Verified: shard 8 passed on hosted CI (run 43332883624, `b9239f0c4535`) and in two `ci-emulate` runs of the shard.

### B-053 — Place gate: a card that becomes first after its dome is fitted takes the place late

- **Area:** `apps/viewer-web/src/features/feed/HologramCard.tsx` (`placeRequest`), `HologramCardCanvas.tsx` (`placeGate`), `features/place/PlaceMount.tsx`
- **Severity:** P3 (the scanned place is a dev and e2e build feature, `testHooks` only; production never asks)
- **Found by:** `/find-implicit-state-machines` (2026-11-12), replayed 2026-11-12. Model: gate states `off | loading | ready | failed | timeout`; rule "a place draws only if the gate said ready before the dome was fitted".
- **Replay, reproduced:** `place.spec.ts` "a card that becomes first once its dome is fitted does not take the place". A faked two-card feed with `?place=` shows the place on the first card; deleting that card (the real Delete button, the real `DELETE` path) makes the second the first in the list. Its `placeRequest` was keyed on `first`, so it went from `null` to a request, `createPlaceGate` made a new gate in `loading`, `PlaceMount` mounted on a card whose dome was fitted long before, loaded the (cached) scan and reported `ready`: the place drew late, over a card the fit had treated as placeless. Before the fix the check read `status: "ready"` for the second card; after it, no place report exists.
- **Cause:** whether a scan is wanted was derived from `first` (the card's index), which changes while the card lives; the gate and the fit assume it is settled at mount.
- **Fix:** `HologramCard` reads `first` once, at mount (`useState`), so a card that later becomes first is not handed a place, and one that stops being first keeps its own. `?place=` on a fresh page, `placeFor`, and the fit's wait are unchanged.
- **Same cause, not replayed:** the card demoted by an upload at the top (`onUploaded` → `addToTop`) used to lose its `PlaceMount` while its recorded set stayed hidden from the fit. Needs a real upload; the fix removes the cause (the request no longer changes), the delete replay is the check.
- **Did not reproduce (suspected 1, as framed):** "the place mounts after the gate timeout and changes what the viewer sees". The late scan does set `place`, but `PlaceMount` renders it only while `gate.status === "ready"`, and the gate never leaves `timeout`. Check kept: `place.spec.ts` "a scan that is still loading when the fit gives up is not shown late" (scan held past `placeWait=1500`, then served whole: pixels and dome equal today's card, report `timeout`, one warning).
- **Did not reproduce for the user (suspected 2):** "`fail()` overwrites `timeout`". The gate does not: every writer checks `loading` first, so a terminal gate status never changes (a late failure leaves `timeout`). Only the diagnostic report differs (`status` reads `failed` after a timeout then a failure, `timeout` after a timeout then a success, and `loading` between the timeout and the load settling); the card is the same recorded one in every order, and the one-warning rule holds (`place.spec.ts` "a slow scan that then fails warns once"). Not changed.
- **Not done:** emulation in headless Chromium only; the upload demotion path was not replayed; no real-device run.
- **Landed:** on `main` as `93087d65187b` (2026-11-12). Local `verify:pr` passed every stage but two pipeline checks that failed under load from another session's run and passed alone (`bubble-capture` is B-043's race; `hologram-budgets` "the API stores the light GLB", the stored place's detail never reading `ready` in 120 s). Hosted CI run 43322984644 failed its gate on shard 8 (B-052, `profiles.pipeline.spec.ts:175`) and shard 9 (`hologram-budgets` KTX2 case: `browser.newContext: Failed to find browser context`, a browser crash before the page loaded), neither near the place gate; the deploys were skipped. Close this entry (move it to `docs/archive/closed-bugs.md`) once a run of `main` is green and the viewer deploy health check passes.
- **Closed:** 2026-11-12. Hosted CI on `main` at `336c4495f10e` passed the gate and all three deploys (capture, API, viewer) with the fix in place; the earlier red runs were the B-052 and hologram-budgets shards, unrelated to this change.

### B-056 — Portal tilt: a motion-permission answer that arrives late still writes the tilt state

- **Area:** `apps/viewer-web/src/features/portal/usePortalTriggers.ts` (`enableTilt`), `portalStore.ts` (`tiltStatus`), `PortalControls.tsx`
- **Severity:** P3 (tilt is the `?portal=tilt` trial variant only; the default `drag` variant has no tilt)
- **Found by:** `/find-implicit-state-machines` (2026-11-12), replayed 2026-11-12. Model: `tiltStatus` off | on | denied | unsupported, with "requesting" held only in the pending promise; rules "after reset the status is `off` until the viewer asks again" and "an answer to an ask the viewer has since cancelled is ignored".
- **Replay, reproduced** (`portal.spec.ts`, phone, `?portal=tilt`, `DeviceOrientationEvent.requestPermission` shim that holds each call open):
  - "an answer that arrives after the card was left does not turn tilt on": press the tilt button, scroll to the next card (the card resets), grant; scroll back and the first card reads `on` with the button pressed, though the viewer never turned tilt on for this visit.
  - "a denial that arrives after the card was left leaves the card as new": the same order with a denial leaves `denied` (the declined tooltip) on a card that reset.
  - "with two asks open, the newest answer is the one that counts": two presses before an answer give two asks; a grant to the newer, then a denial to the older, ends `denied`.
- **Cause:** the ask is an `await` whose continuation writes the store unconditionally; `reset()` (card left) and the off press never cancel it.
- **Fix:** the store keeps a tilt epoch that every viewer move bumps (an ask, the off press, `reset()`). `enableTilt` takes a `settle` function from `store.beginTiltRequest()`, which drops its answer once the epoch has moved. Nothing else changes: an answer on the card the viewer stayed on works as before (replayed in "the answer on the card the viewer stayed on still works").
- **Did not reproduce:** unmount while an ask is pending. The store is per card and nothing renders from it afterwards, so the late write is unobservable.
- **Not done:** emulation in headless Chromium with a shim, no iPhone. Leaving the card while iOS's modal prompt is up needs a scroll glide still running at the press (or a feed change), and a double ask needs two taps before the prompt shows; iOS very likely answers both asks alike, so the differing answers in the third replay are shim-only. The fix covers all three orders regardless.
- **Landed:** on `main` as `a24aa75541ac` (2026-11-12). Local `verify:pr` passed doctor, ci-areas, lint+typecheck, unit, build, e2e-shards and knowledge; the pipeline, portal and xr-viewer stages were run apart with ports moved (stale servers from another worktree held 3174, 5175, 3198, 3199). Their failures under a load average near 30 (hand-traces, pointing, bubble-capture, place-capture, spatial-audio, and one `ERR_NETWORK_CHANGED` CDN fetch in the portal spec) all passed when rerun alone. My own check pressed the tilt button with a bare click and tripped B-043's controls-fold race under that load; it now uses `pressReach`.
- **Closed:** 2026-11-12. Hosted CI on `main` at `d0ad79a8f3dd` passed the gate and all three deploys. The runs for `a24aa75541ac` and two later commits were cancelled by newer pushes, so that run is the first complete one.

### B-051 — Feed spatial audio's motion-wrap step flakes on hosted CI

- **Area:** `apps/viewer-web` e2e (`e2e/spatial-audio.spec.ts`), `test:e2e:mocked:shard2`
- **Severity:** P2 (fails the CI Gate, which skips every deploy)
- **Observed:** 2026-11-12 on hosted CI twice: run 43158849962 (`d0182e3c`, "after the motion wraps, every source is where the motion is") and run 43268222950 (`6b531875`, "the motion wraps", the poll at `spatial-audio.spec.ts:364` never seeing the clip time drop within `SPATIAL_CLIP_S + 4` s)
- **Evidence:** local runs pass (3/3 with `--repeat-each=3` on 2026-11-12); not yet run under `scripts/ci-emulate.sh`.
- **Expected:** the animated sources' clip wraps and the step passes on a 4-CPU runner as it does locally.
- **Reproduction:** `scripts/ci-emulate.sh pnpm --filter @holoim/web run test:e2e:mocked:shard2`, or rerun the CI shard.
  Suspect: the feed's clock runs slower than real time on a loaded software-GL runner, so the wrap misses the fixed poll window.
- **Cause (2026-11-12):** two wall-clock judgements of the page's own clock. The wrap poll read the clip time once per
  `voicesInStep` (5 frames); on a starved runner that period nears the 8 s clip and aliases, so no sample landed after the
  wrap within its real-time deadline, and the `waitForTimeout(600)` after it landed at an arbitrary clip time. The sync
  checks allowed a fixed 0.15 s between the motion's time and the audio clock, which are read a frame apart, and a starved
  frame is longer: under `CI_EMULATE_LOAD=2` the "resumed" check failed at 0.35 s (1 of 5 runs, the old spec).
- **Fix:** `waitForWrap` watches the clip time every animation frame until it drops and runs on to 0.5 s; the sync
  tolerance is the larger of 0.15 s and 1.5 frames measured where the voices are read. A real desync is off by seconds.
- **Evidence:** `scripts/ci-emulate.sh` on `spatial-audio.spec.ts --repeat-each=5`: 5/5 with no load, 5/5 with
  `CI_EMULATE_LOAD=2` (frames 107–130 ms; before the fix, 4/5 under the same load). Closes after a green hosted run on `main`.
- **Closed:** 2026-11-13. Hosted CI on `main` run 43347464007 (`d0ad79a8f3dd`, with the fix from `86151906f638`) passed the gate and all three deploys.

### B-058 — Upload panel: closing the sheet mid-upload lets a second upload start beside the first

- **Area:** `apps/viewer-web/src/features/upload/UploadPanel.tsx`, `features/feed/FeedPage.tsx` (`uploadStatus`, `onUploaded`), `packages/ui-dom/src/SideSheet.tsx`
- **Severity:** P3 (the viewer has to close and reopen the sheet inside one upload; the result is a duplicate or crossed upload, not data loss)
- **Found by:** `/find-implicit-state-machines` (2026-11-12), replayed 2026-11-12. Model: a panel instance holds idle, chosen and uploading; `SideSheet` unmounts the panel after close, so the instance's state dies while the request and its callbacks into `FeedPage` live on. Rules: "the result shown belongs to the file uploaded", "a reset never discards a choice made after the upload started", "one upload in flight at a time". Model notes: the session notes folder, `upload-panel-model.md`.
- **Replay, reproduced** (`upload-panel.spec.ts`, mocked API, the multipart request held and released on cue): press Upload, close the sheet, open it again. The new panel has `isUploading` false, so its picker, name and button are live. A second file can be chosen and sent (two requests in flight). When the first answer arrives, `onUploaded` closes the sheet over the second form and the chip changes from "Uploading “second”…" to "Uploaded “first”" while the second is still in flight.
- **Cause:** "an upload is running" lived only in the panel instance, and the sheet gives the viewer a new instance.
- **Fix:** `FeedPage` already holds the status chip's `uploading` state across the sheet closing, so it passes `uploadInFlight` to the panel, which treats it like its own flag: picker, name, switch, drops and presses are shut, and the button reads "Uploading…". Nothing else changes: the answer closes the sheet as it does when the upload was watched from the start, and a form closed over an upload is empty on reopening, as it is for any closed sheet.
- **Did not reproduce (the suspected picker race):** "the picker stays enabled mid-upload and the success reset clears a file chosen after the start". The file input, the name field and the switch are `disabled` while the panel's own request runs, a file dropped on the zone mid-upload is ignored (`onDrop` returns on `isUploading`), and a second press sends nothing. Checks kept: `upload-panel.spec.ts` "in the open panel nothing can change the upload".
- **Did not reproduce (failure after a new pick):** no new pick is possible in the same panel. A failure keeps the form and a retry sends the same file (check kept).
- **Not replayed:** success and error both writing state. `onUploaded` is the feed's own callback and cannot throw, so the `try` never reaches the `catch` after a success. The direct-upload path (`/uploads/initiate`, then storage, then `/complete`) was not held step by step: it shares the one `await` the replay holds.
- **Not done:** emulation in headless Chromium on a mocked API; no real-device run.

### B-057 — A long animated showcase piece fails Quick Look conversion on the extent budget

- **Area:** `apps/viewer-api/tools/glb_to_usdz.py` (`animate`, `extents`)
- **Severity:** P3 (two pieces, "The way down" and "The way down II", had no iPhone AR preview; the feed plays both)
- **Observed:** 2026-11-12. The production upload of "The way down" (`cmwcte5x20005oeiqsmobz8mf`, 19.8 MB, a 60 s loop) ended `usdzStatus: "failed"` with `Animation extent evaluation exceeds conversion budget`; "The way down II" (`cmwebg1uf0001oeir6jshwa3k`, 45 MB) with `Baked animation exceeds conversion budget`.
- **Cause:** three, found one behind the other. (1) A glTF key on the 30 Hz grid is float32, so it lands up to half a float32 step off the grid's own float64 time; the bake counted both, so a 30 Hz export baked almost every frame twice ("The way down II": 3,492 times, 1,812 distinct), doubling both budgets. (2) With that fixed, "The way down II" ran past the 100 s CPU budget in the extent pass (226 of 245 profiled seconds): every frame recomputed each morph mesh's blend-shape point indices and sub-shape offsets and looked up 2,943 weight names with `list.index` (76 s alone). (3) "The way down" is 230 M rigid point-frames (79,848 moving vertices, 2,881 frames), over the 100 M budget sized for deformed meshes, though rigid ones cost a fraction as much.
- **Fix:** `6dd352dd7c7f`. Bake times within 4 microseconds are one time (`SAME_TIME`, under the 10 microseconds of a STEP pre-sample). The extent pass computes the morph constants once; rigid meshes transform per mesh on one thread from one reused `XformCache` and skip a frame when their local box already lands inside the bound so far; rigid point-frames budget apart (500 M) from deformed ones (100 M).
- **Validation:** both pieces convert locally: "The way down II" in 21 CPU-seconds (was over 100), "The way down" in 27 (refused before). Their extents are bit-identical to the old pass run with its budget lifted. `check_usdz_tools.sh` passed all six cases on the pipeline walk take; `test_cloche.py` passed; `verify:pr` passed.
- **Note:** "The way down II"'s extent is about 345 m wide: its floor and figures morph that far out in the GLB itself (evaluated straight from the accessors), so the bound is faithful to the piece.
- **Landed:** 2026-11-13 in `0a2d56b6fc8c`; CI run 43354945206 passed (Quick Look tool check included) and deployed the API. "The way down II" re-uploaded as `cmwee44na0001oeiqq93qtiim` with `usdzStatus: "ready"`.

### B-059 — Capture mic state: an older microphone request that answers last overwrites a newer one

- **Area:** `apps/capture/src/recording/AudioRecorder.ts` (`permissionState`), shown by `CaptureOverlay.tsx` and read by `FaceSystem`
- **Severity:** P3 (needs the page-load probe and the take's own `getUserMedia` to disagree, a transient device error on one; the replay answers them by hand)
- **Found:** 2026-11-12 by `/find-implicit-state-machines` (queue item 7), modeled in `MicPermission.tla` (side-session notes), replayed against the real page
- **Reproduced (`test:xr:take`, phase `mic-stale`):** B-049 made `RecordingSession.publishMicPermission()` the one writer of `ui.micPermission`, but `AudioRecorder` still took whichever request spoke last, the probe included, unless a stream was live. Two orders get past that guard:
  - (a) the take's request is refused (the take records without sound, the overlay says "No microphone"), then the probe, asked first, is granted: the UI turns `granted` and the line disappears under a take that is still silent;
  - (b) the take's request is granted, the take stops (the stream is released), then the probe is refused: no stream is live, so the UI turns `denied` and says "No microphone" over a recorder that just recorded sound.
- **Change:** every `getUserMedia` call is numbered when asked; an answer older than one already heard is dropped (`hear()`). The probe still releases its own stream.
- **Union mismatch, not a defect:** `micPermission` in `contracts.ts` (`pending | granted | denied`) against `UiPermissionStatus` in `xr-ui-core` (adds `unsupported`). Nothing used the shared type (`PermissionUiState` had no reader), and a browser without `getUserMedia` throws inside the request and reads as `denied`, which the overlay words correctly. Both were deleted from `xr-ui-core`; no behavior changes.
- **Not a writer:** `VoiceLevel` (the face meter) and `voiceInput.ts` (object search) call `getUserMedia` too but never write `micPermission`; voice input is queue item 8.
- **Fix:** `21535ac6446d`. Replay `mic-stale` in `test:xr:take`: before the fix both orders failed, after it all five phases pass; `verify:pr` passed locally.
- **Closed:** 2026-11-13. Hosted CI on `main` run 43459544312 (`634a42ec02b6`, which includes the fix) passed every job, the three deploys included. The run on the fix commit itself (43360131531) failed only in the api tests (`test/fixtures/db.ts` migrations, B-061), not in capture.

### B-061 — API tests build their database on several SQLite connections and fail on a stale schema

- **Area:** `apps/viewer-api/test/fixtures/db.ts` (`applyMigrations`), used by five API test files
- **Severity:** P2 (fails the CI Gate's quality job, which skips every deploy)
- **Observed:** 2026-11-13 on hosted CI run 43360131531 (`21535ac6446d`): `auth-delivery.test.ts` "answers 503 and stores no token when no mailer is configured…" threw `P2010 … there is already another table or index with this name: Hologram` at `db.ts:27`. Introduced by the test-audit commit `350fee308eb6` (real migrations instead of hand-copied DDL).
- **Reproduced:** `CI_EMULATE_LOAD=2 scripts/ci-emulate.sh pnpm --filter @holoim/api exec vitest run`, repeated: about one full run in four failed, in `auth-delivery`, `hologram-routes` and `hologram-budgets` (a one-file loop, and every run without load, passed).
- **Cause:** `applyMigrations` awaited each statement on `prisma.$executeRawUnsafe`, and Prisma's SQLite pool gives successive statements to different connections. Under load one acts on a stale schema: `ALTER TABLE "new_Hologram" RENAME TO "Hologram"` failed with "already another table" while `sqlite_master` held only `new_Hologram`, and `CREATE INDEX "Hologram_createdAt_idx"` failed with "already exists" while the index was not in `sqlite_master`. The old fixture used `CREATE TABLE IF NOT EXISTS`, which hid it.
- **Fix:** all statements run in one interactive transaction, which pins one connection (and applies the migrations atomically).
- **Landed:** `634a42ec02b6`, 2026-11-13.
- **Closed:** 2026-11-13. Hosted CI on `main` run 43459544312 (`634a42ec02b6`) passed every job, the three deploys included. The previous run (43454587497, `c1de7fda2104`) had failed on this defect.

### B-046 — The face XR check finds no IWER gaze device

- **Area:** `apps/capture` XR checks (`test:xr:smoke` → `test:xr` face, part of `verify:pr`)
- **Severity:** P2 (fails `verify:pr` locally)
- **Observed:** 2026-11-11 on `origin/main` `1f4ec3a02077` (clean worktree) and on `feature/undo-redo`
- **Evidence:** `node --import tsx scripts/run-xr-checks.ts face` fails after about 17 s:
  `page.evaluate: TypeError: Cannot set properties of undefined (setting 'connected')`, from
  `window.IWER_DEVICE!.gaze!.connected = true` (`scripts/ci-face-playwright.ts:232`). 3 of 3 runs; every other
  XR check passes.
- **Expected:** the face check gets the IWER device with eye gaze and passes.
- **Reproduction:** in `apps/capture`, `node --import tsx scripts/run-xr-checks.ts face` (with `DEV_PORT` moved if
  5174 is taken). Suspect: the device the check gets no longer has `gaze`, after an IWER or harness change.
- **Investigation (2026-11-13):** not reproduced. On `main` `cd0e705cca87` in a fresh worktree the face check passed 3 of 3 runs (80 s each, also with a stray listener held on `::1:5176`), and under `FACE_VIDEO=1`. The harness gives the face check its own server built with `CAPTURE_IWER_DEVICE=metaQuestPro` (`CHECK_SERVER_ENV` in `run-xr-checks.ts`, `device` in `vite.config.ts`); IWER 2.6.0 creates `gaze` only for a profile whose features include gaze tracking, and the Quest 3 profile (the default build) has none. No IWER, harness or `ci-face-playwright.ts` change between `1f4ec3a02077` and now touches that path. The likeliest cause was the check reaching a Quest 3 default-build server: other sessions' `vite preview` servers (one was still listening on `localhost:5175` during this investigation) share ports 5174-5176. If it recurs, check `lsof -iTCP:5174-5180 -sTCP:LISTEN` first and reopen with the port table.
- **Closed:** 2026-11-13 as not reproducible, with no code change.

### B-063 — The redesign spec's phone reach-row check fails on a starved runner: the reach controls fold under its layout reads

- **Area:** `apps/viewer-web/e2e/redesign.spec.ts` ("phone by touch › every reach control fits the screen at the touch minimum, clear of the gesture edges")
- **Severity:** P2 (fails the viewer browser checks shard, so the CI Gate skips every deploy)
- **Observed:** 2026-11-13 on hosted run 43478134507 (`f73048cc171b`, the first run after the viewer-timecode merge): "Unmute audio: clear of the left back-swipe edge", expected at least 19.5, received 0. The viewer-timecode commit `51841890c8a3` is not the cause; it only made the run slower or later than the earlier one that passed.
- **Reproduced:** `CI_EMULATE_LOAD=2 scripts/ci-emulate.sh env VITE_IWER_SEM_SCENE=office_small XR_TEST_MODE=iwer pnpm --filter @holoim/web exec playwright test e2e/redesign.spec.ts --workers=1 --grep "phone by touch" --repeat-each=4`: 3 of 4 runs of this test failed, at three different assertions (sound x, the timecode at x -55, sound moving 105 px). A single unloaded run passes.
- **Cause:** a race in the check, not in the app. The tap shows the reach controls, which fold again after `tokens.glyph.idleAfter` (4 s of real time). On a starved runner the screenshot, the layout reads and the two Play taps take longer than that, so the reads land on the folded row (a clipped zero-width group), at whatever position the fold transition has reached.
- **Fix:** two complementary test changes. `e70b6879a71b` holds a finger on the card (a periodic touch `pointermove`, `holdReach`) from the first reach until the check of the fold, which still runs in real time. `78d5dddd337d` (the voice-input session, found at the same time) reads the boxes only while both groups are open and settled, and reaches again if the row folded. Each passed 6 of 6 under `CI_EMULATE_LOAD=2` (3 of 4 failed before).
- **Landed:** 2026-11-13. Hosted run 43493425590 on `a497510a0c2e` passed (viewer deploy ran; capture and API deploys skipped as unaffected). The run before it, 43478134507, was the only red one: the later runs 43480390323 and 43482266758 passed by luck.

### B-062 — Find's Speak button stays on "Stop listening" after a refused recognition that has no recorder to fall back on

- **Area:** `apps/capture/src/objects/voiceInput.ts` (`startRecorder`, reached from `startRecognition`'s `onend`), shown by `ObjectFinder.tsx` and `VrFindPanel.ts`
- **Severity:** P3 (needs a browser that lists the Web Speech API but has no `navigator.mediaDevices`, i.e. a page served over plain `http://` on a LAN address; production is HTTPS. Typing and Enter still search; closing the sheet resets it)
- **Found:** 2026-11-13 by `/find-implicit-state-machines` (queue item 8, voice input), modeled in `VoiceInput.tla` (side-session notes), replayed against the real page
- **Reproduced (`test:xr:summon`, phase `desktop-voice-orders`):** tap Speak (recognition starts), the recognition fails with `not-allowed` and ends. `onend` sets the machine's `state` idle without telling the session, then `startRecorder` finds no `getUserMedia`, logs "no MediaRecorder" and shows "type instead", and returns without a state change. The session's `voice` is still `listening`: the button reads "Stop listening", Find stays disabled, and a tap on Stop calls `stop()` on nothing.
- **Expected:** the buttons follow the machine: back to "Speak" with the "type instead" line.
- **Fix:** `01de93b51139` (landed on `main` as `f73048cc171b`). `startRecorder`'s no-recorder branch sets the state idle through `setState`. Replay `desktop-voice-orders` in `test:xr:summon`: failed before the fix, passes after; `verify:pr` stages passed locally.
- **Not defects (modeled and replayed, recorded in `TODOS.md` item 8):** a transcription answer arriving after the sheet closed is discarded (abort); a `getUserMedia` answer after cancel is closed (generation).
- **Closed:** 2026-11-13. Hosted run 43478134507 (`f73048cc171b`, the fix) passed every capture job and ran the capture deploy; it was red only in a viewer redesign test (B-063). Run 43493425590 (`a497510a0c2e`, which includes the fix) passed every job.

### B-042 — Agent-authored holograms have no Quick Look preview

- **Area:** `apps/capture/scripts/showcase/upload.mjs`, `apps/viewer-api/tools/glb_to_usdz.py`
- **Severity:** P2 (the sixteen showcase pieces cannot be opened in AR on an iPhone)
- **Observed:** 2026-11-10. All sixteen live items by "Claude (agent-authored)" have `quickLookEnabled: false` and `usdzStatus: "none"`.
- **Cause 1, fixed here:** Quick Look is opt-in per upload (`quickLookEnabled`, the upload panel's checkbox). The showcase upload script never sent the field, so no conversion was ever queued, and no route can turn it on afterwards. The script now asks for it by default (`--no-quick-look` opts out), waits for the conversion and prints its status.
- **Cause 2, fixed on `bug/usdz-vertex-colours`:** the converter dropped vertex colours (`COLOR_0`), and every showcase piece uses them. RealityKit ignores a `UsdPrimvarReader_float3` on `displayColor`, so the user chose (2026-11-11) to bake them in the converter; the live GLBs stay unchanged. `vertex_colors()` in `glb_to_usdz.py`:
  - all-white `COLOR_0` keeps the plain material, and the output is unchanged;
  - one colour becomes a tinted copy of the material. A base texture under varying colours gets their mean tint, flagged `approximated`;
  - varying colours go into one sRGB atlas per package (`textures/vertex_colors.png`). Each triangle gets a 4×4 cell, a 2×2 core plus a 1-texel guard, with the fourth core texel at p10 + p01 − p00, so bilinear filtering reproduces glTF's per-triangle interpolation. The UVs are a faceVarying primvar (`st`, or the first free `stN`), so points, normals, skin and morphs stay welded. Unlit colour goes to emissive; BLEND and MASK take opacity from the atlas alpha.

  A RealityKit probe on macOS (before the screen locked) showed that it decodes sRGB before filtering, honours faceVarying `st` and a second set `st1`, and fades unlit emission by opacity. The design-reviewer pass led to faceVarying UVs instead of unwelding. Uploads without `COLOR_0` convert identically: the USD layer and files match for the walk take, the credited bracket and the capture scene.
- **Inspector:** `inspect_usdz.py` gains `vertex_colors()`. It classifies each primitive from the source and decodes the atlas. It emulates bilinear sampling at every triangle's corners, centroid and edge midpoints against `COLOR_0` × factor, allowing 1 sRGB step at corners and quantisation plus a quarter of any clamped fourth-texel overflow inside. It also checks back-face UV reversal and the tint and atlas material variants. The old (white) Blue hour fails it on every coloured mesh.
- **Evidence (local, 2026-11-11):**
  - `showcase:upload --api <local>` (default Quick Look) reached `ready` for Blue hour, and the stored package passes the inspector and `usdchecker --arkit`.
  - All 14 convertible pieces pass the colour and material checks. Worst corner error is 0.5 sRGB steps, and only 7 of about 600k triangles have a clamped fourth texel. The full inspector passes on Blue hour, the dive and down. On `stairs` its geometry pass (901 animated nodes, about 3,700 sample times) did not finish in 20 min, on the old package as well.
  - The colour step costs 0.6 s on the largest piece (Walk around the year, 2048×1024 atlas). Conversion times otherwise track the old converter under the same load (load average about 40).
  - Packages grow by up to 2.5× (Walk around the year 4.3 → 10.7 MB, Blue hour 5.8 → 9.7 MB), mostly faceVarying UVs authored again on back faces.
  - RealityKit could not render the full packages because the screen was locked; the proof frames are offscreen SceneKit.
- **Converter version stays `ql3`:** output changes only for `COLOR_0` uploads, and none of the six stored live previews has `COLOR_0` (read-only scan of the live feed, 2026-11-11). A bump would force a production rebuild for identical output. Condition: before deploying, rescan `ready` previews for `COLOR_0`, and bump to `ql4` if one appears.
- **Backfill, done on production 2026-11-11** after the converter deployed (image `fd8b7d7`; a rescan found no `ready` preview with `COLOR_0`, so `ql3` stands). Database backup: `/data/dev.db.pre-b042-backfill-20261111`. Fourteen ids got `quickLookEnabled = true` and `usdzStatus = "pending"`. `rain` (both uploads) and `hearts` were left alone, since they fail the cause 3 budgets.
  - Ready, with colours: Two sides of a door, Blue hour, Orion isn't flat, The street that turns to follow you, Every moment of the dive, The corridor is a lie, Walk beside light, and The other side of the mirror. Blue hour, the corridor and the dive pass the inspector's colour checks on the published packages.
  - Reverted to `quickLookEnabled = false`, `usdzStatus = "none"`: Murmuration, From where you stand, The sea in the bathtub, Who holds the strings, Walk around the year, Everyone's down is different. Each hit the 100 s alarm on production 1 to 3 times. The worker defers a timeout as a retry with no attempt cap (`usdz-worker.ts`), so they would have looped every 10 minutes, kept the worker busy and shown "Preparing preview…" on iPhone.
- **Slow pieces, fixed on `bug/usdz-convert-speed` (merged and deployed 2026-11-11, `2fba1e6`):**
  - `glb_to_usdz.py` bakes animation from precomputed, vectorised tracks in one `Sdf.ChangeBlock` and batches rigid-mesh extents per frame. Local CPU time for the six fell from 8–57 s to 8–30 s; outputs match the old converter within float rounding (max abs 7e-7).
  - Limits: a 100 CPU-second budget (`ITIMER_PROF`, a permanent failure) replaces the 100 s wall alarm; the wall limit is 900 s (a retryable timeout), the API deadline 960 s and the `USDZ_STALE_CLAIM_MS` default 20 min.
  - The worker marks a conversion failed after three timeouts. A Quick Look request re-queues a failed item for one more attempt and does not reset the count (commit security review).
  - Second backfill: all six re-queued with `usdzAttempts = 0`; all six reached `ready`, each on its first attempt except Who holds the strings, which a Fly auto-stop interrupted once. Production wall times were 2–6 min each. All six published packages pass the inspector's colour and material checks.
- **Cause 3, fixed on `bug/usdz-cause3-budgets` (2026-11-13):** converter budgets.
  - `rain` (2,362 channels, 2,113 animated nodes, 2,380 STEP keys) was refused on the channel limit and then the baked-animation budget, and with both lifted it reached 2.3 GB RSS. The bake sampled every node at the union of every channel's key times. Each plain node now bakes at its own times (the 30 Hz grid, its own keys and its own STEP pre-samples). Joints, morph weights and skin-space ancestors keep one shared time list, since they are written as one array. The extent pass evaluates a rigid mesh only at its own ancestor chain's times. The channel cap (2,048, a parse bound, now `MAX_CHANNELS = 8192`) stops standing in for cost; the work budget counts each node's own samples. Locally, rain converts in 24–26 CPU-seconds and about 500 MB to a 12.6 MB package.
  - `hearts` was already fixed by B-057 (6 s, 270 MB, 7.2 MB).
  - `words` ("From where you stand") and `murmuration` were already `ready` on production. Locally they fall from 32 to 25 CPU-seconds, 670 to 530 MB and 17.4 to 11.4 MB (words), and to 18 CPU-seconds and 25 MB (murmuration), far under the 100 s CPU budget. Nothing else to do.
  - Recordings, where every channel shares the same keys, convert byte-identically (USD layers diffed against the old converter for four recorded takes and two showcase pieces). Showcase pieces with per-node keys get fewer samples on nodes that move less, and the same motion.
  - `inspect_usdz.py` failed `hearts` on both the old and new packages (node 42, 0.75 world error). Its sample times included keys a few nanoseconds before a STEP key, inside the 10 µs ramp the converter writes for a STEP key (USD has no per-attribute held interpolation). It now checks such a time just after the key; hearts passes (8e-6). The full inspector cannot finish on rain (about 9,000 sample times × 2,113 nodes, the limit `stairs` hit). Its `Source` evaluator, at 270 times including both sides of the STEP keys, matches every node's world transform (worst 1.5e-3, tolerance 3e-3), and so do words and murmuration.
  - The showcase build's Quick Look load estimate (`quickLookLoad` in `build.mjs`) counts rigid meshes by their own node chain's frames, as the converter now does. It also no longer overflows the stack on rain's key arrays.
- **Fly auto-stop, fixed on the same branch:** the worker requeues, on its first poll, every conversion a previous process had claimed (a token, claimed before this start; one worker per database). The interrupted attempt counts, and one at `MAX_USDZ_TIMEOUT_ATTEMPTS` fails instead of looping (`requeueInterruptedConversions`, test "a restart requeues a conversion its previous process was running"). A timeout deferral (no token) still waits out the stale-claim window. The standalone `worker:usdz` must not run beside an API whose worker is on (comment in `worker.ts`).
- **Converter version stays `ql3`:** recorded takes convert identically, and the stored showcase previews keep the same motion at the old sample density, so a rebuild would change nothing a viewer sees.
- **Expected:** an authored piece opens in Quick Look with its colours.
- **Reproduction:** `showcase:build blue-hour`, start a local API with `USDZ_PYTHON` set, then run `showcase:upload --api <local> blue-hour` (status `ready`) and `inspect_usdz.py` on the stored GLB and USDZ.
- **Evidence (local, 2026-11-13):** a scratch API with `USDZ_PYTHON` and `TEST_OPEN_UPLOADS`: `showcase:upload --api http://127.0.0.1:3021 rain hearts` reached `ready` for both in 37 s. The stored hearts package passes `inspect_usdz.py`, the stored rain package passes the world-transform check, and RealityKit on macOS (`preview_usdz.swift`) loads and plays both. `check_usdz_tools.sh` passed all seven cases.
- **Production, 2026-11-13:** deployed in `3d8603e69c87` (CI run 43501994565, Quick Look tool check included). Database backup `/data/dev.db.pre-b042-cause3-20261113`. `rain` (`cmwc1glil0001oeiqy1n2s45h`) and `hearts` (`cmwamq5wz0003oeirqqn8rwl7`) were re-queued as in the first backfill, and both reached `ready` on their first attempt. The published hearts package passes `inspect_usdz.py`, and the published rain package passes the world-transform check. The second rain upload (`cmwamqg2a0009oeir3b6yr83b`) no longer exists. All eighteen agent-authored items on production now have a `ready` Quick Look preview.
- **Not done:** not seen on a real iPhone. RealityKit on macOS is the closest check run.
- **Closed:** 2026-11-13.

### B-071 — The viewer's audio-sync fixture outran its own audio once the avatar's Idle grew to 5 s

- **Area:** `apps/viewer-web/e2e/xr-viewer.spec.ts` (`avatarWithAudio()`, used by "VR foot controls" and the phone AR drag-scrub test)
- **Severity:** P1 (deterministic red on `main`: hosted runs 44424492123, 44426488886 and 44427696686, from `eb630be6` on; deploys skipped)
- **Observed:** 2026-11-18, hosted CI: `audio resumes at the dragged time` and `audio scheduled at the scrubbed clip time`, drift 30 s against a 0.05 s limit
- **Evidence:** the fixture multiplied every clip's keyframe times by 8 and attached a 30 s looping audio track. `bug/desktop-gait` replaced `avatar.glb`'s 1 s Idle with a 5 s CMU mocap Idle, so the stretched clip lasted 40 s and a scrub past 30 s compared the clip time with audio that had already wrapped; the drift is exactly one audio length.
- **Expected:** the fixture's timing does not depend on how long the shared avatar's clips are.
- **Reproduction:** run either test on `eb630be6` or later; it fails whenever the scrub target lands past 30 s.
- **Fix:** the fixture stretches the longest clip to a fixed `CLIP_SECONDS = 8` (each clip keeps its proportion) and fails loudly if the avatar carries no timed animation. Both tests passed five times each under `CI_EMULATE_LOAD=2 scripts/ci-emulate.sh`.
- **Same runs, second cause:** `ci-desktop-motion-playwright.ts` gated the per-frame pose cost at the brief's 0.25 ms median, measured on the desktop test machine; every rig on the hosted runners read 0.30 ms (three 0.1 ms `performance.now()` steps). The CI gate is now 1 ms, which still fails a regression of several times the budget, and the value is still printed and reported.

### B-067 — The status-line follow check reads a head that moved as the line following

- **Area:** `apps/capture/scripts/ci-capture-ui-playwright.ts` (stage "headset: status line follow")
- **Severity:** P2 (test flake: hosted run 44078529555 on `cc82b30c10c1` went red in Capture XR checks shard 2/2, blocking nothing it had changed)
- **Observed:** 2026-11-17, hosted CI only: `headset: a 10° turn leaves the status line where it is (moved 0.0018 m)`, limit 1 mm
- **Evidence:** the line sits at the head plus its follow direction (`StatusLine.update`), so while it rests, any head translation moves it by the same amount. Shifting the IWER device 2 mm before the 10° turn moved the line 2.0 mm in world space (the old check fails) and 0.0000 m relative to the head.
- **Expected:** the check judges the follow (the line's place relative to the head), not the head's own position.
- **Reproduction:** not reproduced by repetition (6/6 passes under `CI_EMULATE_LOAD=2`); reproduced deterministically by the 2 mm device shift above.
- **Fix:** the settle loop and both turn assertions measure the line from the head, and the 10° message reports how far the head itself moved, so a recurrence names its cause. Six `ui` runs under `CI_EMULATE_LOAD=2 scripts/ci-emulate.sh` passed; the 40° assertion still requires the line to follow.

### B-066 — A held mode that ends early keeps swallowing its hand's selects

- **Area:** `apps/capture/src/xr/HeadsetHolds.ts` (`ownsSelect`, the mark's `swallow`), `packages/xr-ui-core/src/heldMode.ts`
- **Severity:** P2 (the holding hand's ray stops pressing the world panel, Find panel and dock after a take stops or the hand leaves the view: with hands, until the next mark; with a controller, the first click after it comes back)
- **Observed:** 2026-11-13 by the held-modes replay (queue item 8 in `TODOS.md`)
- **Evidence:** `pnpm --filter @holoim/capture run test:xr:held-states` (`output/ci-held-states/report.json`): `pinch-take-stopped`, `pinch-hand-lost` and `trigger-controller-lost` failed with 0 commits on the left-hand Refit press (1 expected); the controls (`control-no-hold`, `hands-control-no-hold`, `trigger-take-stopped`) passed, and with the fix all six pass.
- **Expected:** once a mode has ended early, its source's next select reaches chrome as usual.
- **Reproduction:** with IWER, start a take and hold the mark on the left hand (thumb–middle pinch), then (a) stop the take, or (b) take the hand out of view, and open the pinch; or with a controller hold the left trigger and drop and restore the controller. Aim the left ray at "Refit height" and select: nothing happens. The mark is idle but `swallow` still names the source (`left:thumbMiddle`, `left:trigger`), and only a release of that source clears it: a pinch's release is fed to the mark only while it is held, and a controller that went away sends no `selectend`.
- **Fix:** `releaseSpentSwallow` feeds the swallowed source's release once the source is no longer down (pinch open, trigger up, controller gone, session reset). Replay `held-states` is in `test:xr`.
- **Not reproduced:** a hold that never ends or two holds that overlap (the mark blurs when the take stops, `reset` blurs both modes and clears queued trigger events), a stale mode read after a late step (the Halo summon cancels on session end and a handedness change), the phone's touch hold (`onXrEntered` resets it; a second finger or cancel is a trackingLost), and the desktop point holds (ends on blur, hidden tab and lost pointer lock: B-065's replay).
- **Closed:** 2026-11-13, hosted run 43530064074 (`c627e94d97f5`) green: both capture XR shards (`held-states` included) and all eleven pipeline shards passed, and the capture deploy ran and passed its health check (the viewer and API deploys were skipped: nothing they build changed).

### B-065 — A prop carried when AR starts hangs frozen in the air

- **Area:** `apps/capture` (`ObjectSystem`, `ObjectInteraction`; the AR spectator frame)
- **Severity:** P2 (a phone that carries a prop and taps Enter AR started its take with the prop hovering at hand height, un-placeable)
- **Found:** 2026-11-13 by `/find-implicit-state-machines` (queue item 8, desktop reach); replayed against the real page
- **Reproduced (`test:xr:object`, `desktop-reach-interruptions` / `arEntryWhileCarrying`):** the prop is carried (`heldBy` right, phase `carry`, y 1.32 m), then Enter AR is clicked. `ObjectSystem` returns early on `frame.arSpectator`, so the hold and the reach were never updated or released (VR entry resets both): 30 AR frames later it was still held at y 1.311 m.
- **Expected:** AR entry lets the hold go like VR entry does, and the prop falls to the floor.
- **Fix:** the AR frame calls `CaptureObjects.spectate`: `ObjectInteraction.endForSpectator` ends the reach, clears the queued step and releases the hold, then physics steps so the prop lands (asleep at y 0.02 m). The replay failed before and passes after; `ar-record` and `verify:pr` pass.
- **Not reproduced (same replay, seven scenarios):** blur, a hidden tab, a lost pointer lock (each with the button down on a reach or a carry), a take start or stop mid-gesture, V and F during a reach: all end as the semantics say.
- **Closed:** 2026-11-13, hosted run 43525061000 (`10ba301b7fa3`) green; the capture deploy ran and passed its health check (the API and viewer deploys were skipped: nothing they build changed).

### B-064 — The avatar walks on by itself when a controller stops reporting with the stick held

- **Area:** `apps/capture/src/systems/VrLocomotionSystem.ts` (stick poll), `apps/capture/src/input/VrLocomotion.ts`
- **Severity:** P2 (the author's avatar, and the take being recorded, walks away with nobody pushing; it stops only when a controller reports again)
- **Found:** 2026-11-13 by `/find-implicit-state-machines` (queue item 8, locomotion), modeled in `Loco.tla` (side-session notes), replayed against the real page
- **Reproduced (`test:xr:loco-states`, three phases, real IWER controller axes):** the left stick is pushed forward and the avatar walks. Then (1) the controller goes away (`connected = false`), or (2) hands take over (`primaryInputMode = 'hand'`), or (3) the session ends and the next one starts with hands only. `getThumbstickAxes` returns `undefined` for a side with no gamepad, and the poll only wrote the stick when it got a value, so `moveY` stayed 1 and the avatar walked 3.2 to 3.3 m in 60 frames with nobody pushing. A session end left the stick at 1 as well; the next session with no controller walked at once.
- **Expected:** a side that no controller reports is a stick at rest, and a session end lets go of both sticks.
- **Fix:** a side whose controller was reporting and goes silent is written as rest (a side that never reported keeps what the scripted hook wrote, which the hand-traces travel take relies on), and `releaseSticks()` runs when VR ends. Check `loco-states` (in `test:xr`) failed on all three phases before the fix and passes after.
- **Read but not replayed (no defect found in the code):** the Halo's `stickLocked` is released when no axes are read or the stick rests, and `resetTurn` re-arms the snap turn on every VR entry.
- **Closed:** 2026-11-13, hosted run 43508562457 (`ff1d30dd868b`) green: both capture XR shards (`loco-states` included) and all pipeline shards passed, and the capture deploy ran.

### B-044 — On the user's table scan, the author's feet end 3 cm off the scan's floor

- **Area:** `apps/viewer-web` e2e and `packages/place` (split capture slice 2a)
- **Severity:** P3 (the case runs only where the user's own scan is on disk, an ignored file; the
  committed fixtures pass)
- **Observed:** 2026-11-11 on the merged slice 1 + 2a tree
- **Evidence:** `e2e/place-capture.pipeline.spec.ts:1042` "the downloaded scan table.spz", "the author's feet on the
  scan's floor": 0.029969515228847526 m against the 0.02 m limit, the same value in 2 of 3 runs (the third passed).
  The scan is a table rather than a room, 472,273 splats, from Scaniverse.
- **Expected:** the author stands on the scan's floor within 0.02 m, as on the committed fixtures.
- **Reproduction:** put the scan at `apps/viewer-web/public/local-places/table.spz` (and in the cached e2e build's
  `local-places/`), then in `apps/viewer-web` run
  `RUN_E2E_PIPELINE=1 XR_TEST_MODE=iwer pnpm exec playwright test e2e/place-capture.pipeline.spec.ts`.
  Suspect: the floor band of a scan whose floor is sparse around a table, or the end pose landing mid-step.
- **Closed:** 2026-11-13, not reproducible. The user's scan (`table.spz`) is not on any machine the agents can reach (searched the repo, `~/Downloads` and `~/Desktop`), so the 3 cm miss cannot be investigated. The committed fixtures pass the 0.02 m floor check. Reopen with the scan if it turns up.

### B-054 — The summon XR check's `desktop-anytime` phase flakes on "mid-take row: no tray row"

- **Area:** `apps/capture` (`scripts/lib/tray-anytime-take.mjs`, `test:xr:summon`)
- **Severity:** P3 (a phase of the summon XR check; not in `verify:pr`'s pipeline stage)
- **Observed:** 2026-11-12 on `claude/bug-b-050-object-search-24dbf3`, found while verifying B-050
- **Evidence:** `SUMMON_ONLY=desktop-anytime` fails at `tray-anytime-take.mjs:204` (`checkRow(rowMid, { filled: 2, ... where: 'mid-take row' })`) with "no tray row": 2 of 3 runs with the B-050 fix, 1 of 4 without it, so the fix does not cause it. It ran at a load average of 30 or more.
- **Expected:** the tray dock shows its row mid-take on every run.
- **Reproduction:** `SUMMON_ONLY=desktop-anytime pnpm --filter @holoim/capture run test:xr:summon`, repeated on a loaded machine. Not isolated; suspect the same starved-page timing as B-050 (a wait that ends before the dock re-renders).
- **Closed:** 2026-11-13, not reproducible. 10 of 10 runs of `SUMMON_ONLY=desktop-anytime` passed under `CI_EMULATE_LOAD=2 scripts/ci-emulate.sh` (4 CPUs, 16 GB, two busy loops), 12.6 to 18.3 s each. The original failures came at a host load average of 30 or more from parallel sessions, beyond what the emulation reproduces. Reopen if hosted CI or a loaded run shows `mid-take row: no tray row` again; the suspect is the single `readRow` after a fixed `advance(0.4)` at `tray-anytime-take.mjs:203`.

### B-055 — The ar-record check's `phone-put-back` phase flakes: "the tray dock is not shown"

- **Area:** `apps/capture` (`scripts/ci-ar-record-playwright.ts`, `test:xr:ar-record`, capture XR shard 1/2)
- **Severity:** P3 (a flaky check; the product behaves correctly)
- **Observed:** 2026-11-12 on hosted CI run 43330664456 at `main` `03d7961d3c6a`: `ci-ar-record-playwright.ts:518` `tapDock`, called from `putBackPhase`'s Close-ring step, "Error: the tray dock is not shown".
- **Cause:** a race in the check, not in the app and not in B-050's change. The Stop tap starts the export. While `recordingState` is `exporting`, `PhoneArChrome.update()` hides the tray dock and closes its row. On a runner where the export outlasts the Stop tap's own `drive` (`nextFrame` waits for an animation frame, or 100 ms), `advanceUntilDownload` stops stepping the manual clock the moment the download lands. The state is `idle` by then but no step has run, so `tapDock` read the stale dock (hidden, "Exporting...") and threw. Locally the export finishes inside the tap's `drive`, so the check passed on every normal-speed run (native 9 of 9, ci-emulate 8 of 8).
- **Reproduced** by forcing the slow export: the next 100 ms timer stretched to 3 s and one animation frame ignored. The probe then read "tray dock right after the download: false, row open false, status Exporting..." and the exact hosted error followed.
- **Fix:** `tapDock` steps the simulation until the dock is visible (a frame does not step the manual clock). `putBackPhase` now forces a slow export at the Stop tap (`slowNextExport`), so every run exercises the exporting → dock hidden → dock returns path. That exposed a second stale read: after the row reopens it is still sliding out, so the Close-ring step waits until the ring holds still before tapping.
- **Expected:** the phase passes at any export speed.
- **Reproduction:** before the fix, with the slow export forced, `AR_RECORD_ONLY=put-back pnpm --filter @holoim/capture run test:xr:ar-record`.
- **Fix status:** merged.
- **Closed:** 2026-11-13. Capture XR shard 1/2 passed on hosted `main` runs at `b0268bd2dc`, `3d8603e69c` and `ff1d30dd86`, every one with the forced slow export.

### B-060 — A feed canvas connects pointer events to a container that is gone

- **Area:** `apps/viewer-web` (`features/feed/HologramCardCanvas.tsx`, `features/ar/ARView.tsx`; `@react-three/fiber` 8 `Canvas`)
- **Severity:** P3 (a page error, no visible break; fails any e2e that asserts no runtime errors, which skips every deploy)
- **Observed:** 2026-11-13 on hosted CI, run 43356706702 (`8f5b5f3e58`), pipeline shard 8, `profiles.pipeline.spec.ts`
  "a byline name opens that creator's page": `TypeError: Cannot read properties of null (reading 'addEventListener')` in
  R3F's `events.connect`, called from the `Canvas`'s `onCreated`. The next run (43360131531) passed the shard.
- **Evidence:** not reproduced in 8 runs of that test under `CI_EMULATE_LOAD=2` (those runs failed twice on the
  5 s `expect` deadline instead (6/8 passed), fixed in the same change by the pipeline's 20 s `expect` timeout:
  the whole `profiles.pipeline.spec.ts` ×5 under load 2 then passed 30/30.
- **Expected:** a card that unmounts while its canvas is still being created leaves no page error.
- **Suspect:** R3F connects events to the `Canvas`'s wrapper `div` (`divRef.current`) in `onCreated`, which runs after
  the root renders; a card torn down in between (the search feed replaced by the creator page) leaves the ref null.
  Fix candidate once reproduced: an `events` factory whose `connect` ignores a null target.
- **Closed:** 2026-11-13, not reproducible. One hosted failure, none since: every pipeline shard has passed on later `main` runs (latest `852c65d4`), and 8 runs under `CI_EMULATE_LOAD=2` never showed it. Reopen if the `addEventListener` null error returns; the fix candidate above is the starting point.

### B-071 — Place take's second pointing link plays back 1.39 m from its hit (fails `verify:pr` on `main`)

- **Area:** apps/viewer-web (place playback) or apps/capture (link export)
- **Severity:** P1 (a stored link draws in the wrong place, and `verify:pr` fails on every branch)
- **Observed:** 2026-11-20, on a clean `origin/main` worktree (`b84dde250fb2`) and on `bug/avatar-jump`, the same value each run
- **Evidence:** `e2e/place-capture.pipeline.spec.ts:711` "link 1: the end plays back within 0.02 m of the hit": received 1.388 m. Link 0 passes, and so does the stored end of link 1 (line 705), so the error is in playback, not in the stored point.
- **Expected:** both links draw within 0.02 m of where their rays landed.
- **Reproduction:** `cd apps/viewer-web && RUN_E2E_PIPELINE=1 XR_TEST_MODE=iwer pnpm exec playwright test e2e/place-capture.pipeline.spec.ts --workers=1`
- **Cause:** a test that depended on the machine's speed, not a playback bug. After it seeks to link 1, the spec
  waited 300 ms of wall time and then polled until one link drew. On a loaded machine a splat frame takes longer than
  300 ms, so the probe still held the frame from before the seek, where link 0 drew alone. The poll passed at once on
  that stale record, and the check measured link 0's end against link 1's hit: 1.388 m is exactly that distance.
  Link 0 always passed, because no earlier link can be stale for it. CI shard 8 runs the place spec alone on an idle
  runner, so it passed there.
- **Fix:** `seek` waits for two frames drawn after the seek instead of 300 ms, and the poll waits for this mark's own
  viewer index (its place among the record's link marks) to be the only one drawn. The 0.02 m tolerance is unchanged.
  The full `place-capture.pipeline.spec.ts` passes locally beside a loaded CI emulation.
- **Closed:** 2026-11-20.

### B-072 — Feed card's reach controls sometimes stay folded under a hover (bubble-capture flake)

- **Area:** apps/viewer-web (feed card reach controls, `e2e/bootstrap.ts` `reachFor`)
- **Severity:** P3 (test flake; not seen by a person)
- **Observed:** 2026-11-20: failed 2 of 4 runs on `bug/avatar-jump` and 1 of 2 on a clean `origin/main`
- **Evidence:** `e2e/bubble-capture.pipeline.spec.ts:134` `pressViewInAr`: `.portal-controls` stays `data-reach="hidden"` through 120 s of hovers.
- **Expected:** a cursor move over the card brings out its controls every time.
- **Reproduction:** `cd apps/viewer-web && RUN_E2E_PIPELINE=1 XR_TEST_MODE=iwer pnpm exec playwright test e2e/bubble-capture.pipeline.spec.ts --workers=1`, a few runs.
- **Cause:** the controls did come out on every hover; the press failed. With the take playing, a busy runner's page
  needed 2 to 7 s for each of the click's checks (visible, stable, not covered). The reach controls fold 4 s after
  the last cursor move, so at the cover check they had folded, and the click retried without moving the cursor. Each
  `pressReach` attempt repeated this until its 120 s ran out (trace: `.portal-controls[data-reach="hidden"]
  intercepts pointer events`).
- **Fix:** the spec already runs the page on Playwright's clock, and the fold timer runs on it. It now holds the page
  clock (`freezePageClock`) while it presses View in your room, then lets the take play on (`resumePageClock`). With
  the frames stopped, the click's checks finish at once, and the press is still a real cursor press.
- **Closed:** 2026-11-20.

### B-073 — The house avatar's open-mouth smile shows skin inside the mouth

- **Area:** apps/capture (house base, `scripts/authoring/house-base/build.py` face shapes)
- **Severity:** P2 (seen by the owner on every laugh)
- **Observed:** 2026-11-20, by the owner, on a phone take: a smile with the jaw open shows two skin patches inside the mouth, at both sides; a laugh also shows a skin blob in the middle.
- **Evidence:** a clearance check of the built base over the sampled mixes in base.json `face.mouthMixes` (smile + jawOpen and eight more): before, the skin covered mouth faces by up to 3.68 mm; after, by 0 at 910 sample points in 284 mixes. Front renders of smile + jawOpen and of a laugh, before and after (brief "Picture picker and the open-mouth fix").
- **Expected:** any mix of the mouth shapes shows lips, teeth and the dark mouth, never the face's skin.
- **Reproduction:** apply mouthSmileLeft and mouthSmileRight 0.6 with jawOpen 0.5 to `public/gltf/models/house-base.glb` and look at the mouth from the front.
- **Cause:** each face shape puts the mouth back on the skin by itself, but a glTF mix only adds the shapes' offsets. On the curve of the face the sum lies behind the skin, and the face's own skin round MPFB's lip slit lies close behind the mouth's faces everywhere, so it shows between the mouth's points.
- **Fix:** the build samples each mix over a weight grid, at the mouth's points and at points inside each of its faces, and pushes each shape's mouth forward one column at a time, so every sampled mix keeps the mouth 0.4 mm in front of the skin. Largest push 3.0 mm (jawOpen); the report lists them under `mouthMixes`.
- **Closed:** 2026-11-20.

### B-080 — The feed card's hover-hint check reads the hint still fading out, and races the reach fold

- **Area:** `apps/viewer-web/e2e/redesign.spec.ts` ("desktop/phone: the feed card in the new look": the fold check and the hover-hint loop)
- **Severity:** P2 (test flake: hosted run 44789036601 on `7fcacf540c50` went red in Viewer shard 2/4; that merge changed no viewer code)
- **Observed:** 2026-11-20, hosted CI: `strict mode violation: locator('[data-hint]') resolved to 2 elements` ("Step inside" and "Pause"). Under `CI_EMULATE_LOAD=2` two more failures in the same test: `locator.hover` timing out on a reach control that `.portal-controls` intercepts, and `data-reach` still `shown` after 5 s at the first fold check.
- **Evidence:** `packages/ui-dom/src/Hint.tsx` keeps a hint mounted until its fade-out ends, and within `WARM_MS` the next control's hint shows at once, so two `[data-hint]` nodes exist for one fade; the check took any hint on the page. `useReach` (`HologramCard.tsx`) folds the reach controls `tokens.glyph.idleAfter` (4 s) after the last pointer or focus event, to no width (`max-width: 0`), so a slow loop lost them from its live `:visible` list mid-way, and a 5 s wait for the fold left 1 s of slack. The product behaviour is intended in all three.
- **Expected:** each step judges the hovered control's own hint, with the reach controls present while they are named, and the fold check allows the idle time it waits on.
- **Reproduction:** load-dependent; the whole spec ×5 at CI's 2 workers under `CI_EMULATE_LOAD=2` failed 3 of 45 before the reach part of the fix.
- **Fix:** the hint locator keeps only the hint whose text is the control's name and needs exactly one at opacity 1; the loop holds the card reached with the spec's `holdReach` and lets go before the final "no hint after the mouse leaves" check; the fold check waits `idleAfter` + 5 s. The loop names only this card's controls and the dock (another card's folded controls keep a clipped, non-empty box, so they count as visible but cannot be hovered), and the spec's two AR session waits allow 30 s (one timed out at the 10 s default under load). The whole spec ×5 at 2 workers under `CI_EMULATE_LOAD=2 scripts/ci-emulate.sh` then passed 45/45.

### B-074 — Dressed house avatars show no glasses (specks instead of frames)

- **Area:** packages/avatar-look (`dressAvatar` in `src/dress.ts`), so the phone's live avatar, posted takes and authored takes
- **Severity:** P2 (a look choice that does nothing visible)
- **Observed:** 2026-11-20, while making the look sheet's pictures: the Round and Square pictures show the same face as None; a side view shows a dotted line where a temple should be.
- **Evidence:** the wardrobe's `Glasses_round` and `Glasses_square` have 522 points and a 3,096-entry index list each; a dressed model's kept glasses had the 522 points and no index list. After the fix both keep the index list, and the pictures show the frames.
- **Expected:** a dressed avatar wears the chosen glasses, drawn as frames.
- **Reproduction:** dress any look with Round or Square glasses (`dressedFile` in `scripts/authoring/lib/house-look.ts`) and read the glasses primitive's `indices`.
- **Cause:** the wardrobe's two glasses kinds share one index accessor (same tube topology). `dressAvatar` disposed every accessor of the kind it removed, the shared index list too, so the kept kind lost its faces and drew its points three at a time as slivers.
- **Fix:** `dressAvatar` disposes a removed primitive's accessor only when nothing else uses it. The look e2e checks that the posted hair and glasses keep an index list longer than their point list.
- **Closed:** 2026-11-20.

### B-078 — VR head walk: the legs seem to walk forward in every direction

- **Area:** apps/capture (`VrBodySolver` gait)
- **Severity:** P2
- **Observed:** 2026-11-20 (owner, on a Quest: "When using headset movement, the legs are always moving forward,
  even when lateral or backwards.")
- **Evidence:** the IWER head walk at 1.14 m/s (ignored audit `output/motion-audit/direction.ts`, tag `before-dir`).
  The recorded (forward) walk plays only forward and front-right, as decision 4 = B asks; every step lands within
  8° of the travel. Sideways the feet trail the pelvis: hips 51 cm (left) and 45 cm (right) ahead of the feet's
  midpoint, against 11 cm forward. The legs reach back under a body that slides sideways.
- **Expected:** the feet step in the travel direction and stay under the pelvis in every direction.
- **Reproduction:** `pnpm --filter @holoim/capture run test:xr:walk-direction`, head rows left and right.
- **After:** head sideways 10 cm (left) and 12 cm (right), forward 11 cm; every step within 12° of the travel;
  the recorded walk plays only forward and front-right.
- **Cause:** a sideways step cannot pass the other foot, so it covers about half a forward stride. The gait kept its
  forward cadence, so the feet fell behind a body that slid sideways.
- **Fix:** `VrBodySolver.sideCadence` raises the step rate (procedural gait and recorded clock) to what the sideways
  share of the travel needs, up to 4.5 steps a second. A sideways walk starts with the foot on the side of travel.
  `test:xr:walk-direction` checks the step direction and the pelvis over the feet in six directions.
- **Open:** the emulator did not show legs "always walking forward" (each step lands in the travel direction). The
  owner confirms on a Quest; reopen with a recording if it still shows.
- **Closed:** 2026-11-20.

### B-079 — VR stick walk: the body and the legs are not vertically aligned

- **Area:** apps/capture (`VrBodySolver.planRoot`, `MovementSystem`)
- **Severity:** P1
- **Observed:** 2026-11-20 (owner, on a Quest: "With stick, the body and the legs don't seem to be vertically
  aligned.")
- **Evidence:** full stick (1.83 m/s), audit tag `before-dir`. Forward: torso leans back 10.5° (neck 6 cm behind its
  standing place), pelvis 13 cm ahead of the feet. The root ran 8 cm ahead of the tracked eyes in the travel
  direction (backward too). Sideways the pelvis is 50–52 cm ahead of the feet; diagonals 41–45 cm ahead and 34–35 cm
  aside. Desktop at the same speed: 12.5 cm, no lean.
- **Expected:** the torso keeps its standing posture and the pelvis stays over the feet.
- **Reproduction:** `pnpm --filter @holoim/capture run test:xr:walk-direction`, stick rows.
- **After:** forward 14 cm ahead, no lean (torso offsets equal to standing, posture change 0.1 cm); sideways
  12.5 cm (left) and 14 cm (right); diagonals 5–12 cm ahead and 5–10 cm aside.
- **Cause:** the stick move was counted twice. `planRoot` read the head after the rig had carried it, so the root
  plan already held the stick move, and the motor then added the same move again. The root ran ahead of the eyes and
  the torso leaned back to reach the head. Sideways, the feet also trailed (as in B-078).
- **Fix:** `MovementSystem` records the rig's move in `BodyTracking.carried`, and `planRoot` takes it out of the root
  plan. Side cadence and the travel-side first step as in B-078. The stick strafe moves at 65% of the forward speed
  (`STICK_STRAFE_SHARE`), so a sideways stride can keep pace (confirmed by the owner on 2026-11-27).
- **Closed:** 2026-11-20.

### B-077 — VR head walk start: the body jumps from rest to full speed in one frame (arms pop)

- **Area:** apps/capture (`VrBodySolver.planRoot`)
- **Severity:** P2 (the owner saw it as a pop at the end of the controller arm video)
- **Observed:** 2026-11-20, on `main` (`55f421598851`) and on `bug/vr-arm-natural`
- **Evidence:** `arms` check, controller run, walk segment: at the first recorded step the root went from 0 to about
  1.1 m/s in one frame; hips 33.7 m/s², chest 20.8 m/s², so the elbows folded against the torso. That check moves the
  head once per 33 ms sample (2 or 3 frames), which adds burst noise. With the head moved on every XR frame
  (`test:xr:walk-direction`, head rows), the hips' horizontal peak in the first second of a walk is 14.6–31.6 m/s²
  (forward 19.0, left 29.4, back 15.7, right 31.6, diagonals 17.4 and 14.6). The head itself reaches 4 m/s².
- **Expected:** the body eases into the walk; no frame of the walk start above the walk's own acceleration.
- **Reproduction:** `pnpm --filter @holoim/capture run test:xr:walk-direction`, head rows, `start` column.
- **After:** 7.1–9.2 m/s² in every direction (forward 8.1, left 7.1, back 8.6, right 9.2, diagonals 8.2 and 7.1). Steps,
  pelvis and posture do not change; the stops are the same (peak 2–3.7 m/s², the root ends at the same place).
  In the `arms` check the walk-start frame is 10 m/s² (from 33.7). Its later 16–26 m/s² spikes are single samples
  that hold three frames instead of two (the speed reads 1.38, 2.22, then 1.62 m/s): the check's sampling, not the body.
- **Cause:** before the walk is detected (smoothed head speed above 0.55 m/s), the root holds inside the lean leash.
  Then the leash or the walk's full head step takes it to walking speed in one frame.
- **Fix:** `planRoot` changes the root's planned velocity by at most 8 m/s² (`ROOT_ACCEL`); meanwhile the head may run
  a little past the leash. A planned step over 0.3 m in one frame (`ROOT_JUMP_METERS`) is a re-origin, such as a
  respawn, and passes at once. `test:xr:walk-direction` now moves the head on every XR frame from the page clock and
  fails a head walk start above 10 m/s².
- **Open:** the stick walk start is not eased (29–45 m/s²): the stick moves the view at full speed at once, and
  view acceleration in VR is a comfort risk. That is an owner decision.
- **Closed:** 2026-11-20.

> **Two bugs use the same numbers.** B-073 and B-074 above are the look bugs (smile, glasses).
> B-073, B-074 and B-075 below are the VR arm bugs. The arm bugs were filed first, in `BUGS.md`.

### B-073 — VR elbows point out or up, not down (fixed elbow hint)

- **Area:** apps/capture (`ArmIkSolver`, `AvatarRig.createArmIkChain`)
- **Severity:** P2
- **Observed:** 2026-11-20
- **Evidence:** `test:xr:arms` and the Quest 3 hand take (`docs/features/realistic-avatar-motion.md`,
  cause 24). The bend plane comes from a fixed avatar-space hint that points almost straight
  sideways (`elbowHintLocal`). Elbow swivel about the shoulder–wrist line (0° down, 90° out):
  Quest take median 92° (elbows straight out the whole take); scripted rest and walk 140° (forward
  and up, 93–100% of frames above 120°); low side reach −175° (elbow up).
- **Expected:** a relaxed arm's elbow hangs down and back; a reach bends it down and out.
- **Reproduction:** `cd apps/capture && node --import tsx scripts/run-xr-checks.ts arms`, rows
  rest, side-low and walk, column swivelMed.
- **Fix:** the elbow pole comes from a ridge fit to recorded CMU arms (13 features: the normalised wrist position, its squares and the palm's across direction, plus a small fixed prior), not a fixed hint. Swivel median rest / stand / walk 141° / 131° / 138° → 40° / 34° / 39° (hands), 140° / 132° / 133° → 34° / 33° / 34° (controllers); side-low −175° → 60°; flips 1.0 → 0 per minute; Quest take 92.7° → 37.6°. Brief: [`docs/features/archive/vr-arm-natural.md`](../features/archive/vr-arm-natural.md).
- **Closed:** 2026-11-20.

### B-074 — VR shoulders swing past a human range

- **Area:** apps/capture (`ArmIkSolver` protraction)
- **Severity:** P2
- **Observed:** 2026-11-20
- **Evidence:** cause 24. The clavicle aims at the target near full reach. Clavicle swing range:
  Quest take 77°, scripted hands 103°, across and chest reaches 68° (a human clavicle moves
  about 25–30°). The steep band (`smoothstep` 0.75–1.0 of the reach) still steps the clavicle
  up to 21°/frame on the across reach and 22° on the Quest take.
- **Expected:** the shoulder shrugs and protracts in a human range, without steps.
- **Reproduction:** as B-073, columns clavPush and clavStep.
- **Fix:** the clavicle protraction comes from the recorded arms, the elevation follows the shoulder rhythm, and a full reach pushes the shoulder toward the target; all inside a soft 30° limit and a 150°/s rate limit. Elevation range 86° → 23° (hands), 127° → 23° (controllers); protraction range 103° → 37° (worst segment 83° → 27°); largest step 21° → 7.1°; Quest take protraction 76.7° → 26.7°.
- **Closed:** 2026-11-20.

### B-075 — Controllers miss long reaches by 15 cm

- **Area:** apps/capture (`HandEmbodiment`, `ArmIkSolver` reach stretch)
- **Severity:** P3
- **Observed:** 2026-11-20
- **Evidence:** cause 24: forward-far and overhead rows, controller wrist error 14.8 cm (hands
  3.6 cm). The 8% reach stretch is for tracked hands only; on controllers it broke the IWER
  resize take and desktop-reach-interruptions (gap 4).
- **Expected:** the avatar's hand stays on the controller on a full reach.
- **Reproduction:** as B-073 with `ARM_REACH_INPUTS=controller`.
- **Fix:** the full-reach shoulder push, a fitted arm length (0.406 × shoulder height, at most ×1.08) and a 1.8% reserve, with no reach stretch. Controller wrist p95 forward-far / overhead 14.8 / 14.5 → 12.3 / 12.0 cm; those targets lie at 1.10× and 1.2× of a full reach, past a human arm. Forward 0.3 → 0.0 cm. Arm length spread 8% → 1.8%.
- **Closed:** 2026-11-20.

### B-083 — The performer floor on the card makes the AR route miss its 20 s load on a slow runner

- **Area:** apps/viewer-web (`HologramCardCanvas` fit, `motionPoints`)
- **Severity:** P1 (`main` red on runs 44815715770 and 44826449489)
- **Observed:** 2026-11-20, hosted pipeline shard 1
- **Evidence:**
  - `bubble-capture.pipeline.spec.ts:142`: `.xr-view-container` does not mount within 20 s after "View in your room"; the page shows "Loading hologram…" later.
  - CI emulator, bubble-capture ×3: 0af7fc10cc under `CI_EMULATE_LOAD=2` passes 3/3; caf7cad fails at :142; caf7cad without 85ee704b62ba passes 3/3; caf7cad at plain load passes 3/3.
  - 85ee704b62ba adds a third `drawnPoints` + `motionPoints` pass over the whole take for each card, in `fitClocheNow`, which runs again when the bubble or the place gate changes.
- **Expected:** the performer floor costs no more than one fit pass, and the AR route mounts in time on a loaded runner.
- **Reproduction:** `CI_EMULATE_LOAD=2 scripts/ci-emulate.sh bash -c "cd apps/viewer-web && RUN_E2E_PIPELINE=1 XR_TEST_MODE=iwer npx playwright test e2e/bubble-capture.pipeline.spec.ts --workers=1 --repeat-each=3"` on caf7cad.
- **Next:** 85ee704b62ba is reverted on `main`. Bring the floor back with the performer's points taken from the same sampling pass, and pass the reproduction above before the merge.
- **Cause:** not the fit pass. R3F's unmount loses the card's WebGL context, and on a software GPU (SwiftShader) that waits for every queued frame. rAF asks for about 63 frames a second; one frame of the closer floor framing takes about 520 ms (210 ms without the floor), so the queue grows without a limit and leaving for AR waits about 37 s at load 2.
- **Fix:** `FrameGate` (`apps/viewer-web/src/features/feed/FrameGate.tsx`) draws the card only when the WebGL2 fence of the last frame has signalled, and the floor uses one fit pass. AR load at load 2 fell from about 37 s to 3.1–3.3 s; bubble-capture at the real 20 s bar passed 11 of 11 under `CI_EMULATE_LOAD=2`.
- **Closed:** 2026-11-21.

### B-084 — The feed take does not start in bubble-capture after the VR arm change

- **Area:** apps/capture (arm IK, 12b0a45c2d1a) or apps/viewer-web feed playback
- **Severity:** P2
- **Observed:** 2026-11-20, CI emulator
- **Evidence:**
  - `bubble-capture.pipeline.spec.ts:98`: "feed sphere follows recorded motion (clip time 0 → 0 s, running false)".
  - 12b0a45 without 85ee704b62ba: 1 of 3 at plain load, and with :126 ("the rim's largest change in a frame") in 3 of 3 under `CI_EMULATE_LOAD=2`.
  - 0af7fc10cc and caf7cad without 85ee704b62ba never failed at :98 or :126 (6 runs).
- **Expected:** the take plays in the feed on every run.
- **Reproduction:** the B-083 command on `main` after the revert, at plain load and at load 2.
- **Cause:** not the arm change or the gate (1 of 5 on `main` and on the gate branch alike). The feed also loads the neighbour cards, paused, and each reports its own probe; the spec kept whichever card reported last, so it sometimes read a paused neighbour (clip time 0, running false).
- **Fix:** the spec keeps each card's probe by URL and reads the uploaded card's. Bubble-capture at load 2 passed 11 of 11.
- **Closed:** 2026-11-21.

### B-081 — A dark strip of the default scene's mountain floats behind the performer on the card

- **Area:** apps/capture (`SceneBubbleSampler.triangleInsideBubble`), apps/viewer-web (feed dome clip)
- **Severity:** P3
- **Observed:** 2026-11-20, phone journey audit, card seen from behind the performer
- **Evidence:**
  - The strip is 82 triangles of `Montanha_lambert13_0`, 5.99–8.67 m from the bubble centre.
  - The export keeps a triangle whose nearest point lies within 6 m of a sample.
  - The feed's dome (radii about 7 × 4.7 × 7 m) is wider than the 6 m reach, so the card shows the triangles.
  - The viewer, XR and AR fade the set past the reach, so they do not show it.
  - Renders and per-mesh measurements are in the session notes `option-b/` folder (`compare.jpg`, `C-compare.jpg`, `clip-reach-3d.txt`).
- **Expected:** set past the take's reach does not float as a separate shape on the card.
- **Tried and rejected:**
  - A hard cut at the reach in the feed: it broke a structure 2 m behind the performer on an old take.
  - The sphere's soft fade in the feed: it faded the ground under the performer on another old take.
  - The owner kept the card as it is.
- **Next:** a take whose spawn keeps the mountain more than 6 m away removes the strip at its source (B-082).
  On 2026-11-21, B-082 option C (spawn off the statue) exported no mountain triangles, and option E (statue moved,
  spawn at the centre) exported 113. So only C removes the strip, and C fails the rim bar (see B-082).
- **Reproduction:** post a phone take on the default scene, then view its card from behind the performer.
- **Closed:** 2026-11-21, no change, owner decision (option A). With B-082 option E the take keeps 113 mountain triangles, so the strip stays on the card.

### B-082 — A take on the default scene starts on the statue

- **Area:** apps/capture (`CharacterMotor` spawn search), apps/viewer-web (cloche rim)
- **Severity:** P2
- **Observed:** 2026-11-20, phone journey audit
- **Evidence:**
  - The spawn search takes the scene's centre first, and the statue stands there, so every default-scene take starts on top of it.
  - The fix 3400acffe803 (branch `bug/spawn-off-statue`) skips a pedestal.
  - With that fix, `bubble-capture.pipeline.spec.ts` failed twice with "start: bins off the ground". At bin 12 the rim is at 18.67 and the raycast ground at 17.91, edge (7.95, 2.99).
  - So the fix is not on `main`.
  - 2026-11-21, both options merged with `main` 22f48373262f, `bubble-capture.pipeline.spec.ts` ×3 under `CI_EMULATE_LOAD=2`:
    - Option E (branch `bug/statue-off-centre`, only `scene.glb` changed: the statue stands off the centre): 3 of 3 pass.
      In the last run's rim report, the bins that pass only at the lift cap are none at the start, 32 in the middle (119–150) and 36 at the end (117–152).
      The export keeps 113 mountain triangles, so the B-081 strip stays.
    - Option C (branch `bug/spawn-off-statue-2`, commit 1ec5fdc574d6: the spawn takes a level spot off the pedestal): 3 of 3 fail at the start with 10 bins off the ground.
      The worst is bin 26: rim 17.04, ground 16.23, slope 30°, edge (−1.55, 13.04). The middle and the end each have 4 bins off the ground and 30–33 capped passes (26 at the start).
      The export has no mountain triangles.
- **Expected:** the performer starts on the grass beside the statue, and the rim stays on the ground.
- **Reproduction:** record any take on the default scene in capture.
- **Cause:** the default scene's statue stood at the scene's centre, where the spawn search starts, so every take began on it.
- **Fix:** option E, ae06f9f1636c: `scene.glb` moves the statue off the centre, and the spawn stays at the centre on the grass. The spawn code does not change. Bubble-capture under `CI_EMULATE_LOAD=2` passed 3 of 3; `verify:pr` passed before the merge.
  - With the statue off the centre, the card's centre can show only sky, so `portal.pipeline.spec.ts` wheeled over no hologram
    and did not zoom (3 of 4 runs failed). The spec now wheels over a point that the card's hit test finds on the hologram
    (`hologramPoints`, moved to `portal-helpers.ts`, and it skips controls); 6 of 6 passed.
- **Closed:** 2026-11-21, owner decision (option E).

### B-092 — Authored takes: the hand sinks into a held ball, and the body stammers at beat borders

- **Area:** `apps/capture/scripts/authoring` (`lib/direct.ts` `fitGrip` and `leanFor`, `lib/hands.ts` `fistPoint`, `lib/beats.ts` `envelope`)
- **Severity:** P2 (the owner saw both in the crouch draft v41)
- **Observed:** 2026-11-22, owner feedback on crouch v41: "the ball is still not grabbed but clipped, and the overall take stammers".
- **Cause, clip:** the grip curl was fixed per finger and scaled only by the grip radius, and `fitGrip` tested only the
  fingertip and one point 40% of the way to the palm, so the proximal segments curled into the ball. `fistPoint` cleared
  the palm centre only, so the knuckle skin sat 6.5 mm in the ball. No bar measured the hand skin against what it holds.
- **Cause, stammer:** the motion, not the recording (review frames are seeked stills joined at 30 fps; v41's mp4 has 181
  frames and no repeats). `envelope()` had speed jumps at its borders: the anticipation ended at full speed and the attack
  started from rest, so the hips stopped dead at 1.13 s between two moves the same way. The lean of a take was clamped
  hard at its limits, chased the ball's first place after the hand took it, and started where the weight crossed zero.
- **Fix:** `fitGrip` closes each finger joint by joint from the knuckle out until its skin rests on the surface; `fistPoint`
  keeps the knuckles clear. `envelope()` is velocity-continuous at every border. A hand's own weight (and the lean it asks
  for) has no dip the other way and starts from rest; the lean limits are soft, and a take's or put's lean eases out after
  the hand arrives. New bars in `make.ts`: `arms.held` (hand skin ≤ 3 mm into what it holds) and `smooth` (no joint slows
  under 25% of the speed around it and goes on the same way). The arm clearing out of the body is smoothed over time
  and solved a second time, and it bends an elbow at most 5° past straight (goodbye had gone to 12°).
- **Proof:** crouch v41 measures 37.1 mm into the ball (105 of 181 frames over 3 mm) and 20 stalls; crouch v42 measures
  2.0 mm and 0 stalls (worst 27%). Pinch v9 passes every arm bar and `smooth` (it had 2 stalls); goodbye v10 passes
  every arm bar (elbows 5°).
- **Left open:** the visual review of crouch v42 still fails. The left arm snaps in one frame at 2.13 s, the palm-down
  grip still looks sunk into the ball, the eyes stray, and the take goes still, then fast, then still. Those need a new
  bug or a sheet change, not this fix.

### B-093 — The live face of the house avatar looks wrong: a smile, a laugh and a sad face do not read, and speech does not move the mouth like a mouth

- **Area:** apps/capture (camera face path, `src/face`), the house base (`scripts/authoring/house-base`)
- **Severity:** P1
- **Observed:** 2026-11-21, by the owner on the live avatar: "this is me smiling, laughing and putting on a sad face. they all look wrong and not real. also, when talking, the mouth doesnt really move in a realistic way", and "the mouth also needs to be far more realistic on all of them".
- **Evidence:** the `live-face` XR check with `LIVE_FACE_RAW=1` (the scores applied one to one, as before): in a smile the cheeks reach 0.05, in a sad face the frown reaches 0.03, and wide eyes reach 0.18.
- **Expected:** each expression moves the whole face (eyes and cheeks with a smile, brows and mouth corners with a sad face), and the mouth is built and moves like a mouth: lips with volume, teeth, a tongue, lips that close for m, round for o and u, and widen for e.
- **Reproduction:** `LIVE_FACE_RAW=1 LIVE_FACE_FRAMES=1 pnpm --filter @holoim/capture exec node --import tsx scripts/run-xr-checks.ts live-face`, then look at the frames under `output/ci-live-face/frames`.
- **Cause:** three faults. (1) The camera face tracker gives weak scores for the parts of an expression that make it read (almost no cheek raise, almost no frown on a sad face, a small share of the range for wide eyes, a resting eye squint of 0.3), and the scores went to the face one to one. (2) The house mouth was a flat patch: thin lips, one teeth row, no tongue, and a raised upper lip that hid the teeth. (3) The model had no normals for its face shapes (`export_morph_normal=False`), so a shape moved the skin but its shading stayed the same: a lifted cheek looked flat from the front. The cheek shape also raised the whole lower lid shell in front of the skin, which showed as a dark band under each eye.
- **Fix:** `src/face/trackedFace.ts` shapes the scores before they reach the face (gains, a resting level taken off, cheeks and lower lids that follow the mouth corners, a sad face read from the lower lip, the frown and the inner brows, a scowl that wrinkles the nose and presses the lips, a small ring for "oo"). The house mouth is rebuilt in `house-base/build.py`: each lip is a rounded roll that ends in a closed corner, there are an upper teeth row (the lower row stays behind the lip), a tongue and a dark cavity, a round mouth opens as an ellipse, the lips move off the teeth, and the smile moves the cheeks and the fold from the nose to the mouth corner. The model now carries normals for its face shapes (the default avatar file goes from 1.3 MB to 2.7 MB), `sparseMorphTargets` stores them sparse in a recorded take as it does the positions, and the cheek shape raises the lower lid half as far. The `live-face` XR check replays hand-made score sets (neutral, smile, laugh, sad, surprise, anger, a spoken sentence) through the camera's own path and asserts what each must and must not move.
- **Not covered:** the headset path has no expression tracking (the camera is released in VR; the face there shows blinks, gaze and a jaw that follows the microphone). The check uses hand-made scores, not a person.
- **Closed:** 2026-11-23.

### B-094 — Authored takes: two performers go into each other, and no bar sees it

- **Area:** `apps/capture/scripts/authoring` (`make.ts`, `lib/arm-quality.ts`, `lib/direct.ts`)
- **Severity:** P2 (a draft that passes every bar shows two bodies in each other)
- **Observed:** 2026-11-23, the goodbye draft v25 passed every bar in `make.ts`, while her head went into his and her hand
  went through his torso.
- **Cause:** the arm bars measure each performer against their own body and the props only. Nothing measured one
  performer against another.
- **Fix:** a new bar, `bodies.<a>-<b>`: on every frame, each skin sample of one performer (torso, head, legs, arms, hands)
  and the surface of what they hold, against the other performer's skin. The limit is 3 cm. `make.ts` writes the depth of
  each frame to `bodies.<a>-<b>.json`.
- **Proof:** the v25 sheet goes 6.3 cm in (her right fingers in his torso at 3.37 s; her head 4.6 cm into his at
  1.67 s), 84 of 211 frames over 3 cm. The goodbye sheet, where her hand rests on his chest, goes 2.2 cm in at
  1.97 s and passes. The head centres confirm it: 25 cm apart where the bar reads 4.2 cm, 37–39 cm apart where it reads 0.
- **Closed:** 2026-11-23.

### B-095 — Authored takes: the crouch pick clips the ball and the right arm snaps, and no bar sees it

- **Area:** `apps/capture/scripts/authoring` (`make.ts`, `lib/arm-quality.ts`, `lib/smoothness.ts`, `lib/direct.ts`)
- **Severity:** P2 (a draft that passes the held-depth bar shows fingers in the ball and an arm that snaps)
- **Observed:** 2026-11-23, the crouch draft v42 passed the held-depth bar at 2.0 mm, while the reviewer saw the ball
  sit on the fingertips, and the right arm snapped between 2.13 s and 2.17 s.
- **Cause:** two measures were missing. The held-depth bar measures how deep the hand goes into what it holds, not
  whether the hand holds it up. The smooth bar finds a stammer, not a snap in one frame, and no bar measured a held
  object: in v45 the ball moved 14.8 cm in one frame at 2.40 s, because the clearing moved the hand out of the shin and
  the crate after the take had fixed the ball's offset. In the solver, two faults made
  snaps: the push out of the arm's own thigh could turn inward (between the legs) from one frame to the next, and the
  goal blend of two overlapping reach beats used only the later envelope, so the end of the earlier beat moved the
  target in one frame.
- **Fix:** two new bars. `arms.support.<id>`: the share of the lower half of a carried object that the fingers or the
  palm hold up, limit 40%, written to `support.<id>.json`. `jump.<id>`: no hand or elbow changes its velocity by more
  than 2 m/s between two frames. `jump.props`: the same limit for each object. In the solver, the push out of the arm's own thigh or shin has an outward share of at
  least 0.5, and overlapping reach, take and put goals blend by their combined envelopes. The eyes share one look target
  (with a small clamped convergence), both lids blink together, and the reach holds get a slow drift.
- **Proof:** v42 fails both arm bars, and v45 fails `jump.props` (4.85 m/s at 2.40 s). The crouch sheet (v46: crate
  0.40 m forward and 0.29 m right, take attack 0.7 s) passes smooth (43%), jump (1.42 m/s), jump.props (1.91 m/s), body
  (1.5 cm), prop (0.7 cm), held (2.5 mm) and support (61%). The rest elbows stay within 2 cm of v41.
- **Not covered:** the grip angle stays at 15° (bar 5°): the wrist limits stop the side grip. A visual review of v46
  still sees the pick come from above, with a fingertip in the ball at 1.97 s, and a fast wrist turn at 3.63 s to
  3.73 s. The committed `sheets/tallest-bar.json` fails `jump.props` (pointer, 3.43 m/s at 6.63 s). The size bar fails at
  2.70 MB (bar 1.80 MB) for the house base: 84% of its sparse morph normal rows are under 0.002.
- **Closed:** 2026-11-23.

### B-096 — Authored takes: the house avatar is over the size bar, and the crouch pick turns the hand 15° from its grip

- **Area:** `apps/capture/scripts/authoring` (`house-base.ts`, `lib/quiet-normals.ts`), `apps/capture/assets/house-base`,
  `apps/capture/public/gltf/models/house-base.glb`
- **Severity:** P2 (every take with the house avatar fails `size.me`; the crouch draft fails `grip.pick`)
- **Observed:** 2026-11-23, the crouch draft v46 failed `size.me` (2.70 MB against 1.80 MB) and `grip.pick` (15.0°
  against 5°).
- **Cause:** size: the morph normals from B-093. In the 2,695,104-byte house base, the sparse morph NORMAL values take
  1,267,704 bytes and their indices 211,652 bytes (the mesh attributes take 743,600, the indices 187,836, the morph
  positions 126,588 and the JSON 149,048). Of the 92,558 normal rows, 84% have no component above 0.002: this is
  Blender noise, at most 0.1°, under one 8-bit shading step. The grip: the ball's grip axis `[0, 2, -1]` pointed where
  the wrist cannot turn, so the solver stopped 15° short and the hand came onto the ball from above.
- **Fix:** `quietMorphNormals` (`lib/quiet-normals.ts`, run by `house-base.ts`) sets each morph normal row under 0.002
  to zero, so the sparse accessors keep only the rows that change the shading. The house base goes from 2.70 MB to
  1.58 MB and each wardrobe from 3.15 MB to 1.99 MB. The crouch sheet uses the grip axis `[-1.5, 2, 0]` and the crate
  at 0.27 m right (was 0.29 m).
- **Proof:** over the 421 frames of the expressions take (avatar `house:clay`), the largest change of a shaded normal
  between the old and the new base is 0.00238 (0.137°); N·L changes by at most 0.61 of one 8-bit step. The crouch v47
  passes grip (0.4 mm, 2.6°), smooth (47%), jump (1.00 m/s), jump.props (1.91 m/s), body (1.5 cm), prop (0.0 cm),
  held (2.1 mm), support (56%) and size (1.58 MB); the rest elbows stay within 2 cm of v41. The pinch passes jump
  (0.63 m/s), body (1.5 cm), twist, wrist, elbow and size (1.58 MB); it holds no object.
- **Closed:** 2026-11-23.

### B-097 — Authored takes: arm joints turn in one frame (the pinch forearm, the crouch shoulder)

- **Area:** `apps/capture/src/ik/ArmIkSolver.ts`, `apps/capture/scripts/authoring` (`lib/pose.ts`, `lib/direct.ts`,
  `lib/smoothness.ts`, `make.ts`)
- **Severity:** P2 (the owner saw the crouch "stammer"; no bar measured a turn about a bone's own line)
- **Observed:** 2026-11-23. The pinch forearm turned 85° in one frame at 4.20 s (a change of 2551°/s in its turning
  speed between two frames). The crouch hand flipped at 3.6–3.7 s, and the right shoulder, upper arm and forearm
  jumped at 4.80 s and came back at 4.90 s (804°/s).
- **Cause:** three faults. (1) The palm roll in `solveArm` is an `atan2` clamped to ±85°, half of it on the forearm:
  when the wanted palm crossed behind, the roll went from +85° to −85°, and the forearm from +42.5° to −42.5°. (2)
  The solver swings the shoulder toward a far target by a share that falls as the upper arm comes nearer. It measured
  from the shoulder the last solve left, so each solve did one step of that loop. The loop is steeper than 1 and does
  not settle: it went between two shoulders (share 0.95, 0.25, 0.74, 0.27 …), and the pose depended on how many
  solves ran in that frame. (3) `steadyTwist` limits the turn speed to 540°/s but not its change, so a palm that
  turned back started at full speed in one frame.
- **Fix:** `shareTwist` gives the forearm bone half of the twist after `steadyTwist`, so it no longer wraps with the
  roll. The solver finds the shoulder share that agrees with its own result by halving (12 steps, from the bind
  shoulder): one target always gives one shoulder. `softLimit` puts a soft knee on the ±85° twist stops, and
  `TWIST_ACCEL` (6000°/s², 200°/s between frames) limits the change of the twist speed, with braking at the goal. A
  new bar, `turn.<id>`, fails a change of more than 250°/s between two frames in the turn of a shoulder, upper arm,
  forearm or hand. Good motion in these takes stays at or under 170°/s (crouch left arm 170, expressions 130, pinch
  left arm 77).
- **Proof:** the pinch goes from 2551 to 276°/s (right hand at 1.00 s, 2 frames over; forearm 115). The crouch v19
  (sheet v47) goes from 804 to 382°/s; all other bars pass, and the rest elbows and wrists stay within 1.7 cm of v41.
  What is left in the crouch is at 1.77 s, where the right hand lifts past the right shin and the clearing passes stop
  at a different depth in each frame; that is a sheet and clearing fault, not a solver loop.
- **Closed:** 2026-11-23 (the crouch `turn.me` stays open as a draft fault).

### B-098 — Authored takes: the crouch hand stops to flip at the lift, and the clearing turns the arm in one frame

- **Area:** `apps/capture/scripts/authoring` (`lib/direct.ts`, `lib/pose.ts`)
- **Severity:** P2 (the opus review of the B-097 crouch saw the hand stop and turn over at the lift)
- **Observed:** 2026-11-23, after B-097. The crouch right hand stopped on the crate and turned its palm over before
  the lift. The right shoulder turned at 382°/s at 1.77 s, where the hand lifts past the right shin. The pinch right
  hand turned at 276°/s at 1.00 s (2 frames over the 250°/s bar).
- **Cause:** four faults. (1) The clearing out of the shins and thighs was found again in each frame, after the
  plan, and it stopped at a different depth in each frame. (2) When a later reach took over the hand from a take,
  the solver went from the take's goal to the reach's goal by the reach's own attack, and waited at the take. (3)
  `turnHand` chose the sign of the take's grip axis in each frame from the hand's direction, so it changed sign
  inside the takeover and turned the hand 180°. (4) The palm roll in `solveArm` used its full angle also when the
  wanted palm was nearly along the forearm, where that angle is not sure.
- **Fix:** `solveTake` runs up to three clearing rounds: each round records the turns that the clearing adds after
  the plan, smooths them over time and adds them to the plan (`addClearing`). A reach that takes the hand over from
  a take moves the goal by the take's envelope (`1 - w / held`) and keeps the weight at least at the take's weight.
  The grip-axis sign of a take is fixed at its first frame, per side. The palm roll is multiplied by a smoothstep of
  the sideways part of the wanted palm (`PALM_ROLL_SURE`, 0.1 to 0.4). No bar changed.
- **Proof:** crouch v27 (sheet v47): the hand flip is gone (right hand 227°/s at 3.67 s, was 890 in v26), the
  shoulder at 1.77 s is 119°/s (was 382), and the left arm stays at 124°/s. grip 0.3 mm 2.7°, reach.show 12 mm,
  jump.me 0.98 m/s, jump.props 1.04 m/s, arms.body 1.4 cm, held 2.0 mm, support 57 %, size 1.58 MB, Quick Look pass;
  the rest elbows and wrists stay within 1.7 cm. Pinch v8: right hand 211°/s (was 276), all motion bars pass.
- **Closed:** 2026-11-23. Two crouch bars stay open as draft faults at the takeover from the pick to the show:
  `turn.me` 333°/s (right forearm, 3.60 s, 1 frame) and `smooth.me` 0 % (right wrist, 3.93 s). The take's grip turn
  still pulls against the show's palm turn while the show takes over, and the show's goal arrives with no speed when
  the take ends while the target still moves. Next fix: fade the take's hand turn by the takeover progress, and keep
  the take's goal moving until the show's attack ends.

### B-099 — Authored takes: a white seam at the wrist cuff, the crouch palm turns late, the pinch ring faces away

- **Area:** `apps/capture/scripts/authoring` (`house-base.ts`, `lib/fit-cuffs.ts`, `lib/direct.ts`, `lib/beats.ts`),
  `apps/capture/assets/house-base/wardrobe-*.glb`, `apps/capture/public/gltf/models/house-base.glb`
- **Severity:** P2 (the opus review of the B-098 drafts saw the seam in both pieces, the late palm turn and the pinch)
- **Observed:** 2026-11-23, after B-098. A white line showed at the right wrist cuff in the crouch and the pinch.
  The crouch palm turned to the show only after 3.1 s, and two bars stayed open (`turn.me` 333°/s at 3.60 s,
  `smooth.me` 0 % at 3.93 s). The pinch palm rolled about 50° in 0.2 s at 1.0 s and the ring faced up, not to the
  camera.
- **Cause:** (1) Seam: not B-096 (the jumper and body buffers are byte-identical before and after it). The jumper
  cuff goes about 3 cm into the hand, with a hand weight of 0.18 to 0.44, where the hand skin has up to 1.0. When
  the wrist turns, the cuff comes out through the hand skin by up to 10 mm. (2) Crouch: the show's palm and goal
  came in only by the show's own attack, and the take left the blend when its settle ended, while the show target
  still moved. At 3.83 s the arm was also at full stretch toward a target 0.42 m forward. (3) Pinch: `palm: toward`
  faces the shoulder-to-target line, which is near the forearm line during the raise.
- **Fix:** `fitCuffs` (in `house-base.ts`) blends the skin weights into each jumper vertex near the wrist: the mean
  weights of the hand-skin vertices within 3 cm (each counted by 1/d²), in by the cuff depth over 2.5 cm, so the
  sleeve end has no jagged edge. The three wardrobes and the public base are redressed. A takeover (a later reach
  while an earlier take holds) has a progress from the middle of the take's hold to the later's arrival: the later's
  palm comes in by it, the take's hand turn goes out by it, the take's goal stays in the blend until the later
  arrives, and the goal moves by the later's envelope. A `reach` takes `palmAt`, a point the palm faces. Sheets:
  the crouch show target is 0.36 m forward (was 0.42); the pinch lift has `"palmAt": "viewer"`. The reach solve's
  wrist goal moves by half the hand's error per round, 16 rounds (`EFFECTOR_GAIN`): a whole step swung the goal
  between two arm lengths near full stretch. No bar changed.
- **Proof:** the cuff comes out 0.0 mm in all frames of both pieces (was 6 to 10 mm). The refit changes only the
  jumper: 182 JOINTS and 200 WEIGHTS of its 2563 vertices, all within 4.7 cm of a wrist joint; every other byte,
  the JSON and the file sizes are the same. On the approved sheets the joints move 0.000 mm in all 181 frames.
  Crouch v43: all motion bars pass, `turn.me` 231°/s (3.80 s, was 333), `smooth.me` 66 % (was 0 %), `jump.me`
  1.25 m/s, `jump.props` 1.37 m/s; grip 0.3 mm 2.7°, reach.show 12 mm, held 2.0 mm, support 57 % (the same as v27);
  the arms at rest 0.0 mm from v27. Pinch v14: `turn.me` 129°/s (was 276), all motion bars pass, the arms at rest
  0.0 mm from v8, the palm and ring face the camera.
- **Closed:** 2026-11-23. Open: B-100, the crouch arm still steps 8 mm in one frame at 1.73 s (was 13 mm).

### B-102 — The live face: the laugh and the sad face are too strong

- **Area:** apps/capture (camera face path, `src/face/trackedFace.ts`)
- **Severity:** P2
- **Observed:** 2026-11-23, by the owner on the B-093 video: "live face is so much better. i would still improve sad
  and laughter, those are a bit too exagerated. maybe the mouth is open too much? we should aim for a pixar-like
  expression".
- **Evidence:** the `live-face` XR check with `LIVE_FACE_FRAMES=1 LIVE_FACE_VIEW=mouth`. In the laugh the jaw
  reached 0.65 and the lip gap at the midline was 98 px of the 640 px mouth view (the smile: 21 px). In the sad face
  the mouth was closed (8 px, the same as neutral), but the frown reached 0.94. So the owner's guess holds for the
  laugh only; the sad fault was the frown.
- **Cause:** the shaper sent the full jaw score to the face in a laugh, and it sent the full sad level to the mouth
  corners. The mouth carried each expression alone.
- **Fix:** the shaper reads a laugh level (a wide smile together with an open jaw). In a laugh the jaw opens to 0.6
  of its value, the upper lip rises less and the lower lip drops less, the cheeks get 0.15 more and the eye squint
  0.06 more. The mouth corners take 0.69 of the sad level, the inner brows 0.9, and the lower lip pushes up with it. A
  smile and speech have a laugh level of 0, so they do not change. The check holds the laugh jaw in 0.3 to 0.5 and
  the sad frown in 0.5 to 0.7 (the bars were "at least 0.4" and "at least 0.6", which asked for the strong faces).
- **Proof:** laugh: jaw 0.65 → 0.39, lip gap 98 → 65 px, cheek raise 0.70 → 0.85, eye squint 0.60 → 0.66, upper lip
  0.76 → 0.57. Sad: frown 0.94 → 0.65, inner brows 0.75 → 0.85, mouth closed. Neutral, smile, anger and speech:
  every channel is equal in every frame. Surprise: 0.01 in its first frame only (the tail of the sad face before
  it). The avatar file does not change (1.58 MB). Two opus design reviews judged the sheets against the clay
  expression sheet; they disagreed on the eye squint (0.75, then 0.60), and the value is between them.
- **Not covered:** no person was in the loop; the sets are hand-made scores.
- **Closed:** 2026-11-23.

### B-103 — Authored takes: a held grip breaks in other pieces after B-099 (stone sD, goodbye v35, baker)

- **Area:** apps/capture (`scripts/authoring/lib/direct.ts`: `solveFrame`'s directions loop, `turnHand`'s take)
- **Severity:** P1 (pieces that passed fail their grip, held and jump bars; a fit search after the miss ran 1 h 16 min)
- **Observed:** 2026-11-23, by the story session (round 4): stone sD fails held 109 mm, support 5 %, jump, turn and
  jump.props; goodbye v35 fails grip.h-bag 14.3 mm 43.3°, held, support and jump.props 15.39 m/s; the baker take
  misses by 56.7 mm 60°.
- **Cause, two faults:**
  1. B-099 (7fb4ffa9ee5c) lets a later reach lead with its palm before it starts. The leading branch ran after the
     line that sets the point that meets the goal, so the later reach's palm center (9 cm from the fist) replaced
     the held take's fist point while the goal stayed the take's. The hand jumped about 10 cm in one frame, and the
     clearing plan made the jump wider. This is the stone 15.3 m/s snap and the baker reach.open miss.
  2. The take's grip axis kept the sign of its first frame. A hand that comes from a palm-down reach (the baker's
     oven door) or a held turn takes the far way round, and the fist then turns about 180° to the grip (the baker
     60°, the goodbye 43.3°).
- **Fix:** a leading later reach keeps the earlier direction's point. Until the take arrives, the grip axis takes
  the nearer sign; from its arrival it keeps that sign, as before. No bar changes. A blend of the two points while
  the later reach takes over also cut the stone snap, but it raised the crouch turn.me to 264°/s, so it is not in.
- **Proof (quick builds, `MAKE_NO_FIT=1`):** baker grip.take 56.7 mm 60° → 4.0 mm 2.8° (pass), reach.open 37 →
  12 mm (pass). Goodbye v35 grip.h-bag 14.2 mm 43.3° → 0.4 mm 8.1°, turn.him 2581 → 515°/s, jump.him 2.87 → 1.93 m/s
  (pass), jump.props 15.28 → 2.55 m/s. Stone sD jump.me 11.63 → 4.69 m/s, turn.me 1845 → 1008°/s, jump.props 15.29
  → 5.73 m/s. Crouch v43 keeps its numbers (turn.me 231°/s, jump.me 1.25 → 1.09 m/s, jump.props 1.37 → 1.17 m/s, grip
  0.3 mm 2.7°, held 2.0 mm, support 57 %). Pinch v14 keeps turn.me 129°/s and every motion bar. The rest of the
  stone, goodbye and baker faults is older than B-098: B-104.
- **Guard:** `scripts/authoring/solver-regression.ts` quick-builds the pieces in `sheets/regression/` (stone sD,
  goodbye v35, the baker, crouch v43, pinch v14, slip sO) and fails when a grip, reach, motion or arm row gets worse
  than its pin. `verify:pr` runs it when a change touches the arm solve. `MAKE_NO_FIT=1` skips the fit search.
- **Slip sO (the 10.5 m/s snap at 4.47 s):** the story branch had no B-099. On main the later reach takes the hand
  while the earlier one settles: jump.me 1.73 m/s, no snap at 4.47 s.

### B-108 — The live face: the eyes do not carry the laugh and the sad face

- **Found:** 2026-11-23, by the owner on the B-102 video: "laugh and sad the mouth is fine, but the eyes are not
  there yet."
- **Cause:** in a laugh the eye squint (0.66) put the upper lid low and flat across the iris, which reads sleepy,
  and the raised lower lid's patch shaded dark up to a hard edge at the cheek (a lid that rises leans out from the
  face to clear the eye, and the patch's normals turned with it). In a sad face the upper lids had only the
  tracker's small blink score, so the eyes showed much white and read worried.
- **Fix:** `apps/capture/src/face/trackedFace.ts`: with the laugh level the cheek raise goes to 1.0, the eye squint
  to 0.58 and eye wide to 0.12 (lower lids up, upper lids open); with the sad level the upper lids come down by
  0.32 of it, only while the signs of a sad face are there, and the inner brows take the full level.
  `easeStillNormals` (`scripts/authoring/lib/quiet-normals.ts`, run by `house-base.ts`) gives each normal delta of
  `eyeSquint` and `cheekSquint` the share `smoothstep(0, 4 mm, move)` of its vertex's move, so the lid patch joins
  the skin with no edge. No shape moves. `house-base.glb` 1,578,220 → 1,559,348 bytes.
- **Proof:** `test:xr:live-face`, before → after. Laugh: eyeSquint 0.66 → 0.58, eyeWide 0 → 0.12, cheekSquint
  0.89/0.81 → 1.00/0.96; mouth and jaw channels: largest difference 0. Sad: eyeBlink 0.36 → 0.45, browInnerUp 0.85
  → 0.94; mouth and jaw channels: largest difference 0. Neutral, smile, surprise, anger, speech: 0 of 44 channels
  differ. New bars: laugh eyeSquint 0.5 to 0.62 and cheekSquint ≥ 0.9; sad eyeBlink 0.4 to 0.55 and browInnerUp ≥
  0.85. `LIVE_FACE_VIEW=eyes` is the close view of the eyes. An Opus design review of the eyes passed the sad face
  and asked for the laugh's lower lid higher (done).
- **Not fixed (model):** the lids cannot slant and the brows do not bend (no such shapes); the grey teeth band and
  the thin lower lip at the laugh corners are in the approved mouth and stay.

### B-112 — House avatar: brows in pieces, a hard fringe edge, a gap at the neck

- **Found:** 2026-11-24, by the owner on a goodbye draft (her face at 5.2 s, head down, camera high). The story
  session made the first renders.
- **Area:** `apps/capture/scripts/authoring/house-base` (`build.py`, `dress.py`, `base.json`),
  `apps/capture/assets/house-base`, `apps/capture/public/gltf/models/house-base.glb`, `public/look-pictures`
- **Cause, brows:** not the camera and not the 3 mm lift. Each brow shape is "the point moved in the face's plane,
  put back on the skin, less the rest point", and shapes add as straight lines on a face that is not flat.
  `browDown` takes the inner end back into the socket's hollow; with `browInnerUp` added the brow is at its own
  height again but still that deep. At rest and in each shape alone the ribbon is 0.8 mm or more clear. With
  `browInnerUp` 1 and `browDown` 1, 40 of the 102 brow vertices are under the skin (to 8.7 mm, 40 % hidden). In the
  "concerned" state face (inner up 0.6, down 0.3), 24 are under (1.75 mm, 21 % hidden), from every camera.
- **Cause, fringe:** not mainly the 56 columns. In the curtain styles (wavyBob, centrePart) the curtain's flare and
  wave were added over the face too, where the curtain has no length: a flat sheet with no thickness stood out
  from the hairline, as far as 4 cm, with a polygon edge, and hung across the brows from a high camera. In every
  style the front rim was a slab's corner, and a lock had 4 columns.
- **Cause, neck:** the ease did not go to nothing all round. Only the rim vertices whose main bone is the neck or
  the head were tapered (the sides, 0 mm). The front and the back of the rim (main bone Spine2) kept 3 to 14.6 mm
  of ease, so the rim was on the neck in two places and off it in two, with the inside in view. The neckline also
  went up and down in steps (z 1.382 to 1.408 m), because a plane test on face centres decides whole faces.
- **Fix:** brows: `build.py` examines every mix of the three brow shapes (each at 0, 0.5 and 1) and, where a brow
  point would go under the skin, the shape that goes deepest gives way (`face.browShapes.mixSteps`). Fringe:
  `dress.py` flares and waves the curtain only where it hangs; the shell has twice the columns within 90° of the
  front (`hair.fine`, `fineWithin`), and where no curtain hangs the thickness comes down to half in a quarter round
  at the hairline (`rim`, `rimOver`). Neck: an opening with a `taperWhole` bone is tapered and pinned all the way
  round, and `build.py` slides each neckline vertex along its own edge onto the collar plane, in every face shape.
- **Proof:** brows: 0 of 102 vertices under the skin, 1.0 mm or more clear, 0 % hidden, at rest, in the concerned
  face and in each tested mix (inner up + down at 1, with outer up, at 0.5, and 0.3 + 0.8), on the slight, medium
  and broad builds. Fringe: no sheet in wavyBob or centrePart; no hair vertex below the top of the brows; the front
  rim's edges 10 mm → 5 mm; examined in the six styles. Neck: the rim's clearance 0 to 14.6 mm → 0.0 mm all
  round; 100 of 100 neckline vertices on the plane (the build stops if one cannot move); examined in clay, ink and light. `house-base.glb` 1,559,348 →
  1,582,852 bytes (bar 1,800,000); her look (wavyBob) 1,613,284 → 1,663,428 bytes; each wardrobe 1.97 → 2.17 MB.
- **Jumper away from the collar:** the first build of this fix also moved 40 sleeve points by 3 to 16.5 mm (medium
  build, y 0.95 to 1.15 m, both arms), and the solver reads the arm's skin from those points: stone sD, stone sE and
  baker left their pins. The cause was not the brows, the fringe or the whole-rim taper. It was the neckline slide.
  The fit's rounds push each jumper point out of the body point by point, and a point in the narrow gap between the
  arm and the side can go to one wall or the other. The smoothing carried the collar's small change to the sleeves
  and some points went to the other wall. Now the collar's fit holds only near the collar: from `keepBeyond` (0.10
  to 0.18 m along the cloth from the neck rim) the jumper is the one fitted without the slide and without the
  whole-rim taper. Against the build before B-112, the medium jumper moves only above y 1.24 m (402 points, 18.4 mm
  at the rim) and no point moves below y 1.2 m.
- **Pins:** none moved. Every case of the solver regression (baker, crouch v43, goodbye v35, pinch v14, slip sO,
  stone sD, stone sE) is at or under the pins of `main`.
- **Not fixed:** the brows do not bend and the lids do not slant (no such shapes).
