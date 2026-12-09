# Feature brief: verify:pr runs side by side (port lease and check slots)

**Lead:** Claude (branch `infra/port-leases`; first built on `infra/verify-slots`)
**Status:** Complete (delivered 2026-12-09)
**Layer:** None. Developer tooling; no product behavior changes.

## User outcome

Many agent sessions share one laptop. Today only one `verify:pr` (or
`scripts/ci-emulate.sh`) runs its checks at a time, so a run with real work
waits for every run before it. Measured on 2026-11-24: waits of 1040 s, 1061 s
and 1171 s before 114 s to 1588 s of work.

After this change, two or more runs from different worktrees run at the same
time on their own ports. A run waits only when every check slot of the machine
is in use, and the waiting run prints who holds the slots.

## Scope

**Included:**

- Check slots in place of the one-holder lock in `scripts/verify-lock.ts`. The
  number is a constant default from the measurement below;
  `VERIFY_PR_SLOTS` sets it. Waiters keep the arrival order of B-110, and the
  kernel releases a slot when its holder exits, however it dies.
- A port lease that comes with the slot: a block of ports for each slot, and
  `verify:pr` gives each step the port variables of its block.
- `scripts/ci-emulate.sh` takes one slot, and keeps one emulation at a time
  (Docker's VM on this machine has 8 GB; one emulation asks for 16 GB).

**Excluded:**

- A hosted-runner gate on branches. It is on `main` now as
  `pnpm run verify:hosted` (brief `archive/hosted-branch-gate.md`); this
  feature does not change it.
- Changes to the lint or typecheck tools. Oxlint and the native `tsc` are on
  `main` now (brief `archive/oxlint-tsgo.md`); this feature does not change
  them.
- New concurrency inside a suite (more Playwright workers, more shards).

## Undo

None. The feature adds no authoring action.

## What shares the machine today (sweep, 2026-11-24)

Every suite that `verify:pr` runs already reads a variable for each port it
binds. Nothing sets them, so every run uses the defaults and two runs collide.

| Step | Servers it starts | Variables |
|---|---|---|
| knowledge | Vite dev server (reuses a server on the port when not on CI) | `KNOWLEDGE_E2E_PORT` (4176) |
| pipeline, portal | viewer test build, capture test build, test API, Poly Haven and Poly Pizza stand-ins | `E2E_BASE_URL` (3174), `E2E_CAPTURE_URL` (5175), `E2E_API_PORT` (3001), `E2E_POLYHAVEN_PORT` (3199), `E2E_POLYPIZZA_PORT` (3198) |
| usdz-tools | capture test build (`E2E_CAPTURE_ONLY=1`) | `E2E_CAPTURE_URL` |
| xr-viewer | viewer test build | `E2E_BASE_URL` |
| xr-capture | capture test builds: the first free port from `DEV_PORT` (5174), more servers from the next ports | `DEV_PORT` |
| unit, solver regression, lint, typecheck, build | no fixed port (unit tests listen on port 0) | none |

Shared state other than ports:

- The test API makes a new SQLite database and upload folder in a temporary
  directory for each start (`scripts/test-api.ts`). Nothing to change.
- Test builds, reports and `output/` are inside each worktree. Nothing to change.
- `CAPTURE_RUNTIME_PORT` moves the managed capture runtime; no `verify:pr` step
  starts that runtime, so the lease does not set it.
- Two runs in one worktree share `output/` (`verify-pr.exit`, reports, test
  builds). So only one run at a time is permitted in a worktree.

## Design decision

### Slots

`N` slots are `N` loopback TCP listeners, `VERIFY_PR_LOCK_PORT + k` for
`k = 0 … N-1` (default 39417 …). This brief counts slots from 0, as the code
does; the log counts from 1 ("holding slot 1 of 2" is slot 0, ports 42000-42099). A run holds slot `k` while it listens on
that port. This keeps the properties of the old lock: binding is exclusive,
the kernel frees the port when the process dies, and a client that connects
reads the holder's record (now with the slot and the ports).

Slot 0 is the old lock port. A worktree that still runs the old code waits for
slot 0 only, and uses the default ports, which no new run uses. So old and new
runs do not collide while the worktrees move to the new `main`. A new run
tries slot 0 last, so it does not take the only slot of an old-code waiter
while another slot is free.

Arrival order stays as in B-110: one ticket queue in the git common directory.
Only the oldest live ticket may take a slot. It takes a free slot and removes
its ticket; then the next ticket is the oldest and takes the next free slot.
A waiter touches its ticket on each poll (at most every 5 s). A ticket whose
PID is dead, or that nobody touched for 60 s, is removed. This replaces the
24-hour rule of B-110: a ticket of a dead waiter whose PID is in use again no
longer blocks the queue for a day.

`N` is `VERIFY_PR_SLOTS` when set, else a constant default of 2. A formula from
the CPU count and the memory is not used: each run computes `N` from its own
code and environment, so the real limit is the largest `N` that any run uses,
and a constant makes that limit clear. `VERIFY_PR_SLOTS` must be the same in
every run.

### One run in each worktree

`verify:pr` writes `output/verify-pr.pid` with an exclusive create. When the
file names a live `verify-pr` process, the second run exits with code 2 and a
message. A PID of a dead run (or a PID in use by a different program) is
replaced. `--dry-run` writes nothing.

### Steps of a killed run

Each step runs in its own process group. SIGINT, SIGTERM and SIGHUP stop the
groups, as before. A `kill -9` runs no handler, so a small guard process holds
a pipe from `verify:pr` and gets the group of each running step. When the pipe
closes, the guard sends SIGTERM to each group, then SIGKILL after 5 s.
Playwright starts each web server in a process group of its own, so the stop
and the guard also signal the group of each descendant of a step (found with
`ps`). So the servers of a killed run do not stay on its ports or load the CPU.

### Port lease

Slot `k` owns ports `VERIFY_PR_PORT_BASE + 100 k` to `+ 99` (default base
42000, under the 49152 where macOS starts its ephemeral ports):

| Offset | Variable |
|---|---|
| 0 | `E2E_BASE_URL=https://localhost:<port>` |
| 1 | `E2E_API_PORT` |
| 2 | `E2E_CAPTURE_URL=https://127.0.0.1:<port>/` |
| 3 | `E2E_POLYPIZZA_PORT` |
| 4 | `E2E_POLYHAVEN_PORT` |
| 5 | `KNOWLEDGE_E2E_PORT` |
| 50 | `DEV_PORT` (capture XR; its extra servers use the next ports) |

`verify:pr` gives these variables to each step it runs, in place of values in
the environment: a port in the environment can be another run's, so the lease
always wins. Only `VERIFY_PR_NO_LOCK=1` (no slot, no lease) lets the suites use
the environment's values or their defaults.

The variables go to the steps only, not into `verify:pr`'s own environment,
from which the result cache computes its keys. So the keys do not change from
slot to slot. Two notes on that:

- The cache leaves the port variables out of the key (`NEUTRAL_ENV`) and keys
  a `*_URL` value without its local port, so a pass from slot 0 also skips the
  step in slot 1.
- The capture test build for the viewer's suites is made for its capture
  origin (`VITE_CAPTURE_ORIGIN`, from `E2E_CAPTURE_URL`), and
  `test-build.mjs` keeps one build folder for each origin. So the first run in
  a slot builds that variant once (about 20 s); later runs in the same slot
  and worktree use it.

After a run binds a free slot, it probes the slot's ports. When a process
listens on one of them (a server left by a killed run, or another program),
the run releases that slot and prints the port and the process. When every
slot is unusable in this way, the run waits and prints the notes until a port
is free; it does not stop.

### A slot for each step, and steps that take every slot

A run holds a slot only while one of its steps runs. It takes a slot before
each step that runs and is not `free`, and releases it after the step. For the
next step it asks for the same slot first, so the ports (and the capture test
build of that origin) stay the same. Two reasons:

- A step that cannot share the machine (`alone` in `STEPS`) takes every slot.
  If runs held their slot for the whole run, such a step would wait until
  every other run ended (about 25 minutes for a full run).
- A run that waits gets in at the next step boundary of a run in progress, not
  at its end.

To take every slot, the run first holds no slot, then waits in the same queue.
When its ticket is first, it binds each slot that becomes free and keeps it
until it has all of them. Only the first ticket binds, and no run asks for
more slots while it holds one, so two such runs never wait for each other.

`xr-capture` is `alone`: it runs checks bound to real time (below). The
viewer's suites (pipeline, portal, xr-viewer) share the machine; they run
slower, and they pass.

## Measurement (2026-11-24)

Two worktrees, on moved ports (42000 and 42100), the suites started directly
under the old lock, so no other `verify:pr` ran at the same time. Other
sessions loaded the machine too (renders, a Quick Look conversion, and during
pair 2 an authoring review left without its parent, at 3.5 CPUs for 47
minutes). Machine: 10 CPUs, 32 GB.

| Pair | Suite | Alone (stored passes) | Side by side | Result |
|---|---|---|---|---|
| 1: pipeline ∥ capture XR, then xr-viewer (load mean 45, maximum 61) | pipeline | about 770 s | 1357 s | passed |
| | xr-capture | about 165 s | 293 s | FAILED: mic-mouth, "only 2 or 3 frames (the page ran too slowly to judge)" |
| | xr-viewer | about 531 s | 1017 s | passed |
| 2: capture XR ∥ capture XR (load mean 111, maximum 217) | xr-capture (A) | about 165 s | 1608 s | FAILED: mic-mouth, height, terrain, ui, held-states, take |
| | xr-capture (B) | about 165 s | 1562 s | FAILED: ar-record (`marks-low-fps`), mic-mouth |

What this shows:

- Capture XR has checks bound to real time. Mic-mouth plays real sound through
  an `AudioContext` and samples the face on each animation frame; with fewer
  than 4 frames in a part of the sound it fails as too slow. Ar-record checks
  its camera keys per second. These checks are correct; they need the CPU. So
  `xr-capture` takes every slot. Pair 2 ran under a load from outside the
  slots as well, so its many timeouts do not measure two capture runs alone;
  pair 1 at load 45 is enough to show the failure.
- The viewer's suites pass side by side, at about 1.8 times their time alone.
  Pair 1 took 1357 s in all, against about 1466 s for the same suites one
  after the other. On this machine two heavy runs give little more
  throughput. The gain is the wait: a short run no longer waits about 20
  minutes behind a long one.
- Slots: 2 by default. More than two heavy steps would slow each one more,
  with no gain in throughput.

## Failed acceptance attempts (2026-11-24 and 2026-11-26)

Two earlier acceptance attempts did not finish. Neither failure came from the
slot or port code. The Mac slept, and once it also lost its network. Source:
`pmset -g log` (its history starts 2026-11-24 13:19 EST), the logs and the
`test-results` of both worktrees (copied to `output/evidence/` of this
worktree, which git ignores). Times are EST.

**Attempt 1 (2026-11-24).** A script ran each round under the old one-holder
lock of the main checkout, with `VERIFY_PR_LOCK_PORT=39600`.

| Run | Start | Wall time | Result |
|---|---|---|---|
| A alone | 09:29:45 | 10294 s | exit 1 |
| Round 1, A and B | 16:20:04 | 8730 s each | exit 1, both |
| Round 2, A and B | 18:45:35 | 6412 s and 7482 s | exit 1, both |
| Round 3, A and B | 20:50:17 | 8135 s each | exit 1, both |

- From 13:19 onward the Mac was asleep on battery. It woke only for DarkWake
  maintenance periods of a few seconds. Each round started and stopped at a
  DarkWake: 16:20:01, 18:45:33, 20:32:27, 20:50:15 and 23:05:51.
- So the runs made progress only during these short wakes. Each wake moved
  the clock forward by many minutes, so the test timeouts expired together
  (for example `apps/viewer-api/test/agent-token.test.ts`, which uses its own
  temporary directory and database). This is why A and B stopped in the same
  second.
- The load averages of 22 to 46 that were recorded then are samples from
  these wakes. They are not the cause.
- The run alone (09:29 to 12:21) is before the start of the `pmset` history.
  Its cause is not proven.

**Attempt 2 (2026-11-26).**

- Round 1 got the old lock at about 11:06. The Mac was in Clamshell Sleep (lid
  closed, on battery at 89 %) from 11:20:34 to 16:29:56. These five hours are
  the "lock held for six hours" that other sessions saw.
- After the wake, both runs started `knowledge` at 16:54:22 and then
  `pipeline`. At 16:57:44 and 16:58:25, both runs failed the same test,
  `apps/viewer-web/e2e/camera-take.pipeline.spec.ts`. The page fixture
  (`e2e/bootstrap.ts`) failed on two console errors:
  `Failed to load resource: net::ERR_INTERNET_DISCONNECTED`. Chrome gives
  this error when the operating system reports no network. The suite has
  `retries: 0`.
- The pipeline pages load files from outside hosts (webxr-input-profiles on
  jsdelivr, api.dicebear.com, the Draco decoder on gstatic, drei-assets on
  raw.githack, `@iwer/sem` on unpkg). The tests do not route these requests,
  so the suite needs the internet. The Mac was on battery 27 minutes after a
  wake. This is not a port collision: each run had its own block.
- At 17:52 the battery was at 1 % and the Mac went into Low Power Sleep. Round
  2 then stopped until the restart on 2026-11-27.

**What follows for the acceptance runs.**

- The slot and port code had no part in these failures, so no code fix in
  this feature's scope follows from them.
- Two defects outside this scope stay open: the pipeline suite needs the
  internet (B-117), and `verify:pr` does not see that the machine slept during
  a step (a known limit below).
- Each acceptance run below starts on AC power, under `caffeinate -dims`, with
  `uptime` read before it. Its record includes the `pmset -g log` lines for
  its time span, to show that no sleep occurred.

**Third attempt (2026-12-07, stopped at the run alone).** The Mac was on AC
power, under `caffeinate -i -s`; the run started at 21:56 at a load of 6, with
no other `verify:pr` in progress. The run alone failed after 981 s in the
pipeline step: `place-capture.pipeline.spec.ts:617` got `usdzStatus` "failed".
A rerun of that spec file alone (`--repeat-each=3`, with the API log kept by
`DEBUG=pw:webserver`) failed the same test once in 3. The API log shows
`glb_to_usdz.py` exit 1 with "Quick Look conversion used more than its
100-second CPU budget" after the line "Successfully converted …": this is
B-070 in `main`'s USDZ converter. It failed a run alone, so the slot code was
not its cause. B-070 is fixed on `main` (merge `36651cb41dc1`), and this branch
has that merge; the acceptance runs below start after it. Logs:
`output/accept/alone/`, `output/accept/debug/place-capture.log`.

**Fourth attempt (2026-12-07 and 2026-12-08, after the B-070 merge).**

- Run alone, from 23:34: PASSED in 2161 s (all 13 steps; pipeline 734 s,
  xr-viewer 521 s, solver-regression 342 s). AC power, lid open, load 5 at the
  start. The kernel's last sleep and wake times (`kern.sleeptime`,
  `kern.waketime`) did not change during the run, so the Mac did not sleep.
  The `pmset -g log` of that day holds only power assertions, so the round
  script now also compares the kernel times. The time limit of each paired
  round is 3 x 2161 = 6483 s.
