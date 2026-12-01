# HoloIM agent guide

## Testing doctrine

- Highly prefer end-to-end tests as the sole behavior-verification mechanism for
  complex features when the real workflow can exercise them. Finish with a
  repeatable, inspectable artifact such as a transcript, screenshot, or
  deterministic output file.
- Never add unit tests after implementation merely to ratify code that already
  exists. If isolated testing is genuinely necessary, first enumerate all
  plausible system failure modes and use that list to drive the test design and
  implementation.
- Do not use hosted CI to debug. Reproduce, fix and verify everything
  locally; never push or dispatch CI to find out whether something works.
  Hosted CI has two uses: the check of each push to `main` before deployment,
  and `pnpm run verify:hosted`, a permitted pre-merge gate for a finished
  change. After a red gate run, reproduce the failure locally (with
  `scripts/ci-emulate.sh` when a direct run does not show it), fix it, then
  run the gate again.
- When running a test directly does not reproduce a problem (for example a
  failure seen only on CI), emulate CI in Docker with `scripts/ci-emulate.sh
  <command>`: a 4-CPU, 16 GB Linux container with Node 24 and Chromium, like a
  hosted runner. See "Emulating CI" in `AGENT_CONTRACT.md`.
- Every feature, project, and bug fix ends with a proof video: a real-time
  recording of the actual workflow showing the change working (for a bug,
  the fixed behavior). Write it, and any script that records it, under the
  ignored `output/` directory or your scratchpad; never commit, merge, or
  link it from docs. Watch it yourself as a verification loop (preview it
  with `preview.mjs`), fix what it shows, then send it to the user before
  handoff. Keep the video until the user approves it: before you remove a
  worktree or clear a scratchpad, copy the video to the main checkout's
  ignored `apps/capture/output/` (or another ignored folder that stays).
  Durable evidence stays in the e2e checks and their reports.

This pnpm monorepo contains `apps/capture` (WebXR recording and GLTF export),
`apps/viewer-api` (upload and storage), `apps/viewer-web` (feed and AR viewer),
and `apps/knowledge` (read-only Markdown atlas).
Shared contracts, configuration, and tooling live in `packages/`.

Use TypeScript and existing shared configuration. Keep app-specific logic local;
share cross-app code through workspace packages. Keep API endpoints backward compatible
unless versioning is explicit. Preserve GLTF export → upload → render compatibility.

