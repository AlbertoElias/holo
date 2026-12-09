# HoloIM Workspace Agent Contract

This document is the canonical command and workflow contract for AI agents operating in `/Users/albertoelias/code/holoim-workspace`.

## Repository Boundary

- Workspace is a pnpm monorepo rooted at `/Users/albertoelias/code/holoim-workspace`.
- Runtime apps:
  - `/Users/albertoelias/code/holoim-workspace/apps/capture`
  - `/Users/albertoelias/code/holoim-workspace/apps/viewer-api`
  - `/Users/albertoelias/code/holoim-workspace/apps/viewer-web`
  - `/Users/albertoelias/code/holoim-workspace/apps/knowledge` (read-only Markdown atlas)
- Shared packages:
  - `/Users/albertoelias/code/holoim-workspace/packages/contracts`
  - `/Users/albertoelias/code/holoim-workspace/packages/config-eslint`
  - `/Users/albertoelias/code/holoim-workspace/packages/config-ts`
  - `/Users/albertoelias/code/holoim-workspace/packages/tooling-testing`
  - `/Users/albertoelias/code/holoim-workspace/packages/tooling-scripts`

## Approved Command Entrypoints

Run automation from these scripts unless a task explicitly requires lower-level commands.

### Workspace root

- `pnpm run doctor`
- `pnpm run verify:agent`
- `pnpm run verify:pr`
- `pnpm run verify:hosted`
- `pnpm run verify:fast`
- `pnpm run verify:xr`
- `pnpm run verify:full`
- `pnpm run verify:workspace`
- `pnpm run verify:repo:tooling`
- `pnpm run verify:repo:capture`
- `pnpm run verify:repo:viewer`
- `pnpm run verify:changed`
- `pnpm run test:xr:capture`
- `pnpm run test:xr:viewer`
- `pnpm run test:xr:all`
- `pnpm run test:smoke:pipeline`
- `pnpm run test:portal`
- `pnpm run dev:capture:ai`
- `pnpm run dev:capture:agent`
- `pnpm run dev:capture:status`
- `pnpm run dev:capture:down`
- `pnpm run dev`
- `pnpm run dev:knowledge`
- `pnpm run test:knowledge`
  (set `KNOWLEDGE_E2E_PORT=<port>` to run its e2e on its own dev server when
  another one already holds 4176, which it would otherwise reuse)

### App-level (optional when scoping work)

- `pnpm --filter @holoim/capture run doctor`
- `pnpm --filter @holoim/capture run verify:fast`
- `pnpm --filter @holoim/capture run verify:full`
- `pnpm --filter @holoim/capture run verify:changed`
- `pnpm --filter @holoim/capture run iwsdk:adapter:status`
- `pnpm --filter @holoim/contracts run verify:fast`
- `pnpm --filter @holoim/api run verify:fast`
- `pnpm --filter @holoim/web run verify:fast`

## Pre-Handoff Check Policy

- Default during implementation: run `pnpm run verify:agent`. It derives affected
  workspaces and reverse dependents from package manifests, then fails closed to the
  comprehensive workspace checks if it cannot classify a change safely.