- Paired round 1, from 00:11:40: not a result. The lid closed at 00:13:26
  (`Clamshell Sleep` on AC), then the power source became battery. The
  watcher stopped both runs at 00:14:40, after their first six steps passed.
  The Mac slept until 00:43.
- Logs: `output/accept/fixed/alone2/`, `output/accept/fixed/r1/`.

**Fifth attempt (2026-12-09, round p1).** AC power, lid open, no sleep. Both
runs passed `doctor` and `ci-areas`, then waited for a slot until the time
limit stopped them at 6518 s; no test ran. Run A printed the cause: "slot 2
is free but cannot be used: port 42105 by PID 49721 (node) is in use", and
the same for port 42005. The two processes were the knowledge suite's Vite
servers from round 1, which the watcher had stopped with SIGTERM 26 hours
before. Playwright starts its web server in a process group of its own, so
the SIGTERM that `verify:pr` sends to each step's group did not reach it, and
the guard did not either. This was a defect in the stop of a step (the
section "Steps of a killed run"), not in the slots: with both port blocks
held, the queue waited as designed.

- Fix: the stop and the guard also signal the group of each descendant of a
  step.
- Proof (`output/slots/accept-tree.sh`, a real `verify:pr --full --no-cache`
  stopped while the knowledge suite's web server listens, test lock port
  39850, port base 45000): on the old code, SIGTERM to `verify-pr` left the
  Vite server on 45105; on the new code, 10 s after SIGTERM and 10 s after
  `kill -9`, nothing listened on 45100-45199 and no process of the run was
  left (`tree-old-term.log`, `tree-new-term.log`, `tree-new-kill.log`).
