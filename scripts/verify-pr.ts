// Local pre-merge gate: run only the suites the change can affect.
//
// The areas come from scripts/ci-changed-areas.sh, the same mapping hosted CI
// uses, applied to everything that differs from the merge-base with the latest
// origin/main (commits, uncommitted edits and untracked files). The mapping
// fails closed: an unusable base, a lockfile change or an unclassified file
// selects every suite.
//
// A selected step does not run again when the same inputs already passed it,
// in this worktree or another one (scripts/verify-cache.ts,
// docs/features/archive/verify-result-cache.md). A viewer Playwright step runs only
// the spec files that have no pass with the current inputs.
//
// Usage: pnpm run verify:pr [-- --full | --dry-run | --no-fetch | --no-cache]
//   --full      run every suite regardless of the diff or of stored passes (verify:full)
//   --dry-run   print the plan, with what the stored passes would skip, and exit
//   --no-fetch  skip `git fetch origin main` (offline)
//   --no-cache  run every selected step (also VERIFY_PR_NO_CACHE=1); passes are still stored
//
// A few verify:pr runs check at the same time on the machine, one step in each
// check slot (scripts/verify-lock.ts, docs/features/archive/verify-slots.md). A run
// takes a slot for each step that runs and is not `free` (doctor and
// ci-areas: seconds, no server), and releases it after the step. It waits
// only when every slot is in use, and prints who holds them. A step marked
// `alone` takes every slot. A slot comes with a block of ports: the run gives
// the step the port variables of its block, so two runs never bind the same
// port, and it asks for the same slot again for its next step. A run whose
// steps all passed before with the same inputs does not wait. Only one run at
// a time in a worktree (output/verify-pr.pid). VERIFY_PR_NO_LOCK=1 takes no
// slot and no ports.
//
// Progress goes to stdout with NUL bytes made visible (Vite prints module ids
// prefixed with \0, which makes grep treat a log as binary). The final status
// is written to output/verify-pr.exit, so a watcher can wait for that file
// instead of grepping a log: `until [ -s output/verify-pr.exit ]; do sleep 20; done`.
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";

import { openCache, type Decision, type ResultCache, type StepCache } from "./verify-cache.ts";
import { acquireLock, busyPorts, portLease, slotCount, type HeldLock, type PortLease } from "./verify-lock.ts";

type Area =
  | "quality"
  | "capture_xr"
  | "e2e"
  | "pipeline"
  | "portal"
  | "usdz_tools"
  | "web"
  | "authoring_solver";

interface Step {
  area: Area | "always";
  /** How a stored pass is keyed. Without it the step always runs. */
  cache?: StepCache;
  command: string;
  /** Runs for seconds and starts no server, so it does not need a check slot. */
  free?: boolean;
  /** Cannot share the machine, and why: the step takes every check slot while it runs. */
  alone?: string;
  label: string;
  /** The port of a server that the suite uses when one is already there (Playwright `reuseExistingServer`), from the step's environment. */
  reusesPort?: (env: NodeJS.ProcessEnv) => number;
}

// The viewer's Playwright suites: one stored pass per spec file. The report
// name comes from the pnpm script that runs the suite (playwright.config.ts).
const viewerSpecs = (script: string): StepCache => ({
  inputs: "code",
  specs: { dir: "apps/viewer-web/e2e", report: `output/test-results/playwright-web-${script}.json` }
});

