// Machine-wide check slots, so that a few heavy local checks run at the same
// time across worktrees, and no more: `verify:pr` and `scripts/ci-emulate.sh`
// take them (docs/features/archive/verify-slots.md).
//
// A slot is a TCP listener on loopback, port VERIFY_PR_LOCK_PORT + k for slot
// k (default 39417, 39418, ...). Binding is exclusive and the kernel releases
// the port the moment the holder exits, however it dies (kill -9 included), so
// there is no stale file to detect and no PID-reuse race. A run that waits
// connects to each slot, reads the holder's record (PID, worktree, branch,
// start time, ports) and prints who holds the slots. Slot 0 is the port of
// the old one-holder lock, so a worktree that still runs the old code waits
// for slot 0 only; a new run tries slot 0 last, so it does not take that slot
// from an old-code waiter while another slot is free.
//
// The number of slots is VERIFY_PR_SLOTS, else DEFAULT_SLOTS (slotCount; the
// measurement in docs/features/archive/verify-slots.md). Each slot owns a block of
// ports (portLease), so two runs never bind the same port. Parallel runs on
// the suites' fixed default ports collided before (B-039).
//
// verify:pr takes a slot for each step and releases it after the step; a
// step that cannot share the machine takes every slot (AcquireOptions.all).
//
// Run any command in a slot:
//   tsx scripts/verify-lock.ts <label> [--emulation] -- <command...>
// --emulation also takes the one-holder emulation lock first (port
// VERIFY_PR_LOCK_PORT - 1): one Docker emulation needs all of Docker's VM.
//
// Waiters take turns in arrival order (B-110): each run writes a ticket file
// (arrival time and PID) to a queue directory in the git common directory,
// which every worktree shares, and tries the slots only while its ticket is
// the oldest live one. It then takes a free slot and removes its ticket, so
// the next ticket is the oldest. A waiter touches its ticket on each poll; a
// ticket whose PID is dead, or that nobody touched for TICKET_STALE_MS (its
// PID can be reused), is skipped and removed.
//
// Escape hatch: VERIFY_PR_NO_LOCK=1 runs verify:pr without a slot and without
// a port lease (for ci-emulate, CI_EMULATE_NO_LOCK=1).
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

export interface LockOwner {
  tool: "holoim-verify-pr";
  pid: number;
  label: string;
  worktree: string;
  branch: string;
  startedAt: string;
  /** The slot, 0-based, and the number of slots. Absent in records of the old one-holder lock. */
  slot?: number;
  slots?: number;
  /** The holder's port block, for example "42000-42099". */
  ports?: string;
}

export interface HeldLock {
  owner: LockOwner;
  /** The slot this process holds, 0-based (with `all`, the slot it keeps). */
  slot: number;
  /** True when this call waited for the slot. */
  waited: boolean;
  release: () => Promise<void>;
}

export const DEFAULT_LOCK_PORT = 39417;
export const DEFAULT_PORT_BASE = 42000;
/** Ports in each slot's block. */
export const PORT_BLOCK = 100;

export function lockPort(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env.VERIFY_PR_LOCK_PORT;
  const port = raw ? Number(raw) : DEFAULT_LOCK_PORT;
  if (!Number.isInteger(port) || port < 2 || port > 65535) throw new Error(`VERIFY_PR_LOCK_PORT is not a port: ${raw}`);
  return port;
}

/**
 * Slots when VERIFY_PR_SLOTS is not set. A constant, not a formula from the
 * CPU count and the memory: each run reads it from its own code, and the real
 * limit is the largest count any run uses. Two heavy suites side by side pass
 * on a 10-CPU, 32 GB laptop (the measurement in docs/features/archive/verify-slots.md).
 */
export const DEFAULT_SLOTS = 2;

/** VERIFY_PR_SLOTS (1 to 16), else DEFAULT_SLOTS. */
export function slotCount(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env.VERIFY_PR_SLOTS;
  if (!raw) return DEFAULT_SLOTS;
  const slots = Number(raw);
  if (!Number.isInteger(slots) || slots < 1 || slots > 16) throw new Error(`VERIFY_PR_SLOTS must be a whole number from 1 to 16: ${raw}`);
  return slots;
}