- The round driver now also waits while a process listens on 42000-42199.
- Logs: `output/accept/fixed/p1-stall/`.

## Acceptance criteria

- [x] Two full `verify:pr --no-cache` runs from two worktrees, started
      together, both pass, three times in sequence. The wall time of each is
      in this brief beside the wall time of one run alone. (2026-12-09, at
      eff3eaf259d6, `--full --no-cache`, all 13 steps, AC power, lid open,
      kernel sleep and wake times unchanged in each round. One run alone:
      2161 s. Paired rounds, run A / run B: p1 2512 s / 2509 s (load 9.6 at
      the start), p2 2413 s / 2422 s (load 9.3), p3 2384 s / 2391 s (load
      8.0). Two runs one after the other take about 4320 s, so a pair saves
      about 1900 s. In each round the two runs held different slots;
      `xr-capture` took every slot in one run while the other waited (172 s
      in p3), then the first run waited 173 s for a slot for `xr-viewer`.
      Logs: `output/accept/fixed/p1/` to `p3/`, `output/accept/rounds.log`.)
- [x] A run prints its slot and its ports. A waiting run prints who holds
      each slot. (2026-12-01: a real `verify:pr` in a second worktree, both
      slots held by test holders, printed "waiting for a check slot (2 of 2
      in use by others)" and one line for each holder with its PID, branch
      and worktree; then "holding slot 2 of 2 … after 4s of waiting" and
      "ports 44100-44199: E2E_BASE_URL=… DEV_PORT=…".)