Read `AGENT_CONTRACT.md` when selecting commands, validation scope, or XR environment
settings. Use `pnpm run verify:agent` in the edit loop. Before merging, pass
one of the two pre-merge gates: `pnpm run verify:pr` locally, or
`pnpm run verify:hosted`, which runs the fast local checks and then the hosted
test jobs on your branch merged with `origin/main` (run it in the background;
it waits by itself and prints the failed jobs and tests). `verify:pr` skips a
check that already passed with the same inputs, so a rerun after a small
change is short. `--no-cache` runs every selected check (see "Pre-Handoff
Check Policy" in `AGENT_CONTRACT.md`). Hosted CI runs on pushes to `main`
(only the suites relevant to the merged files, minus the suites that a green
gate run passed on the same tree), on `gate/<tree>` refs that
`verify:hosted` pushes, and on manual dispatch. It never runs on other
branches.
Documentation-only edits need documentation checks, not every application test.
Complete relevant checks and fixes before handoff.
A pre-push git hook (`scripts/hooks/pre-push-checks.mjs`, installed by `pnpm install`
or `pnpm run hooks:install`, verified by `pnpm run doctor`) lints and typechecks only
the packages a push changes, and skips docs-only pushes. Bypass: `git push --no-verify`.

For feature requests or substantial behavior changes, follow the canonical
process in `docs/FEATURE_WORKFLOW.md` (via the `feature-delivery` skill in
`.agents/skills/feature-delivery/SKILL.md`); do not wait for the user to name it.
Judge product behavior against `docs/product/concepts/what-a-hologram-is.md`:
a hologram is a recorded event, viewed through a portal on flat screens.
Before any public launch, announcement, or share link, run the `launch-qa`
skill (`.agents/skills/launch-qa/SKILL.md`). Whenever the user mentions
launching, going live, going public, or posting the app, remind them to run it
(and offer to) unless it already passed on the current `main`.
Judge any UI or visual change against `docs/product/design/styleguide.md`
and take its values from `docs/product/design/tokens.json`.

For ongoing work, each phase has one authority — queue in `TODOS.md`, in-flight
feature in its brief under `docs/features/`, open defects in `BUGS.md`, and
`HANDOFF.md` as a pointer only — as defined in `docs/FEATURE_WORKFLOW.md`.
Read and update only the owning file. `apps/capture/progress.md` is historical context.

For XR automation, use the repository's IWSDK/IWER harness and its HTTPS setup.
Read `docs/IWSDK_AI_WORKFLOW.md` for the managed capture workflow. Treat emulation
results separately from physical-headset validation. Shared Three.js values may
cross module boundaries; use structural flags where constructor identity is unreliable.

For other browser QA, use the browser tool suited to the task and available session.
Project-local gstack skills live in `.agents/skills/gstack`; load the requested workflow
when using gstack. Its setup command is `cd .agents/skills/gstack && PATH="$HOME/.bun/bin:$PATH" ./setup`.

## Working efficiently

Every turn re-reads the whole conversation, so context size is the main cost
and session length multiplies it.

- One task per session. When a question turns into implementation, or a
  shipped change into the next feature, record state in the owning file
  (brief, `TODOS.md`, `BUGS.md`) and tell the user to continue in a fresh session.
- Never read a full-size image. Preview it first with
  `node packages/tooling-testing/src/preview.mjs <image-or-frame-dir>` (an
  800px JPEG, or a 12-frame contact sheet for a frame directory); the hand
  and body replays already write `<label>-sheet.jpg`. Prefer numeric reports
  (`*-report.json`) over looking at frames.
- Run commands that may take over two minutes in the background and wait for
  the completion notice; do not poll in a loop or let a foreground command
  reach its timeout.
- Do small lookups yourself: a known file, a handful of greps, one check.
  Print excerpts (`sed -n`, `grep`, `head`) instead of whole large files or
  logs. Send a sweep to a subagent only when it would read many files and you
  need just the conclusion (see "Subagents: fold in by default").
- Iterate on the narrowest check, then widen once: one capture XR check
  (`pnpm --filter @holoim/capture run test:xr:body`), one replay fixture
  (`XR_REPLAY_ONLY=<name>`), and the full tier only before pushing. See
  "Fast Agent Loop" in `AGENT_CONTRACT.md`.

## Model routing

Pick the tier when starting a session; an agent cannot change its own model
mid-session, so a lead delegates lighter work to a pinned subagent only when
the criteria below say a subagent earns its cost.

### Subagents: fold in by default

One agent in one context sees how results connect; every subagent adds a
nested model loop (latency) and a lossy summary handoff, and the lead cannot
check what it missed. So keep work in the main loop and split by context
isolation, never by problem type or role. Use a subagent only when:

1. the job reads or produces a lot of output the lead does not need (a wide
   search sweep, a long check log, a big diff review) and returns a compact
   result;
2. several independent jobs run in parallel and each can discard its context
   afterward; or
3. the lead's context is already bloated enough to hurt quality (then prefer a
   fresh session over more delegation, per "One task per session").

Not subagent work: one module edit, one grep, a single short command, anything
whose output the lead must reason over in detail, or steps that chain on each
other's results (do those in one loop). When a subagent is warranted, pass the
goal, files and done criteria, and ask for a compact result with paths and
line numbers. Check that result before relying on it; a handoff can drop the
detail that matters. If a delegated step keeps coming back incomplete, pull it
back into the lead.

| Tier | Work | Claude Code | Codex | Muse |
|---|---|---|---|---|
| Deep | Lead on recording, retargeting, contracts or the export → upload → render pipeline; design review; hard debugging | `--model opus` | `-p deep` (gpt-6-astra, xhigh) | `--effort high` |
| Standard | Implementing a settled brief; routine bugs | default (Sonnet) | `-p standard` (gpt-6.1-sol, medium) | default |
| Light | Searches, running checks or CI and summarizing, doc and queue bookkeeping | `searcher` / `check-runner` subagents | `-p light` (gpt-6-luna, low) | `--effort low` |

Routing is the agent's job, not the user's. Do it automatically:

- Before the first action of a task, and again when the kind of work changes,
  classify it against the table. If the current model is not the matching
  tier, say so in one line and keep going: `Model check: <task> is <tier>;
  I'm on <model>. <Cheaper|Stronger> option: <model or subagent> (<why>).`
  Say nothing when the model already fits.
- Warn in both directions. Opus on Standard or Light work wastes budget:
  delegate it to a pinned subagent when the criteria above hold, otherwise
  just recommend a cheaper session. Sonnet on Deep work risks a wrong
  design: tell the user and recommend a fresh Opus session before starting.
- Escalate instead of looping: when a Standard model fails the same check
  twice, stop, report the failure, and recommend Opus (as a subagent for
  one hard step, or a fresh session for the whole task).