export interface PortLease {
  first: number;
  last: number;
  /** The variables for the suites, from the block. */
  env: Record<string, string>;
  /** The ports that the suites bind, to probe before the slot is taken. */
  probe: number[];
}

/** The block of ports that slot `slot` owns, and the suites' variables from it. */
export function portLease(slot: number, env: NodeJS.ProcessEnv = process.env): PortLease {
  const raw = env.VERIFY_PR_PORT_BASE;
  const base = raw ? Number(raw) : DEFAULT_PORT_BASE;
  if (!Number.isInteger(base) || base < 1024 || base + 16 * PORT_BLOCK > 65536) {
    throw new Error(`VERIFY_PR_PORT_BASE must be a port from 1024 that leaves room for 16 blocks of ${PORT_BLOCK}: ${raw}`);
  }
  const first = base + slot * PORT_BLOCK;
  const at = (offset: number) => first + offset;
  return {
    first,
    last: first + PORT_BLOCK - 1,
    env: {
      E2E_BASE_URL: `https://localhost:${at(0)}`,
      E2E_API_PORT: String(at(1)),
      E2E_CAPTURE_URL: `https://127.0.0.1:${at(2)}/`,
      E2E_POLYPIZZA_PORT: String(at(3)),
      E2E_POLYHAVEN_PORT: String(at(4)),
      KNOWLEDGE_E2E_PORT: String(at(5)),
      // Capture XR takes the first free port from here, and its extra servers the ports after it.
      DEV_PORT: String(at(50))
    },
    probe: [0, 1, 2, 3, 4, 5, 50, 51, 52].map(at)
  };
}

/** A process that listens on the port, from lsof, or "" when lsof does not know. */
function listener(port: number): string {
  const result = spawnSync("lsof", ["-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-Fpc"], { encoding: "utf8", timeout: 5000 });
  const pid = /^p(\d+)$/m.exec(result.stdout ?? "")?.[1];
  const command = /^c(.+)$/m.exec(result.stdout ?? "")?.[1];
  return pid ? `PID ${pid}${command ? ` (${command})` : ""}` : "";
}

function canBind(port: number, host: string): Promise<boolean> {
  return new Promise((resolve) => {
    const server = net.createServer();
    // A host without IPv6 has no ::1 to bind, and so no server on it.
    server.once("error", (error: NodeJS.ErrnoException) => resolve(error.code === "EADDRNOTAVAIL" || error.code === "EAFNOSUPPORT"));
    server.listen({ host, port, exclusive: true }, () => server.close(() => resolve(true)));
  });
}

/** The ports of the lease that another process listens on, with the process. Empty when all are free. */
export async function busyPorts(lease: PortLease): Promise<string[]> {
  const busy: string[] = [];
  for (const port of lease.probe) {
    // The suites bind 127.0.0.1, localhost (::1 first on macOS) or every interface.
    if ((await canBind(port, "127.0.0.1")) && (await canBind(port, "0.0.0.0")) && (await canBind(port, "::1"))) continue;
    const who = listener(port);
    busy.push(`${port}${who ? ` by ${who}` : ""}`);
  }
  return busy;
}

function currentOwner(label: string): LockOwner {
  const branch = spawnSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], { encoding: "utf8" });
  return {
    tool: "holoim-verify-pr",
    pid: process.pid,
    label,
    worktree: process.cwd(),
    branch: branch.status === 0 ? branch.stdout.trim() : "unknown",
    startedAt: new Date().toISOString()
  };
}

function tryListen(port: number, owner: () => LockOwner): Promise<net.Server | null> {
  return new Promise((resolve, reject) => {
    const server = net.createServer((socket) => {
      // A waiter that gave up resets the connection; that must not stop the holder.
      socket.on("error", () => {});
      socket.end(`${JSON.stringify(owner())}\n`);
    });
    server.once("error", (error: NodeJS.ErrnoException) => {
      if (error.code === "EADDRINUSE") resolve(null);
      else reject(error);
    });
    server.listen({ host: "127.0.0.1", port, exclusive: true }, () => {
      // Never keep the event loop alive for the lock alone.
      server.unref();
      resolve(server);
    });
  });
}