- [x] A run whose holder is killed with `kill -9` gives its slot to the next
      waiter, in arrival order, and its steps stop. (2026-12-01: H1 and H2
      held both slots, C and then D waited; `kill -9` H1 gave its slot to C
      in under 0.1 s while D kept waiting, and `kill -9` H2 gave its slot to
      D. A real `verify:pr` killed with `kill -9` during its `unit` step left
      0 processes in its step groups 5 s later, and its slot went to the next
      holder at once.)
- [x] A step that takes every slot waits only for the steps in progress, and
      a run that came after it does not pass it. (2026-12-01: X held one
      slot; W asked for every slot and took the free one; L came later and
      waited although no step used that slot; W got every slot when X's step
      ended, and L got a slot when W released.)
- [x] `scripts/ci-emulate.sh` takes a slot, and a second emulation waits for
      the first. (2026-12-01: two real emulations from two worktrees. A held
      the emulation lock and slot 2; B printed "waiting for the Docker
      emulation lock" with A's PID, branch and worktree, and took the lock
      and a slot 130 s later, when A ended.)
- [x] `pnpm run doctor` and `pnpm run verify:pr` pass. The lines about the
      lock and the ports in `AGENTS.md` and `AGENT_CONTRACT.md` agree with
      the code. (2026-12-09: `verify:pr` on the branch merged with
      `origin/main` 5dbad7f002e4 passed; the 7 suites that the diff does not
      affect were skipped, and they passed in all six paired runs. Both
      files checked line by line against `verify-lock.ts` and `verify-pr.ts`;
      the arrival-order line in `AGENT_CONTRACT.md` was fixed earlier.)