- Never inherit a model by default. Every `Agent` and `start_session` call
  sets `model` explicitly from the table; the app's model picker or
  `set_session_model` changes a running session only at a task boundary,
  because a model change discards the prompt cache of the whole context.
- Parallel sessions are fine, and the owner wants the usage window used.
  Going past the limit is not fine. Before starting another lead session,
  read the 5-hour percentage with `get_usage` and hold off above about 90%.
  The last 10% stays for the owner's own sessions.

- Codex usage is scarce: the user runs out of it fast. Spend it only on the
  independent verifier (when it has quota) and design-screenshot
  validation, never on routine implementation or searches (Claude
  subagents do those). Apply the same
  tier check: `-p light` for a bounded diff or log read, `-p standard` for
  verifier and design reviews, `-p deep` only when the user approves it in
  that task. Prefer a Claude subagent when one fits.
- Do not start Gemini (`agy -p` or `agy acp`) from an agent or a script on
  the owner's Google login: Google's consumer terms do not allow it, and it
  can suspend the account. `scripts/gemini-review.sh` is disabled and always
  exits 75. Design reviews use the `design-reviewer` subagent.
- The independent verifier in `docs/FEATURE_WORKFLOW.md` uses a different
  vendor from the implementer when one has quota (for example Codex
  implements, Claude verifies); same-model review shares the implementer's
  blind spots. When none has quota, do not wait: run the `verifier` subagent
  and a code review of the diff in fresh contexts, give them only the brief
  and the diff, and confirm each finding yourself (step 4 there).
- Claude Code subagents live in `.claude/agents/` with pinned models:
  `searcher` (Haiku), `check-runner` (Sonnet), `design-reviewer` and
  `verifier` (Opus).
- A cheaper model does not offset a long session; context size still dominates.
- Node must be 24 (`.nvmrc`). Claude Code sessions get it from a SessionStart
  hook; in other shells run `eval "$(scripts/agent-node-env.sh)"`. Never switch
  the machine-wide Node (`fnm default <version>`): other sessions share it.

## Sharing work between agents

Multiple agents share this repo, so uncommitted work is invisible to the others.
Always work in your own worktree under `.worktrees/` (a Claude Code session
worktree under `.claude/worktrees/` is also fine); the main checkout is the
integration point only and never takes edits. A Claude Code hook
(`scripts/hooks/guard-main-checkout.mjs`) blocks Edit and Write there, except
for git-ignored files and while resolving a merge, cherry-pick or rebase.

- Before starting, run `git fetch` and check `git status`; read any in-flight
  brief in `docs/features/README.md` before touching overlapping files.