/** Ask whoever listens on the port who they are. */
export function readOwner(port: number, timeoutMs = 2000): Promise<LockOwner | "free" | "foreign"> {
  return new Promise((resolve) => {
    let data = "";
    let settled = false;
    const done = (value: LockOwner | "free" | "foreign") => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(value);
    };
    const socket = net.connect({ host: "127.0.0.1", port });
    socket.setTimeout(timeoutMs, () => done("foreign"));
    socket.on("data", (chunk) => {
      data += chunk.toString("utf8");
    });
    socket.on("end", () => {
      try {
        const parsed = JSON.parse(data) as LockOwner;
        done(parsed.tool === "holoim-verify-pr" ? parsed : "foreign");
      } catch {
        done("foreign");
      }
    });
    socket.on("error", (error: NodeJS.ErrnoException) => done(error.code === "ECONNREFUSED" ? "free" : "foreign"));
  });
}

function describe(owner: LockOwner): string {
  const minutes = Math.max(0, Math.round((Date.now() - Date.parse(owner.startedAt)) / 60000));
  const ports = owner.ports ? `, ports ${owner.ports}` : "";
  return `${owner.label ?? "verify-pr"}, PID ${owner.pid}, branch ${owner.branch}, worktree ${owner.worktree}, running ${minutes} min${ports}`;
}

/** The shared queue directory: the git common directory, else the temp directory. */
function queueDir(name: string, port: number): string {
  const common = spawnSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { encoding: "utf8" });
  const base = common.status === 0 && common.stdout.trim() ? common.stdout.trim() : os.tmpdir();
  return path.join(base, `${name}-${port}`);
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** A ticket name sorts by arrival: zero-padded milliseconds, then the PID. */
function ticketName(pid: number): string {
  return `${String(Date.now()).padStart(15, "0")}-${pid}`;
}

/** A waiter touches its ticket on each poll (at most every 5 s); a ticket nobody touched for this long is dead. */
export const TICKET_STALE_MS = 60_000;

/** True when this ticket is the oldest ticket of a live waiter. Removes dead tickets. */
function isFirst(dir: string, mine: string): boolean {
  let names: string[];
  try {
    names = fs.readdirSync(dir).sort();
  } catch {
    return true;
  }
  for (const name of names) {
    if (name === mine) return true;
    const pid = Number(name.split("-")[1]);
    let touched = 0;
    try {
      touched = fs.statSync(path.join(dir, name)).mtimeMs;
    } catch {
      continue; // its waiter just took a slot
    }
    // An untouched ticket belongs to a dead waiter whose PID can be in use again.
    const fresh = Date.now() - touched < TICKET_STALE_MS;
    if (fresh && Number.isInteger(pid) && pid > 0 && alive(pid)) return false;
    fs.rmSync(path.join(dir, name), { force: true });
  }
  // My ticket is gone (the caller writes it again on its next poll): do not wait for ever.
  return true;
}

export interface AcquireOptions {
  /** The port of slot 0. */
  port?: number;
  /** The number of slots (default slotCount()). */
  slots?: number;
  /** The queue directory; tests move it. */
  queue?: string;
  /** The queue's name in the git common directory (default "holoim-verify-slots-queue"). */
  queueName?: string;
  /** What a waiter calls the thing it waits for. */
  what?: string;
  pollMs?: number;
  label?: string;
  log?: (line: string) => void;
  /** Null when slot k can be used now; else why not (a busy port of its lease). */
  usable?: (slot: number) => Promise<string | null>;
  /** Extra fields for the holder's record, from the slot. */
  describeSlot?: (slot: number) => Partial<LockOwner>;
  /**
   * Take every slot, for a step that cannot share the machine, and use the
   * ports of slot `keep` (of another slot when a left-over server holds those
   * ports; the result names the slot). The caller must hold no slot while it waits, so two
   * such runs never wait for each other's slots.
   */
  all?: { keep: number; why: string };
  /** Try this slot first (the caller's slot of an earlier step: the same ports). */
  prefer?: number | null;
}