- Pre-push hook: `core.hooksPath` points at `scripts/hooks/git` (set by `pnpm install`
  or `pnpm run hooks:install`; `pnpm run doctor` and the Claude Code SessionStart hook
  repair it, including the absolute `core.hooksPath` the desktop app writes into a
  session worktree's own config, which would otherwise override it). Each push runs the
  changed packages' `lint`, and `typecheck` of those packages and their dependents, in parallel;
  docs-only pushes skip. Bypass only with `git push --no-verify`.
- For documentation-only changes, check the edited content and references; do not
  run application suites solely because a Markdown file changed.
- Required before merging into `main`: pass one pre-merge gate, either
  `pnpm run verify:pr` locally or `pnpm run verify:hosted` (see "Hosted
  gate" below). Do not dispatch hosted CI to substitute for either. Never use
  hosted CI to reproduce or debug a change: after a red gate run, reproduce
  the failure locally (`scripts/ci-emulate.sh`), fix it, and run the gate
  again.

### Emulating CI

When running a check directly does not reproduce a problem, and especially a
failure seen only on CI, run it with `scripts/ci-emulate.sh <command>` (Docker
must be running). It copies the working tree, including uncommitted edits,
into a `linux/amd64` `node:24-bookworm` container (the runner's architecture;
emulated on Apple silicon) pinned to 4 CPUs (`--cpuset-cpus`, so
`availableParallelism()` is 4 and the harness chooses CI's concurrency) and
16 GB, the size of a public repository's hosted runner, sets `CI=true`, and repeats the CI setup (frozen install, `.env`, Prisma,
Chromium and the headless shell the viewer's suites launch, with `--with-deps`;
the same pinned static ffmpeg as CI) before running the command. The pnpm
store, browsers, ffmpeg and the Quick Look virtualenv persist in Docker
volumes, so only the first run downloads them; the architecture-specific ones
are named per platform.
Outputs and Playwright reports are copied to `output/ci-emulate/`.

```bash
scripts/ci-emulate.sh pnpm run test:xr:viewer
scripts/ci-emulate.sh pnpm --filter @holoim/web exec playwright test e2e/ar.spec.ts --repeat-each=20 --workers=1
```

`CI_EMULATE_CPUS` overrides the pinned CPUs (default `0-3`), and
`CI_EMULATE_PLATFORM` the platform (default `linux/amd64`). `CI_EMULATE_MEMORY` overrides the memory
limit (default `16g`). `CI_EMULATE_NODE_HEAP` sets Node's heap in MB (default
`4096`, what Node picks on a 16 GB runner; in a smaller Docker VM Node picks
about 2 GB, and the viewer's Vite build runs out of heap). One emulation runs at a time: Docker Desktop's VM is
usually smaller than two runners, and overlapping runs crash pages and time
out navigations that pass on their own, so `ci-emulate.sh` takes a
one-holder emulation lock, and then one of the check slots that `verify:pr`
runs share (`scripts/verify-lock.ts`; a waiting run prints the holders;
`CI_EMULATE_NO_LOCK=1` skips both).
`CI_EMULATE_LOAD=N` runs N busy loops on the container's CPUs beside the
command, a starved runner: a check that waits wall-clock time for something
the page does on its own clock (frames, the mixer, a GPU readback, a UI fold
timer) fails here instead of on hosted CI, the cause of most CI flakes so far.
Prove a flake fix with `CI_EMULATE_LOAD=2` and `--repeat-each=5` or more. The container is a
close emulation, not the runner image: a failure that reproduces only on
hosted CI is still a defect to explain, not something to rerun.
- `pnpm run verify:pr` is the local pre-merge gate. It runs only the suites the change
  can affect: `scripts/verify-pr.ts` fetches `origin/main`, takes every file that
  differs from the merge-base (commits, uncommitted and untracked), and maps
  them with `scripts/ci-changed-areas.sh`, the mapping hosted CI uses. Doctor
  and `check:ci-areas` always run; quality (lint, typecheck, unit, build,
  shard check), knowledge, pipeline, portal, the Quick Look tool check,
  capture XR and viewer XR follow their areas. The Quick Look tool check
  (`pnpm run test:usdz-tools`: it records the walk take, then runs
  `apps/viewer-api/tools/check_usdz_tools.sh` on it) needs Python with the
  packages in `apps/viewer-api/tools/requirements.txt`; `USDZ_PYTHON` picks
  the interpreter (default `python3`). When they are missing the step prints
  `SKIPPED` with the install commands and passes, so read the log: hosted CI
  is then the first run of that check, and a failure there skips the deploys. The solver regression (`pnpm --filter @holoim/capture run test:authoring:solver`) runs only locally (in `verify:pr` and in the local part of `verify:hosted`), not on hosted CI, when a change touches `apps/capture/scripts/authoring/lib/`, `make.ts` or `sheets/regression/`: it quick-builds each piece in `sheets/regression/` and fails when a grip, reach, motion or arm row gets worse than its pin in `pins.json` (`--write-pins` sets new pins; the diff shows each number that moved). The mapping fails closed (lockfile, unclassified file, no
  merge-base: everything runs). `pnpm run verify:pr -- --dry-run` prints the
  plan; `pnpm run verify:full` (or `verify:pr -- --full`) runs every suite
  (capture XR flows, viewer AR checks, pipeline, portal, Quick Look tool check). Keep `STEPS` in
  `scripts/verify-pr.ts` in step with the CI jobs. `verify:pr` and
  `ci-emulate.sh` runs share the machine's check slots (2 by default;
  `VERIFY_PR_SLOTS` sets the count, the same in every run). Each slot owns a
  block of 100 ports from `VERIFY_PR_PORT_BASE` (default 42000): the log's
  "slot 1" has 42000-42099, "slot 2" has 42100-42199. A run takes a slot for each step that runs and releases it
  after the step; it asks for the same slot again, so its ports stay the
  same. `xr-capture` takes every slot (its real-time checks fail as too slow
  beside another heavy step). The run prints its slot and its ports, and gives each step
  `E2E_BASE_URL`, `E2E_API_PORT`, `E2E_CAPTURE_URL`, `E2E_POLYPIZZA_PORT`,
  `E2E_POLYHAVEN_PORT`, `KNOWLEDGE_E2E_PORT` and `DEV_PORT` from its block, in
  place of values in the environment. When every slot is in use, a run waits
  and prints each holder's PID, branch, worktree and ports; it takes a slot
  when a holder exits, however it dies. Waiters get a slot in arrival order (a
  ticket queue in the git common directory; a worktree that still runs the
  code from before the slots has its own queue, so between the two the order
  is not kept). A free slot whose ports another
  process holds (a server left behind) is not used, and the waiter names the
  process. Only one run at a time in a worktree; a second exits with a
  message. `VERIFY_PR_NO_LOCK=1` takes no slot and no ports. See
  [`docs/features/archive/verify-slots.md`](docs/features/archive/verify-slots.md).
- `verify:pr` does not run a selected step again when the same inputs already
  passed it, in this worktree or another one (`scripts/verify-cache.ts`,
  [`docs/features/archive/verify-result-cache.md`](docs/features/archive/verify-result-cache.md)).
  The log names the earlier pass on a line that starts `[verify-pr] =`. The
  inputs are the files on disk (committed or not), the environment variables
  the code reads, and the tool versions. The browser suites do not count
  Markdown, `docs/` and `apps/capture/scripts/authoring/` as inputs. A viewer
  Playwright step (pipeline, portal, viewer XR) keeps one pass per spec file:
  after a failure or an edit, the next run executes only the spec files with
  no pass. A spec file keeps its pass when another spec file changes, so run
  with `--no-cache` when a change is about state that spec files share. The
  Quick Look tool check, the solver regression, doctor and `check:ci-areas`
  always run.
  `pnpm run verify:pr -- --no-cache` (or `VERIFY_PR_NO_CACHE=1`) and
  `verify:full` run every selected step and still store passes: use one when
  you doubt a stored pass, for example after a flaky test. The cache turns
  itself off, with a printed reason, when it cannot decide (packages that do
  not match `pnpm-lock.yaml`, an unmerged index). A run takes a check slot
  only for a step that runs (doctor and `check:ci-areas` do not need one),
  so a run with no step to execute does not wait for another session.
- `verify:pr` writes its exit code to `output/verify-pr.exit` when it ends.
  Wait on that file, not on the log:
  `until [ -s output/verify-pr.exit ]; do sleep 20; done` (give a watcher at
  least 40 minutes for a full run). Use `grep -a` on logs; NUL bytes made grep
  skip them as binary, and the driver now prints them as `\0`.
- If GLTF export/import contract is touched, run:
  1. `pnpm run verify:repo:capture`
  2. `pnpm run verify:repo:viewer`
  3. `pnpm run test:smoke:pipeline`

## Fast Agent Loop

Iterate on the narrowest check that exercises the change, then widen once
before pushing. Measured locally on Node 24 (M-series, shared machine):

| Step | Command | Wall time |
|---|---|---|
| Docs-only edit | `pnpm run verify:agent` (runs Knowledge `check:docs` only) | ~2 s |
| One package edit | `pnpm run verify:agent` | 5–10 s |
| One capture XR check | `pnpm --filter @holoim/capture run test:xr:<mock\|recording\|take\|flows\|terrain\|hands\|height\|body\|pointing\|object\|summon\|face\|live-face\|mic-mouth>` | 10–45 s |
| One replay fixture | `XR_REPLAY_ONLY=walk-forward pnpm --filter @holoim/capture run test:xr:body` | ~25 s |
| All capture XR checks | `pnpm run test:xr:capture` (checks run in parallel) | ~1.5 min |
| Body fault matrix | `BODY_REPLAY_FAULTS=1 pnpm --filter @holoim/capture run test:xr:body` (`BODY_REPLAY_FAULT=<name>` for one) | ~2 min |
| Hosted gate (pre-merge) | `pnpm run verify:hosted` (in the background) | local fast checks, then the hosted jobs for the changed areas |
| Hosted CI (manual, full) | `gh workflow run CI --ref main` | ~3.5–4.5 min |
| Hosted CI (push to main) | automatic on merge/push | only suites for the changed areas, minus suites a green gate run passed on the same tree; docs-only runs no suites |

- Run anything that can pass two minutes (the full XR suite, `verify:pr`,
  CI) in the background and wait for its completion notice. To wait on CI, run
  `gh run watch <id> --exit-status` in the background; do not poll with
  `until grep` or `sleep` loops.
- Browser checks (`test:xr*`, the viewer's Playwright suites) load a test
  build under `vite preview`: the production build plus
  `HOLOIM_TEST_BUILD=1` (IWER injected, test hooks kept, relative `/api`),
  in `output/test-builds/<app>/<variant>`. It rebuilds only when the app's
  sources or the workspace packages change (about 20 s for the viewer,
  10 s for capture); `node packages/tooling-testing/src/test-build.mjs
  build <web|capture>` builds one ahead of time. `HOLOIM_VITE_DEV=1` serves
  the Vite dev server instead, for debugging. Test hooks gate on
  `testHooks` (`src/testHooks.ts`), never `import.meta.env.DEV`;
  `node scripts/check-prod-bundle.mjs` fails a production viewer `dist`
  that carries them or IWER.
- `test:xr*` starts its own server on the first free port from `5174`,
  so a stale server does not block it. Reuse one you started from the same
  worktree with `REUSE_DEV_SERVER=1 BASE_URL=https://127.0.0.1:<port>/`; never
  reuse a server from another checkout, which serves other code.
- Parallel checks write each check's output to
  `apps/capture/output/xr-checks/<name>.log` and print it when the check ends.
  Set `XR_CHECK_CONCURRENCY=1` for serial, streamed output.
- CI splits capture XR checks across 2 runners with `XR_SHARD=<i>/2`, which
  packs the listed checks by their CI cost (`CHECK_COST` in
  `run-xr-checks.ts`) so every check runs exactly once. Actions bills each
  job rounded up to the minute against a monthly cap, so add shards or jobs
  only when the wall-time win outweighs the extra billed minutes.
  Each runner still runs its slice serially: this private repo's
  `ubuntu-latest` runner has 2 vCPUs, so the default is 1. Running 2 at a time
  passed on the branch but timed out on main: the hand and body checks each
  open 2 pages at once, and cold page loads then pass the 30 s goto limit.
  The pipeline job runs its specs in 11 shards, the viewer mocked suite in 4
  and the VR checks in 2, each a script balanced by measured wall time
  (`test:e2e:pipeline:shard<i>`, `test:e2e:mocked:shard<i>`,
  `test:e2e:xr-viewer-vr:shard<i>` in
  `apps/viewer-web/package.json`); `pnpm run check:e2e-shards` (after a
  build: quality in CI, `verify:pr` locally) fails unless the shards run each test exactly once. Update
  `CHECK_COST` and those scripts from the CI timing artifacts
  (`xr-checks-shard-*.json`, `playwright-web-*.json`) when a cost changes a lot.
- `pnpm run check:ci-areas` feeds every tracked file through
  `scripts/ci-changed-areas.sh` and fails if a source change would select no
  CI suite (skipped jobs report green). Run it (also in `verify:pr`) after
  editing the selector or adding a top-level path. The CI gate fails the same
  case: no area, not `docs_only`, not `no_suite`.
- Videos (`HAND_REPLAY_VIDEO=1`, `BODY_REPLAY_VIDEO=1`, `FACE_VIDEO=1`) screenshot every frame
  and multiply wall time; combine them with `XR_REPLAY_ONLY`.

## Feature Delivery Contract

Follow the canonical process in `docs/FEATURE_WORKFLOW.md` (roles, delivery
sequence, testing rules, and where state lives). This contract remains
canonical only for commands and validation tiers; never present IWER evidence
as physical-headset validation.

## Port Policy

Primary ports:

- Viewer API: `3001`
- Viewer web: `3174`
- Capture dev: `5173`
- Capture mock VR: `5174`
- Capture pipeline E2E: `5175`
- Knowledge Atlas: `http://127.0.0.1:4176` (loopback-only, no XR runtime)

Rules:

- Viewer web E2E and smoke tests assume `https://localhost:3174`.
- Capture XR checks prefer `https://127.0.0.1:5174`.
- `verify:pr` moves every suite to its slot's port block (from 42000); see
  "Pre-Handoff Check Policy" above.
- Use `https://localhost:*` for desktop/local XR emulation and a non-localhost secure origin for native mobile/headset WebXR.
- When a required port is occupied, scripts should fail fast with a clear message.
- IWSDK's managed capture runtime owns `5174`; stop it with
  `pnpm run dev:capture:down` before starting a separate mock-XR server there.
  Another worktree can run its own managed runtime with
  `CAPTURE_RUNTIME_PORT=<port>`.

## Test Environment Contract

Supported env vars for smoke and XR scripts:

- `DEV_HOST` (default `127.0.0.1`)
- `DEV_PORT` (default `5174` for capture checks)
- `BASE_URL` (default derived from host/port)
- `E2E_BASE_URL` (default `https://localhost:3174`)
- `E2E_API_PORT` (default `3001`; use a free port for isolated local integration)
- `REUSE_DEV_SERVER` (`1` to reuse existing server)
- `HOLOIM_VITE_DEV` (`1` serves browser checks from the Vite dev server instead of the test build)
- `HOLOIM_TEST_BUILD_FORCE` (`1` rebuilds the test build even when its sources are unchanged)
- `STARTUP_TIMEOUT_MS` (default `30000`)
- `XR_CHECK_TIMEOUT_MS` (default `120000` per capture XR check, `360000` for `body` and `face`; this only stops hangs, and setting it applies to every check)
- `XR_TEST_VIEWPORT` (default `320x180` for capture XR checks; set `1280x720` when inspecting the page live)
- `E2E_CAPTURE_URL` (default `https://127.0.0.1:5175/` for the pipeline test's capture server)
- `HAND_REPLAY_FIXTURES` (default `fixtures/input-recordings` for `test:xr:hands`)
- `HAND_REPLAY_VIDEO` (`1` renders a spectator video of each hand replay; needs `ffmpeg` to encode)
- `BODY_REPLAY_FIXTURES` (default `fixtures/body-recordings` for `test:xr:body`)
- `BODY_REPLAY_VIDEO` (`1` renders a third-person video of each body replay with the tracked head path; needs `ffmpeg`)
- `BODY_REPLAY_FAULTS` (`1` breaks each body behavior in turn and requires its metric to fail; `BODY_REPLAY_FAULT=<name>` runs one)
- `BODY_REPLAY_CONCURRENCY` (default `2` body replays at once; results do not depend on it)
- `FACE_VIDEO` (`1` renders the face check's close-up video and contact sheet to `output/ci-face/`; needs `ffmpeg`)
- `CAPTURE_IWER_DEVICE` (`metaQuestPro` emulates the Quest Pro, the one IWER device with eye gaze; the runner builds and serves a second test build with it for the `face` check)
- `HAND_REPLAY_CONCURRENCY` (default `2` hand replays at once; results do not depend on it)
- `XR_REPLAY_ONLY` (substring, comma-separated for several: replay only matching hand or body fixtures; with `BODY_REPLAY_FAULTS=1`, only faults on those fixtures)
- `XR_SHARD` (`<index>/<total>`, 1-based: `test:xr*` runs one cost-balanced slice of the listed checks; CI uses 2 slices)
- `XR_CHECK_CONCURRENCY` (capture XR checks run at once by `test:xr*`; default half the CPUs, from 1 to 3, so 1 on CI; results do not depend on it)
- `XR_TEST_MODE` (`iwer` or `off`; legacy aliases normalize to `iwer`, and the shim remains unit-test-only)
- `XR_TEST_ARTIFACT_DIR` (optional output path)

## Agent Uploads (Showcase Pieces)

Agents publish showcase holograms as the agent creator account, "Claude
(agent-authored)", never as the user, with no sign-in token in chat:
`pnpm --filter @holoim/capture run showcase:upload --api https://holoim-api.fly.dev <scene>`.
The script reads the agent token for that host from the macOS Keychain
(service `holoim-agent-upload`, account `holoim-api.fly.dev`); `--whoami`
only prints the account. `HOLOIM_SESSION`, when set, still wins. Never read,
print, copy or paste the token; if the upload says the token was refused,
ask the user to set it up again. Do not scrape session tokens from
transcripts or other sessions.

The user's one-time setup, after a deploy that includes the `ApiToken`
migration (the agent account's email is a plus-address of the user's, kept
out of the repo):

```bash
scripts/agent-upload-token.sh setup https://holoim-api.fly.dev --email <agent account email>
scripts/agent-upload-token.sh revoke https://holoim-api.fly.dev   # deletes the API row and the Keychain entry
scripts/agent-upload-token.sh list https://holoim-api.fly.dev
```

Setup makes the token on the Mac and sends only its SHA-256 hash to
production through `fly ssh console`; the API stores hashes only. An agent
token may upload and read `GET /auth/me`; renaming the account and deleting
holograms answer 403. On the API host, `src/agent-token.ts` also has
`move --from <email> --to <email> [--id <id> ...] [--apply]` to give
holograms to the agent account (dry run without `--apply`). Background:
`docs/features/archive/agent-upload-token.md`.

## When-To-Run Matrix

| Task type | Required commands |
|---|---|
| Documentation only | `pnpm run verify:agent` (docs link check) plus checking edited content and referenced commands |
| Tooling/config changes | `pnpm run doctor` plus checks affected by the configuration |
| Agent edit loop | `pnpm run verify:agent` |
| API upload or GLTF contract change | `pnpm run verify:agent` + `pnpm run test:smoke:pipeline` (real capture export → upload → viewer render) |
| XR behavior change | `pnpm run verify:agent` + `pnpm run verify:xr` |
| Pre-merge | `pnpm run verify:pr` locally, or `pnpm run verify:hosted` |

## CI Contract

- `.github/workflows/ci.yml` exposes one stable check on main: `CI Gate`.
  It triggers on pushes to `main`, on pushes to `gate/<tree>` refs (the
  hosted gate) and on manual dispatch, never on other branches. Agents use
  `pnpm run verify:agent` in the edit loop and `pnpm run verify:pr` or
  `pnpm run verify:hosted` before merging (see Pre-Handoff Check Policy).
- On a push to `main`, a `changes` job (`scripts/ci-changed-areas.sh`,
  diffing from the last successful CI run on `main` found by
  `scripts/ci-push-base.sh`, falling back to the push's `before`) selects
  only the suites that exercise exactly the changed files: quality, unit
  tests and production build (one runner), capture XR checks (2 shards),
  viewer AR and Knowledge Atlas checks (4 shards), capture → viewer pipeline
  (6 shards), the Quick Look tool check,
  and portal view checks. Files no suite tests select nothing and the gate
  passes on skips: docs and `.md`, workflows and `.github/actions`, shell
  and Node scripts, agent tooling, editor and package-manager config, and
  `package.json` / `pnpm-workspace.yaml` (dependency edits also change
  `pnpm-lock.yaml`). `scripts/*.ts`, `tsconfig*.json` and the root
  `.oxlintrc.json` select quality only; `fly.toml` and `.dockerignore` select only the API
  deploy. `pnpm-lock.yaml`, shared packages (`contracts`, `tooling-testing`,
  `ui-dom`, `xr-*`) and unclassified
  files select every suite (fail closed). The `changes` job runs the
  selection scripts on every push; to exercise an edited CI job, run the
  hosted gate (`pnpm run verify:hosted`), which runs the jobs your change
  selects, or dispatch CI manually, which always runs every suite. Jobs share
  `.github/actions/setup` (pnpm, Node, install, Prisma, cached Playwright
  Chromium). Wall time follows the slowest selected job, not their sum.
  There is no separate heavy tier and no weekly schedule; dispatch CI
  manually to check runner-image or dependency drift on unchanged code.
- Hosted gate: `pnpm run verify:hosted` (`scripts/verify-hosted.ts`,
  design in `docs/features/archive/hosted-branch-gate.md`). It needs a committed,
  clean tree on a branch. It runs doctor, `check:ci-areas`, lint and
  typecheck, unit tests and (when `verify:pr` would) the solver regression
  for the changed areas, with the `verify:pr` result cache and no lock. Then
  it pushes the branch and `refs/heads/gate/<tree>`: the branch merged with
  `origin/main` (origin/main first parent, "Merge branch '<branch>'"), or
  `HEAD` when it already holds `origin/main`. The gate run selects the suites
  that `main` would select, never deploys and never builds the API image. The
  command waits by itself, prints one line per finished job, then PASSED or
  FAILED with the failed jobs and the failed test lines, and writes
  `output/verify-hosted.json` and `output/verify-hosted.exit` (0 pass,
  1 fail, 2 setup error: a dirty tree, a conflict with `origin/main`, a run that did not start or finish in time, a GitHub API error after 3 tries, or a stop by signal; the gate ref is deleted on each of these after the push).
  A red run of the same commit does not count again: the next gate run starts a new run.
  The branch and gate ref go up in one atomic push. When only browser-suite jobs failed (a timeout
  shows as cancelled), it reruns the failed jobs one time. A green rerun
  passes the gate but prints FLAKY with the tests of the first attempt:
  commit a `BUGS.md` record of each (new, or "observed again") on the branch
  before the merge, then merge the branch (the tree changed, so `main` runs
  the suites again). A second
  failure, or a failure of the quality job (lint, typecheck, unit tests,
  build), the area selection or the Quick Look tool check, is red with no
  rerun. It deletes the gate ref and its Actions caches at the end. Run it in the background and wait for it to exit. On PASSED, land
  the exact commit it printed (`git merge --ff-only <commit>` in the main
  checkout, then push): the push to `main` then skips each suite that the
  gate run passed on the same tree within 24 hours
  (`scripts/ci-gate-reuse.sh`); the CI Gate summary names the gate run. If
  `main` moved, merge again; the tree is new and the suites run on `main`.
- Deploy secrets live in the GitHub environment `production`, whose
  deployment-branch policy is main only. Every job that reads one
  (`api-image` and the deploy jobs in `ci.yml` and `deploy.yml`) names
  `environment: production`, so a run on any other ref cannot read them.
  `deploy.yml` also runs only on `main`: a rollback is a revert on `main`.
- Deploy runs inside `ci.yml` on `main`: each app deploys as soon as every
  suite that exercises it has passed (API ← quality, pipeline, portal;
  viewer ← quality, viewer e2e and VR, pipeline, portal; capture ← quality,
  capture XR, pipeline, portal), and only apps changed since the last fully
  green CI run deploy (the same scripts; with no usable previous run it
  deploys everything). The viewer and capture deploy the bundles `quality`
  built; the API image builds and pushes while the tests run and is then
  released by tag. When one push changes the API and the viewer, the viewer
  deploys after the API. Never diff a merge commit against `HEAD^`: that
  misses the merged branch. A docs- or tooling-only merge deploys nothing.
  Test jobs cancel superseded copies through job-level concurrency groups;
  deploy jobs never cancel. `.github/workflows/deploy.yml` is manual only:
  it rebuilds and deploys the chosen `targets` (`all`, `api`, `web`,
  `capture`; default `all`) in the same per-app groups.
- Capture XR checks are deterministic: they take capture's manual clock
  (`__setManualClock`), advance simulation only through `advanceTime`, and freeze
  the page's timers after XR session entry so IWER's per-frame compositing cannot
  load the runner. Results must not depend on host speed; a check that passes
  locally and fails on CI is a defect in the check or the app.
- The checks are TypeScript run by `tsx`. Page hooks are typed once in
  `apps/capture/src/runtime/automationHooks.ts` (global `Window`), and control
  names come from `CONTROL_NAMES` in `@holoim/xr-ui-core`, so a renamed hook or
  label fails typecheck. To show a change to the checks proves the same thing,
  run them in parallel on `main` and on the branch and compare the two
  `apps/capture/output` folders with
  `node --import tsx scripts/compare-xr-reports.ts <before> <after>` (from
  `apps/capture`); it drops timings and paths and compares numbers within the
  tolerances it declares.
- Test retries are disabled. Flakes must remain visible and be fixed rather than
  hidden by reruns.
- Every job has a hard timeout. Timed commands write JSON to
  `output/test-results/` and append their duration to the GitHub job summary.
  The same folder gets per-check durations from `run-xr-checks.ts`
  (`xr-checks[-shard-<i>of<n>].json`) and Playwright JSON reports
  (`playwright-web-<script>.json`, `playwright-knowledge.json`) with per-test
  durations.
- Browser diagnostics are uploaded only after failures. Timing artifacts are kept
  for successful and failed runs so regressions can be compared without bloating
  every artifact set.

## Git Conventions

- Treat this workspace as one monorepo for commits and branches.
- Name branches by change type, never by agent: `feature/*`, `bug/*`, `docs/*`,
  `infra/*` (see "Sharing work between agents" in `AGENTS.md`).
- Keep changes app-local unless a shared contract/tooling update is required.