- For implementation work, create a worktree on your own branch and install
  there (pnpm's shared store makes this cheap):
  `git worktree add .worktrees/<task> -b <type>/<task> origin/main`, then
  `pnpm install` in that directory. If typecheck reports clashing
  `@types/three` copies in a reused worktree, its `node_modules` is stale:
  `rm -rf node_modules apps/*/node_modules packages/*/node_modules && pnpm install`
  (seconds, from the shared store). `pnpm install` (`prepare`), `pnpm run hooks:install` and the
  Claude Code SessionStart hook also create the git-ignored `apps/viewer-api/.env` from its
  `.env.example`, so a fresh worktree passes `doctor`. One feature or agent per worktree. Branch
  by change type, never by agent: `feature/`, `bug/`, `docs/`, `infra/`
  (e.g. `feature/ar-recenter`, `infra/metavr-setup`). Never edit files another
  agent has modified in a shared tree.
- Worktrees isolate files, not runtime. Ports (`3001`, `3174`, `5173`, `5174`,
  `5175`, `4176`), dev servers, and local databases are still shared, so only one agent runs
  the XR harness or a dev server on the default ports at a time unless ports are reassigned via
  `CAPTURE_RUNTIME_PORT` (the managed runtime), `DEV_PORT` (`run-xr-checks.ts`
  and the capture XR checks) / `E2E_API_PORT`. `verify:pr` runs do not use
  those ports: the machine has check slots (2 by default, `VERIFY_PR_SLOTS`
  sets the count), and each slot comes with its own block of ports, which the
  run gives to its suites. So runs from two worktrees check at the same time.
  A run waits only when every slot is in use, and prints who holds them; start
  yours and let it queue. A run holds a slot only while one of its checks
  runs, so a run whose checks all passed before with the same inputs does not
  wait. Capture XR has real-time checks and takes every slot while it runs.
  `scripts/ci-emulate.sh` takes a slot too, and only one emulation runs at a
  time. One run at a time in each worktree.
  `VERIFY_PR_NO_LOCK=1` takes no slot and no ports (the suites then use the
  port variables of the environment, or their defaults).
- Test code waits on conditions or the page's own clock, never a fixed
  wall-clock sleep: `pnpm run doctor` fails a file that gains a
  `waitForTimeout` or sleep promise beyond `scripts/wall-clock-waits.json`
  (a sleep that must be real time carries a `wall-clock: <why>` comment). A
  flake fix is verified under `CI_EMULATE_LOAD=2 scripts/ci-emulate.sh …
  --repeat-each=5` (see "Emulating CI" in `AGENT_CONTRACT.md`).
- As soon as your change is working and verified, commit and push your branch.
  You are pre-authorized to commit, push your branch, and merge it into
  `main` locally once `pnpm run verify:pr` or `pnpm run verify:hosted` passes, without asking; do not stop
  for approval on those steps. Never open pull requests: verified work lands
  by merging the branch into `main` locally. After the push to `main`, confirm
  the automated deploy health checks passed and report the live URLs. Still ask
  before product or scope decisions, secret or billing changes, and destructive
  operations (force-push, volume or snapshot actions). Stage only the files you
  changed by name — never commit another agent's in-progress work, and never
  use a broad `git add`.
- Git transport is HTTPS with the `gh` credential helper (repo-local config:
  `credential.https://github.com.helper` → `gh auth git-credential`). SSH
  fails inside sandboxed agent sessions (`No user exists for uid 501` — the
  sandbox blocks the user-database lookup SSH requires); HTTPS through `gh`
  works with no approval. Do not switch the remote back to SSH.
- The lead merges the verified branch into `main`, pushes, then removes the
  worktree (`git worktree remove`; first copy out a proof video the user has
  not approved) and deletes the merged branch (check
  `git branch --merged main` afterwards). If a push is
  rejected because another agent landed first, pull with rebase, re-run the
  affected check, and push again. Do not force-push.
- A red hosted run on `main` has one owner. Before fixing one, read
  `$(git rev-parse --git-common-dir)/holoim-ci-owner.json` (shared by every
  worktree): if a session has claimed that run, message it (`SendMessage` to
  its `owner` id) with what you found instead of starting a fix or a session.
  Only an unclaimed red run is yours to claim: write the file first, with your
  app session id (`local_…`, from `get_session` with `self`; not the CLI
  transcript id), the run id and a status. Hand the claim to the session that
  wrote the failing change when it is still active, and clear it once the run
  after the fix is green.
- Every push to `main` runs CI and a deploy, so batch within a task: commit
  each step and its follow-up fixes locally, and merge to `main` once, when
  the whole task is finished and verified. That merge happens in the same
  session, documentation-only changes included, so the session can be
  archived; never park finished work as "ready" for a later merge. A newer
  push also cancels in-flight CI test jobs (never deploys), and the cancelled
  run's minutes are lost.

## Agent configuration (Codex and Claude Code)

Keep one source of truth for both agents; `pnpm run doctor` checks the
`CLAUDE.md` and `.claude/skills` symlinks and that `.mcp.json` and
`.codex/config.toml` register the same MCP server names. Everything else here
is convention.

- Instructions: edit `AGENTS.md` files only. Each `CLAUDE.md` is a symlink to the
  `AGENTS.md` beside it; add the same symlink when creating a new nested guide.
  The exception is `.agents/skills/gstack/CLAUDE.md`, which is upstream-owned
  and exempt from the symlink rule (its browser rules apply under that directory).
- When an instruction file and the code disagree, follow the code and fix the
  stale line in the owning file yourself, in the same change, without asking;
  then name each fix in your final reply. Only a mismatch you cannot settle from
  the code (which side is intended) waits for the user. A mismatch in a task
  handed to you (a brief from another session) has no repo line to fix: tell
  that session which part was wrong. `pnpm run doctor` (in `verify:pr`) fails
  on any `--filter` naming a package that does not exist.
- Lint and typecheck with each package's own `lint` and `typecheck` scripts.
  Lint is Oxlint (rules in `packages/config-eslint/oxlint/`, one
  `.oxlintrc.json` per linted package, checked by `pnpm run doctor`);
  typecheck is `tsc` from TypeScript 7, the native compiler, in every
  package and at the root.
- Skills: add skill directories under `.agents/skills/`. `.claude/skills` is a
  symlink to that directory, so never create files inside `.claude/skills` directly.
- MCP servers: put launch logic in an executable `scripts/mcp/<name>.sh`, then
  register the same `<name>` in both `.codex/config.toml` and `.mcp.json`. Those
  config formats differ and cannot be symlinked.
- Claude Code permission defaults live in `.claude/settings.json`; personal
  overrides belong in the ignored `.claude/settings.local.json`.