/** Wait until this process holds a slot. Resolves with the slot and a release function. */
export async function acquireLock(options: AcquireOptions = {}): Promise<HeldLock> {
  const port = options.port ?? lockPort();
  const slots = options.slots ?? slotCount();
  if (port + slots - 1 > 65535) throw new Error(`VERIFY_PR_LOCK_PORT ${port} leaves no room for ${slots} slots (the last slot's port is above 65535)`);
  const pollMs = options.pollMs ?? 5000;
  const log = options.log ?? ((line: string) => console.log(line));
  const label = options.label ?? "verify-pr";
  const what = options.what ?? "a check slot";
  const owner = currentOwner(label);
  let lastReport = "";
  let waitedSince = 0;
  const dir = options.queue ?? queueDir(options.queueName ?? "holoim-verify-slots-queue", port);
  fs.mkdirSync(dir, { recursive: true });
  const ticket = ticketName(process.pid);
  const ticketPath = path.join(dir, ticket);
  fs.writeFileSync(ticketPath, `${JSON.stringify(owner)}\n`);
  const dropTicket = () => fs.rmSync(ticketPath, { force: true });
  process.once("exit", dropTicket);
  /** With `all`: the slots this waiter binds while it waits for the rest. */
  const held = new Map<number, net.Server>();
  /** With `all`: the holder records of those slots (they name the ports in use). */
  const records: LockOwner[] = [];
  // Slot 0 last: a waiter on old code takes only slot 0 (see the header).
  const order = [...Array.from({ length: slots - 1 }, (_, k) => k + 1), 0];
  const prefer = options.prefer;
  // Slot 0 stays last even for a run that had it: old-code waiters can use only slot 0.
  if (prefer !== undefined && prefer !== null && prefer > 0 && prefer < slots) order.sort((a, b) => Number(b === prefer) - Number(a === prefer));
  for (;;) {
    try {
      const now = new Date();
      fs.utimesSync(ticketPath, now, now);
    } catch {
      // Removed: by hand, or by a waiter that found it stale (all clocks jump
      // after the machine sleeps). The same name keeps this run's place, and a
      // waiter with no ticket would not keep the arrival order.
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(ticketPath, `${JSON.stringify(owner)}\n`);
    }
    const first = isFirst(dir, ticket);
    const notes: string[] = [];
    if (!first && held.size > 0) {
      // Only the first ticket may keep slots; else two waiters for every slot
      // could each keep some and wait for each other for ever.
      for (const server of held.values()) server.close();
      held.clear();
      records.length = 0;
    }
    if (first && options.all) {
      // The first ticket binds each free slot and keeps it until it has them all.
      for (const slot of order) {
        if (held.has(slot)) continue;
        const record: LockOwner = { ...owner, slot, slots, ...options.describeSlot?.(options.all.keep), label: `${label} (every slot: ${options.all.why})` };
        const server = await tryListen(port + slot, () => record);
        if (server) {
          held.set(slot, server);
          records.push(record);
        }
      }
      if (held.size === slots) {
        // Use the ports of slot `keep` if it can, else of any slot whose ports are free.
        let keep = options.all.keep;
        let unusable: string | null = null;
        for (const slot of [options.all.keep, ...order.filter((k) => k !== options.all!.keep)]) {
          const why = options.usable ? await options.usable(slot) : null;
          if (!why) {
            keep = slot;
            unusable = null;
            break;
          }
          unusable ??= why;
          notes.push(`slot ${slot + 1} is free but cannot be used: ${why}`);
        }
        if (!unusable) {
          notes.length = 0;
          for (const record of records) Object.assign(record, options.describeSlot?.(keep));
          dropTicket();
          process.off("exit", dropTicket);
          const waited = waitedSince ? ` after ${((Date.now() - waitedSince) / 1000).toFixed(0)}s of waiting` : "";
          log(`[${label}] holding all ${slots} slots (${options.all.why})${waited}`);
          const close = (server: net.Server) => new Promise<void>((resolve) => server.close(() => resolve()));
          return {
            owner: { ...owner, slot: keep, slots, ...options.describeSlot?.(keep) },
            slot: keep,
            waited: waitedSince > 0,
            release: async () => {
              await Promise.all([...held.values()].map(close));
            }
          };
        }
        // No slot's ports are free: holding every slot would stop all other runs.
        for (const server of held.values()) server.close();
        held.clear();
        records.length = 0;
      }
    } else if (first) {
      for (const slot of order) {
        const record: LockOwner = { ...owner, slot, slots, ...options.describeSlot?.(slot) };
        const server = await tryListen(port + slot, () => record);
        if (!server) continue;
        // A free slot whose ports another process holds (a server left by a killed run) is not used.
        const unusable = options.usable ? await options.usable(slot) : null;
        if (unusable) {
          await new Promise<void>((resolve) => server.close(() => resolve()));
          notes.push(`slot ${slot + 1} is free but cannot be used: ${unusable}`);
          continue;
        }
        dropTicket();
        process.off("exit", dropTicket);
        const waited = waitedSince ? ` after ${((Date.now() - waitedSince) / 1000).toFixed(0)}s of waiting` : "";
        // A one-holder lock (the emulation lock) is not a check slot: name it by `what`.
        log(`[${label}] holding ${slots === 1 && options.what ? options.what : `slot ${slot + 1} of ${slots}`} (127.0.0.1:${port + slot})${waited}`);
        return {
          owner: record,
          slot,
          waited: waitedSince > 0,
          release: () => new Promise((resolve) => server.close(() => resolve()))
        };
      }
    }
    if (!waitedSince) waitedSince = Date.now();
    const holders: string[] = [];
    for (let slot = 0; slot < slots; slot += 1) {
      if (held.has(slot)) continue;
      const holder = await readOwner(port + slot);
      if (holder === "free") continue;
      holders.push(
        holder === "foreign"
          ? `${slots === 1 ? "holder" : `slot ${slot + 1}`}: port ${port + slot} is held by a process that is not verify:pr; free it or set VERIFY_PR_LOCK_PORT`
          : `${slots === 1 ? "holder" : `slot ${slot + 1}`}: ${describe(holder)}`
      );
    }
    const ahead = first ? "" : "; an earlier run is first in the queue";
    const report =
      holders.length === 0 && notes.length === 0
        ? first
          ? "a slot holder just exited; retrying"
          : "a slot is free; an earlier run takes it first"
        : `waiting for ${options.all ? `all ${slots} slots (${options.all.why}; ${held.size} held)` : what} (${holders.length} of ${slots} in use by others${ahead})${[...holders, ...notes].map((line) => `\n[${label}]   ${line}`).join("")}`;
    if (report !== lastReport) {
      log(`[${label}] ${report}`);
      lastReport = report;
    }
    await new Promise((resolve) => setTimeout(resolve, first ? Math.min(pollMs, 1000) : pollMs));
  }
}