// Mirrors the old verify:pr order. `e2e` is the knowledge app; the viewer's
// mocked XR checks follow `web` because knowledge-only changes cannot affect
// them.
export const STEPS: Step[] = [
  { area: "always", label: "doctor", command: "pnpm run doctor", free: true },
  { area: "always", label: "ci-areas", command: "pnpm run check:ci-areas", free: true },
  { area: "quality", label: "lint+typecheck", command: "pnpm run check:all", cache: { inputs: "tree" } },
  { area: "quality", label: "unit", command: "pnpm run test:unit:all", cache: { inputs: "tree" } },
  // Later steps load the dist folders this makes, so a skipped build still runs before the first later step that runs.
  { area: "quality", label: "build", command: "pnpm run build:all", cache: { inputs: "tree", artifact: true } },
  { area: "quality", label: "e2e-shards", command: "pnpm run check:e2e-shards", cache: { inputs: "tree" } },
  {
    area: "e2e",
    label: "knowledge",
    command: "pnpm run test:knowledge",
    cache: { inputs: "tree" },
    reusesPort: (env) => Number(env.KNOWLEDGE_E2E_PORT ?? 4176)
  },
  { area: "pipeline", label: "pipeline", command: "pnpm run test:smoke:pipeline", cache: viewerSpecs("test-e2e-pipeline") },
  { area: "portal", label: "portal", command: "pnpm run test:portal", cache: viewerSpecs("test-e2e-portal") },
  // Not cached: it passes with SKIPPED when Python packages are missing, and it reads tools outside the repo.
  { area: "usdz_tools", label: "usdz-tools", command: "pnpm run test:usdz-tools" },
  // Not cached: it builds pieces with the authoring tools, which the suites' keys leave out, and its own inputs are not listed yet.
  { area: "authoring_solver", label: "solver-regression", command: "pnpm --filter @holoim/capture run test:authoring:solver" },
  // Capture XR runs real-time checks (mic-mouth plays sound, ar-record and
  // height count frames per second): beside another heavy step they fail as
  // too slow (docs/features/archive/verify-slots.md, measurement).
  { area: "capture_xr", label: "xr-capture", command: "pnpm run test:xr:capture", cache: { inputs: "code" }, alone: "runs real-time checks" },
  { area: "web", label: "xr-viewer", command: "pnpm run test:xr:viewer", cache: viewerSpecs("test-e2e-mocked") }
];

export function parseAreas(output: string): Record<string, boolean> {
  const areas: Record<string, boolean> = {};
  for (const line of output.split("\n")) {
    const match = /^([a-z0-9_]+)=(true|false)$/.exec(line.trim());
    if (match) areas[match[1]!] = match[2] === "true";
  }
  return areas;
}

export function selectSteps(areas: Record<string, boolean>, full: boolean): Step[] {
  return STEPS.filter((step) => full || step.area === "always" || areas[step.area] === true);
}