- [x] A proof video shows two runs in progress at the same time and both
      results. (2026-12-09: round p3 at real time, 2395 s, rendered from the
      two time-stamped logs; both runs' slots and ports, the every-slot wait
      for `xr-capture`, and "PASSED in 2383s" and "PASSED in 2390s". Kept
      outside git, in the main checkout's `apps/capture/output/`.)

## Failure cases considered

| Failure case | Prevention or evidence |
|---|---|
| Two runs bind the same port | Each slot has its own block; only the slot holder uses it |
| A killed run leaves a server on its block | The probe skips that slot and names the process |
| A holder dies with `kill -9` | The kernel closes its listener; the next waiter takes the slot |
| A later waiter passes an earlier one | One ticket queue; only the oldest live ticket takes a slot |
| A worktree on old code | It uses slot 0 and the default ports; new runs use neither, and try slot 0 last |
| Two runs in one worktree overwrite `output/` | `output/verify-pr.pid`; the second run exits with a message |
| `verify:pr` is killed with `kill -9`; its steps stay | The guard process stops each step's group when its pipe closes |
| Playwright's web server is in a group of its own, so a stopped step leaves it on the slot's ports (round p1, 2026-12-09) | The stop and the guard also signal the group of each descendant of the step |
| A dead waiter's PID is in use again | Tickets have a heartbeat; an untouched ticket is removed after 60 s |
| A port in the environment is another run's | The lease always wins; only `VERIFY_PR_NO_LOCK=1` keeps environment values |
| Two runs load the CPU so much that timing checks fail (B-039) | 2 slots; `xr-capture` (real-time checks) takes every slot; the measurement above |
| A step that needs every slot waits for whole runs | A run holds a slot only while a step runs |
| Two runs that need every slot wait for each other | A run holds no slot while it waits for all; only the first ticket binds |
| A live waiter's ticket is removed as stale (the machine slept; all ticket times jump) | The waiter writes its ticket again under the same name, so it keeps its place; a waiter that is not first closes the slots it holds (code review, 2026-11-24: before this fix, two waiters for every slot could each keep one slot; `output/slots/stale-check.ts` showed the deadlock, and 8 of 8 trials pass after it) |
| A waiting reader resets its connection to a slot holder | The holder ignores socket errors; before, the `verify:pr` that held the slot could exit on ECONNRESET (verifier, 2026-11-24) |
| A left-over server holds the ports of the slot an every-slot step keeps | The step uses the ports of another slot whose ports are free; before, it bound and released every slot each second and stopped all runs (verifier, 2026-11-24; `output/slots/keep-check.ts`) |
| A run that had slot 0 asks for it first at its next step | `prefer` never moves slot 0 forward: old-code waiters can use only slot 0 |
| A server left by a killed run listens only on `::1` (Vite on `localhost` on macOS) | The port probe also binds `::1`; a host without IPv6 counts as free |
| Two emulations overcommit Docker's 8 GB VM | A separate one-holder lock for emulations, plus one slot |
| The lease changes the cache key | The variables go to the step only; the cache reads the parent environment |
| Knowledge reuses another worktree's dev server | Each run has its own `KNOWLEDGE_E2E_PORT` |

## Ownership

| Role | Owner | Files or modules |
|---|---|---|
| Lead and implementer | Claude (`infra/port-leases`) | `scripts/verify-lock.ts`, `scripts/verify-pr.ts`, `scripts/ci-emulate.sh`, `AGENTS.md`, `AGENT_CONTRACT.md`, this brief |
| Design reviewer | `design-reviewer` subagent (Opus) | Read-only review of this brief |
| Independent verifier | `verifier` subagent (Opus) and a code review of the diff | Read-only verification |

## Test plan and evidence

| Acceptance criterion | Workflow or command | Inspectable artifact/result |
|---|---|---|
| Two parallel runs pass, three times | `output/accept/rounds.sh 6483 <A> <B>` (each round: `round.sh`, two `verify:pr --full --no-cache` started together) | `output/accept/rounds.log`, `output/accept/fixed/p1/` to `p3/` |
| Slot and ports printed; waiters print holders | `output/slots/accept-kill.sh`: two test holders, then a real `verify:pr` in the second worktree (test lock port 39850, port base 44000) | `output/slots/kill-run.log`, `accept-kill.log` |
| `kill -9` hands the slot on; steps stop | `output/slots/accept-locks.sh` (holder processes started with `node --import tsx`, so the killed PID is the holder) and `accept-kill.sh` | `output/slots/accept-locks.log`, `accept-kill.log` |
| A stopped run leaves no web server on its port block | `output/slots/accept-tree.sh <worktree> TERM\|KILL <label>`, old code and new code | `output/slots/tree-*.log` |
| Every-slot step order | `output/slots/accept-locks.sh`, second part | `output/slots/accept-locks.log` |
| ci-emulate takes a slot; a second one waits | `output/slots/accept-emulate.sh`: `scripts/ci-emulate.sh true` from two worktrees (test lock port 39870) | `output/slots/emulate-a.log`, `emulate-b.log` |

## Independent verification (2026-12-01)

No other vendor had quota, so two Claude lenses ran in fresh contexts.

- Code review of the diff (`/code-review high`): one important finding (the
  last exit file was removed after the fetch, so a watcher could read the
  last run's status) and two nits are fixed in `7f3ae3ce75bc`. Two nits are
  known limits below (the reused PID, the old-code queue).
- `verifier` subagent (Opus), given only this brief and the diff range: it
  passed criteria 2 to 5 with its own probes and found no defect above low.
  Its three low findings: the every-slot waiter binds and frees all slots
  while no block is usable (a known limit below); the emulation lock logged
  "slot 1 of 1" (now "holding the Docker emulation lock"); the arrival-order
  line in `AGENT_CONTRACT.md` did not name the old-code queue (fixed).

## Known limits

- A process that is not a step of a run (a server started by hand, another
  program, or a server that left the step's process tree before the stop,
  so the `ps` walk does not find it) can listen on a slot's ports. The port
  probe then skips that slot for one-slot steps, and an every-slot step uses
  another slot's ports. With 2 slots and both blocks held, runs wait without
  a time limit until the process is stopped by hand; the first waiter prints
  its PID.
  While it waits, a first waiter for every slot binds every slot and frees it
  again about once a second, so readers see it as a holder on and off
  (verifier, 2026-12-01).
- `claimWorktree` has a short window: two runs started in the same
  millisecond in one worktree, with a stale PID file, can both start.
- A PID file left by a run killed with `kill -9` can name a PID that a
  `verify:pr` in another worktree now uses. A new run in the first worktree
  then exits with "another verify:pr run is in progress"; remove
  `output/verify-pr.pid` by hand (code review, 2026-12-01).
- Old-code and new-code waiters use different queue directories, so between
  them the arrival order is not kept: a later new-code run can take slot 0
  before an earlier old-code waiter. This ends when every worktree has the new
  `main` (code review, 2026-12-01).
- While worktrees still run the old code, an old-code `ci-emulate.sh` takes
  only port 39417 and a new-code one takes 39416 and a slot, so one of each
  can run at the same time. This ends when every worktree has the new `main`.
- `release()` waits for open connections to the slot port to end; a reader
  that never closes its connection delays the release.
- `verify:pr` does not see a system sleep. When the Mac sleeps during a step,
  the step's timeouts expire at the wake, and the run fails with test
  timeouts that look like load. Read `pmset -g log` before you blame load.
- The pipeline suite needs the internet (B-117). Without a network it fails
  with `net::ERR_INTERNET_DISCONNECTED`, alone or beside another run.

## Physical-device limits

None. Developer tooling on the local machine.