async function runUnderLock(argv: string[]): Promise<void> {
  const split = argv.indexOf("--");
  const head = split >= 0 ? argv.slice(0, split) : [];
  const label = head.find((arg) => !arg.startsWith("--")) ?? "check";
  const command = split >= 0 ? argv.slice(split + 1) : [];
  if (command.length === 0) {
    console.error("usage: tsx scripts/verify-lock.ts <label> [--emulation] -- <command...>");
    process.exit(2);
  }
  // The emulation lock first, so a waiting emulation does not keep a slot idle.
  const emulation = head.includes("--emulation")
    ? await acquireLock({ port: lockPort() - 1, slots: 1, queueName: "holoim-verify-emulation-queue", what: "the Docker emulation lock (one emulation at a time)", label })
    : null;
  const lock = await acquireLock({ label });
  const release = () => Promise.all([lock.release(), emulation?.release()]);
  const child = spawn(command[0]!, command.slice(1), { stdio: "inherit" });
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(signal, () => child.kill(signal));
  child.once("exit", (code, signal) => {
    void release().then(() => process.exit(code ?? (signal ? 1 : 0)));
  });
  child.once("error", (error) => {
    console.error(error.message);
    void release().then(() => process.exit(1));
  });
}

if (import.meta.url === `file://${process.argv[1]}`) void runUnderLock(process.argv.slice(2));