function git(args: string[]): string {
  const result = spawnSync("git", args, { encoding: "utf8" });
  if (result.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${result.stderr}`);
  return result.stdout;
}

/**
 * The arm solve and the pieces that pin it (scripts/authoring/solver-regression.ts): the solver, its sheets, and the
 * avatars it solves on (the shown and collision wardrobes, the public base, their build scripts and the look package).
 */
export function touchesSolver(file: string): boolean {
  return /^apps\/capture\/scripts\/authoring\/(lib\/|make\.ts$|solver-regression\.ts$|sheets\/regression\/|house-base\.ts$|house-base\/)/.test(file)
    || /^apps\/capture\/assets\/house-base\//.test(file)
    || file === "apps/capture/public/gltf/models/house-base.glb"
    || /^packages\/avatar-look\//.test(file);
}

function changedFiles(base: string): string[] {
  const committed = git(["diff", "--name-only", `${base}...HEAD`]);
  const working = git(["diff", "--name-only", "HEAD"]);
  const untracked = git(["ls-files", "--others", "--exclude-standard"]);
  return [...new Set(`${committed}${working}${untracked}`.split("\n").filter(Boolean))];
}

function resolveAreas(full: boolean, fetch: boolean): { areas: Record<string, boolean>; note: string } {
  if (full) return { areas: {}, note: "full run requested" };
  if (fetch) spawnSync("git", ["fetch", "--quiet", "origin", "main"], { stdio: "inherit" });
  const base = spawnSync("git", ["merge-base", "origin/main", "HEAD"], { encoding: "utf8" });
  if (base.status !== 0) return { areas: {}, note: "no merge-base with origin/main; running everything" };
  const files = changedFiles(base.stdout.trim());
  const dir = mkdtempSync(path.join(tmpdir(), "verify-pr-"));
  const list = path.join(dir, "files.txt");
  try {
    writeFileSync(list, `${files.join("\n")}\n`, "utf8");
    const result = spawnSync("bash", ["scripts/ci-changed-areas.sh"], {
      encoding: "utf8",
      env: { ...process.env, CI_AREAS_FILES_FROM: list }
    });
    if (result.status !== 0) return { areas: {}, note: "area script failed; running everything" };
    // Local only (hosted CI has no such job): the arm solve's pieces quick-build before a solver merge.
    const areas = { ...parseAreas(result.stdout), authoring_solver: files.some(touchesSolver) };
    return { areas, note: `${files.length} changed file(s) vs origin/main` };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// Each step runs in its own process group, so a stopped verify:pr takes its dev
// servers and browsers down with it instead of leaving them on the ports the
// next slot holder needs.
const running = new Set<number>();

// Playwright starts each web server in a process group of its own, so a signal
// to the step's group does not reach it, and the server stays on the slot's
// ports. So the stop also signals the group of each descendant of the step.
// GUARD below has the same walk in plain JavaScript.
function stepGroups(roots: Iterable<number>): Set<number> {
  const groups = new Set(roots);
  const listing = spawnSync("ps", ["-A", "-o", "pid=,ppid=,pgid="], { encoding: "utf8" }).stdout ?? "";
  const rows = listing
    .trim()
    .split("\n")
    .map((line) => line.trim().split(/\s+/).map(Number));
  const pids = new Set(rows.filter(([, , pgid]) => groups.has(pgid!)).map(([pid]) => pid!));
  for (let grew = true; grew; ) {
    grew = false;
    for (const [pid, ppid, pgid] of rows) {
      if (pids.has(pid!) || !pids.has(ppid!)) continue;
      pids.add(pid!);
      if (pgid! > 1) groups.add(pgid!);
      grew = true;
    }
  }
  return groups;
}

function stopChildren(signal: NodeJS.Signals): void {
  for (const group of stepGroups(running)) {
    // The guard also gets each found group: it sends SIGKILL after 5 s.
    if (!running.has(group)) guardStep(group, true);
    try {
      process.kill(-group, signal);
    } catch {
      // already gone
    }
  }
}

// A verify:pr killed with SIGKILL runs no handler, so a guard process stops
// the steps' groups: it reads "+<pgid>" and "-<pgid>" lines on a pipe from
// this process, and when the pipe closes (this process exited, however it
// died) it sends SIGTERM to each group still listed and to the group of each
// descendant of those groups (stepGroups), then SIGKILL after 5 s.
const GUARD = `
const { spawnSync } = require("node:child_process");
const groups = new Set();
let buffer = "";
const walk = () => {
  const rows = (spawnSync("ps", ["-A", "-o", "pid=,ppid=,pgid="], { encoding: "utf8" }).stdout || "").trim().split("\\n").map((line) => line.trim().split(/\\s+/).map(Number));
  const pids = new Set(rows.filter((row) => groups.has(row[2])).map((row) => row[0]));
  for (let grew = true; grew; ) {
    grew = false;
    for (const [pid, ppid, pgid] of rows) {
      if (pids.has(pid) || !pids.has(ppid)) continue;
      pids.add(pid);
      if (pgid > 1) groups.add(pgid);
      grew = true;
    }
  }
};
const signal = (name) => { walk(); for (const group of groups) { try { process.kill(-group, name); } catch {} } };
process.stdin.on("data", (chunk) => {
  buffer += chunk;
  for (let end = buffer.indexOf("\\n"); end >= 0; end = buffer.indexOf("\\n")) {
    const line = buffer.slice(0, end);
    buffer = buffer.slice(end + 1);
    if (line[0] === "+") groups.add(Number(line.slice(1))); else groups.delete(Number(line.slice(1)));
  }
});
process.stdin.on("close", () => {
  if (groups.size === 0) process.exit(0);
  signal("SIGTERM");
  setTimeout(() => { signal("SIGKILL"); process.exit(0); }, 5000);
});
`;
let guard: ReturnType<typeof spawn> | null = null;

function guardStep(pid: number, add: boolean): void {
  if (!guard) {
    guard = spawn(process.execPath, ["-e", GUARD], { detached: true, stdio: ["pipe", "ignore", "ignore"] });
    guard.unref();
    (guard.stdin as unknown as { unref(): void }).unref();
    guard.stdin!.on("error", () => {});
  }
  guard.stdin!.write(`${add ? "+" : "-"}${pid}\n`);
}

// One run in each worktree: two runs in one tree share output/ (the exit
// file, the reports, the test builds) and would overwrite each other.
function claimWorktree(): void {
  const file = path.resolve("output", "verify-pr.pid");
  mkdirSync(path.dirname(file), { recursive: true });
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      writeFileSync(file, `${process.pid}\n`, { flag: "wx" });
      process.once("exit", () => {
        try {
          if (readFileSync(file, "utf8").trim() === String(process.pid)) rmSync(file, { force: true });
        } catch {
          // Removed with output/ during the run: nothing to release.
        }
      });
      return;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
    const pid = Number(readFileSync(file, "utf8").trim());
    // A live PID that is not verify:pr is a reused PID of a dead run.
    const command = Number.isInteger(pid) && pid > 0 ? spawnSync("ps", ["-p", String(pid), "-o", "command="], { encoding: "utf8" }).stdout.trim() : "";
    if (command.includes("verify-pr")) {
      console.error(`[verify-pr] another verify:pr run is in progress in this worktree (PID ${pid}). Wait for it to write output/verify-pr.exit, or stop it.`);
      process.exit(2);
    }
    rmSync(file, { force: true });
  }
  throw new Error("cannot claim output/verify-pr.pid");
}

const SIGNAL_EXIT: Record<string, number> = { SIGHUP: 129, SIGINT: 130, SIGTERM: 143 };
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
  process.on(signal, () => {
    stopChildren("SIGTERM");
    process.exit(SIGNAL_EXIT[signal]);
  });
}

function runStep(step: Step, env: Record<string, string> = {}): Promise<number> {
  return new Promise((resolve) => {
    const child = spawn(step.command, { shell: true, detached: true, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
    if (child.pid) {
      running.add(child.pid);
      guardStep(child.pid, true);
    }
    const forward = (stream: NodeJS.WriteStream) => (chunk: Buffer) =>
      stream.write(chunk.toString("utf8").replaceAll("\0", "\\0"));
    child.stdout.on("data", forward(process.stdout));
    child.stderr.on("data", forward(process.stderr));
    const finish = (code: number) => {
      if (child.pid) {
        running.delete(child.pid);
        guardStep(child.pid, false);
      }
      resolve(code);
    };
    child.once("error", () => finish(1));
    child.once("exit", (code) => finish(code ?? 1));
  });
}

/** True when a server answers on the port. */
function listening(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ host: "127.0.0.1", port });
    const answer = (open: boolean) => {
      socket.destroy();
      resolve(open);
    };
    socket.setTimeout(1000, () => answer(false));
    socket.once("connect", () => answer(true));
    socket.once("error", () => answer(false));
  });
}

const NO_DECISION: Decision = { action: "run", env: {}, keys: null, note: "", passedSpecs: [] };

/** Run or skip, from the stored passes. A cache that cannot decide turns itself off for the rest of the run. */
function decide(state: { cache: ResultCache | null }, step: Step): Decision {
  if (!state.cache || !step.cache) return NO_DECISION;
  try {
    return state.cache.decide(step);
  } catch (error) {
    // CacheOff is a decision. Any other error (a file that went away during the read) also means: run.
    console.log(`[verify-pr] result cache off: ${error instanceof Error ? error.message : String(error)}`);
    state.cache = null;
    return NO_DECISION;
  }
}

async function main(): Promise<void> {
  const args = new Set(process.argv.slice(2).filter((arg) => arg !== "--"));
  const full = args.has("--full");
  const exitFile = path.resolve("output", "verify-pr.exit");
  const dryRun = args.has("--dry-run");
  // Before the fetch: a watcher of the exit file must not read the last run's status as this run's.
  if (!dryRun) {
    claimWorktree();
    rmSync(exitFile, { force: true });
  }

  const { areas, note } = resolveAreas(full, !args.has("--no-fetch"));
  const noAreaInfo = Object.keys(areas).length === 0;
  const steps = selectSteps(noAreaInfo ? { quality: true, capture_xr: true, e2e: true, pipeline: true, portal: true, usdz_tools: true, web: true, authoring_solver: true } : areas, full || noAreaInfo);
  const skipped = STEPS.filter((step) => !steps.includes(step)).map((step) => step.label);
  console.log(`[verify-pr] ${note}`);
  console.log(`[verify-pr] running: ${steps.map((step) => step.label).join(", ")}`);
  if (skipped.length > 0) console.log(`[verify-pr] skipped (unaffected): ${skipped.join(", ")}`);

  const readCache = !full && !args.has("--no-cache") && process.env.VERIFY_PR_NO_CACHE !== "1";
  const opened = openCache({ read: readCache });
  const state = { cache: "off" in opened ? null : opened };
  if ("off" in opened) console.log(`[verify-pr] result cache off: ${opened.off}`);
  else if (!readCache) console.log("[verify-pr] result cache: not read in this run; passes are stored");

  if (dryRun) {
    for (const step of steps) {
      const decision = decide(state, step);
      if (decision.action === "skip") console.log(`[verify-pr] = ${step.label}: ${decision.note}; would skip`);
      else console.log(`[verify-pr] ~ ${step.label}: would run${decision.note ? ` ${decision.note}` : ""}`);
    }
    return;
  }

  // The slot is taken before the first step that needs it, not at the start.
  const noLock = process.env.VERIFY_PR_NO_LOCK === "1";
  if (noLock) console.log("[verify-pr] VERIFY_PR_NO_LOCK=1: running without a check slot and without a port lease");
  let lock: HeldLock | null = null;
  /** The port variables of the slot's block, for the steps. They replace values set in the environment. */
  let leaseEnv: Record<string, string> = {};
  /** True when this call waited for a slot: the stored passes can be different after the wait. */
  const leases = new Map<number, PortLease>();
  const lease = (slot: number) => leases.get(slot) ?? leases.set(slot, portLease(slot)).get(slot)!;
  const slots = noLock ? 1 : slotCount();
  const slotOptions = {
    slots,
    usable: async (slot: number) => {
      const busy = await busyPorts(lease(slot));
      return busy.length > 0 ? `port ${busy.join(", port ")} is in use` : null;
    },
    describeSlot: (slot: number) => ({ ports: `${lease(slot).first}-${lease(slot).last}` })
  };
  const useLease = (slot: number) => {
    const held = lease(slot);
    leaseEnv = held.env;
    console.log(`[verify-pr] ports ${held.first}-${held.last}: ${Object.entries(leaseEnv).map(([name, value]) => `${name}=${value}`).join(" ")}`);
    // A port set in the environment could be another run's: only VERIFY_PR_NO_LOCK=1 keeps it.
    const replaced = Object.keys(held.env).filter((name) => process.env[name] && process.env[name] !== held.env[name]);
    if (replaced.length > 0) console.log(`[verify-pr]   replaced from the environment: ${replaced.map((name) => `${name}=${process.env[name]}`).join(" ")}`);
  };
  /** The slot of the last step, so the next step gets the same ports when it is free. */
  let lastSlot: number | null = null;
  let tookSlot = false;
  /**
   * Take a slot for one step, or every slot for a step that cannot share the
   * machine (`alone`). The run holds no slot between steps: a step that needs
   * every slot then waits only for the steps in progress, not for whole runs,
   * and a waiting run gets in at the next step boundary. Returns true when it
   * waited: the stored passes can be different after the wait.
   */
  const takeSlot = async (step: Step): Promise<boolean> => {
    if (noLock || lock) return false;
    const all = step.alone && slots > 1 ? { keep: lastSlot ?? 1, why: `${step.label} ${step.alone}` } : undefined;
    lock = await acquireLock({ ...slotOptions, prefer: lastSlot, ...(all ? { all } : {}) });
    tookSlot = true;
    if (lock.slot !== lastSlot) useLease(lock.slot);
    lastSlot = lock.slot;
    return lock.waited;
  };
  const releaseSlot = async () => {
    const held = lock as HeldLock | null;
    lock = null;
    await held?.release();
  };

  let status = 0;
  const started = Date.now();
  const execute = async (step: Step, decision: Decision): Promise<number> => {
    const stepStarted = Date.now();
    console.log(`[verify-pr] > ${step.label}: ${step.command}${decision.note ? ` (${decision.note})` : ""}`);
    // A report left by an earlier run must not be read as this run's.
    if (step.cache?.specs) rmSync(step.cache.specs.report, { force: true });
    const code = await runStep(step, { ...leaseEnv, ...decision.env });
    const seconds = (Date.now() - stepStarted) / 1000;
    console.log(`[verify-pr] < ${step.label}: ${code === 0 ? "passed" : `FAILED (exit ${code})`} in ${seconds.toFixed(0)}s`);
    try {
      for (const line of state.cache?.record(step, decision, { code, seconds: Math.round(seconds), startedAt: stepStarted }) ?? []) {
        console.log(`[verify-pr]   ${line}`);
      }
    } catch (error) {
      // The step's own result stands when its pass cannot be stored.
      console.log(`[verify-pr]   no pass stored: ${error instanceof Error ? error.message : String(error)}`);
    }
    return code;
  };
  // Skipped steps whose output a later step loads (build). They run when a later step runs.
  let deferred: Step[] = [];
  steps: for (const step of steps) {
    let decision = decide(state, step);
    if (decision.action === "run" && !step.free && (await takeSlot(step))) decision = decide(state, step);
    // A pass against a server from an unknown tree says nothing about this tree: it is not stored.
    const reused = step.reusesPort?.({ ...process.env, ...leaseEnv });
    if (decision.action === "run" && reused !== undefined && (await listening(reused))) {
      console.log(`[verify-pr] ! ${step.label}: a server that this run did not start is on port ${reused}; the suite uses it, so no pass is stored`);
      decision = NO_DECISION;
    }
    if (decision.action === "skip") {
      await releaseSlot();
      console.log(`[verify-pr] = ${step.label}: ${decision.note}; skipped`);
      if (step.cache?.artifact) deferred.push(step);
      continue;
    }
    for (const earlier of deferred) {
      console.log(`[verify-pr]   ${step.label} runs, so ${earlier.label} runs first (its output is needed)`);
      status = await execute(earlier, NO_DECISION);
      if (status !== 0) {
        await releaseSlot();
        break steps;
      }
    }
    deferred = [];
    status = await execute(step, decision);
    await releaseSlot();
    if (status !== 0) break;
  }
  console.log(`[verify-pr] ${status === 0 ? "PASSED" : "FAILED"} in ${((Date.now() - started) / 1000).toFixed(0)}s`);
  writeFileSync(exitFile, `${status}\n`, "utf8");
  if (!tookSlot && !noLock) console.log("[verify-pr] no step needed a check slot");
  await releaseSlot();
  process.exitCode = status;
}

if (import.meta.url === `file://${process.argv[1]}`) void main();
