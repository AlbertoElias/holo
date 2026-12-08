/**
 * One command from a beat sheet to a checked take: build, every bar the piece
 * must pass, the review pack, and what to fix in plain words. The way in for
 * an agent (`.agents/skills/hologram-authoring/SKILL.md`).
 *
 *   make.ts new <name>              copy sheets/starter.jsonc to output/authoring/pieces/<name>/sheet.jsonc
 *   make.ts words                   every choice a sheet can name: finishes, traits, expressions, gestures, …
 *   make.ts <sheet> [--quick]       build the next version (v1, v2, …) beside the sheet, check it, review it
 *   make.ts verdict <version dir>   the bars again, with the reader's comparison.json and the visual verdict as filled in
 *
 * A `sheet.jsonc` under output/ keeps its versions beside it (`<its dir>/v<N>/`),
 * another sheet under output/ in `<its dir>/<sheet name>/v<N>/`, and any other
 * sheet's in output/authoring/pieces/<sheet name>/v<N>/. Each version
 * holds `take.glb` (and the files `direct.ts` writes beside it), `review/`
 * (the pack, `review.ts`) and `report.md` / `report.json`. A version after
 * the first is compared with the one before it (which spans changed).
 * `--quick` skips the review (about six minutes for an eight-second take)
 * and saves twelve stills instead (`viewer-check.ts --frames`, about a
 * minute); the face-box and reading bars stay pending.
 *
 * The bars, none of them loosened here: the sheet is valid; every grip, put
 * and aim lands on its mark (`OBJECT_LIMITS`); every reach is within reach;
 * each performer's dressed avatar file is at most 1.8 MB (`BAR.sizeBytes`);
 * the take is within the Quick Look budget (`validateTake`); each performer's
 * face is at least 40 device px brow to chin on the phone card
 * (`BAR.faceBoxDevicePx`; 36 px, `PAIR_FACE_BAR_PX`, in a piece with two
 * performers); no arm or hand goes into the body, the head or a
 * prop, and every forearm twist, wrist bend and elbow is in a human range
 * (`ARM_LIMITS`); a visual reviewer passes the arm motion, the clipping and
 * the face from the stills (`review/visual/`); and a fresh reader reads every
 * beat (`comparison.json`, filled from their account). Exits 1 when a bar fails.
 */
import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { BUILDS, CLOTHING, EYES, FINISHES, GLASSES, HAIR_COLOUR, HAIR_STYLES, SKIN } from '@holoim/avatar-look';

import { actingReport, diffTakes, summarize } from './acting-report.ts';
import { bodyLine, build, loadSheet, OBJECT_LIMITS, resolveAvatar } from './direct.ts';
import { measureJumps, measurePropJumps, measureSmoothness, measureTurnJumps, SMOOTH_LIMITS } from './lib/smoothness.ts';
import { BAR } from './lib/audition-bar.ts';
import { faceBarPasses, faceBarPx, FACE_AWAY_MAX_SHARE, PAIR_FACE_BAR_PX } from './lib/face-bar.ts';
import { FACE_CHANNELS } from '@holoim/avatar-face';
import { CONTACT_PARTS, CONTACT_SURFACES, DEFAULT_TIMING, FACE_MIXES, GESTURES, houseFinish, parseSheetText, resolveTiming, STATES, STORY_PARTS, storyEventProblem, validateSheet, type BeatSheet, type ObjectSpec, type Place, type Point } from './lib/beats.ts';
import { solveTake } from './lib/direct.ts';
import { phaseLine, type Phase } from './lib/phases.ts';
import { IRIS_OUT_MAX_FRAMES } from './lib/eye-view.ts';
import { ARM_LIMITS, PAIR_LIMITS, type ArmReport } from './lib/arm-quality.ts';
import { parseGlb } from './lib/gltf-read.ts';
import { HAND_SHAPES } from './lib/hands.ts';
import { LANDMARKS, MEASURES } from './lib/stage.ts';
import { validateTake } from './publish.ts';
import { review, type OnScreen } from './review.ts';

const CAPTURE = fileURLToPath(new URL('../../', import.meta.url));
const OUTPUT = join(CAPTURE, 'output');
const PIECES = join(OUTPUT, 'authoring', 'pieces');
const STARTER = fileURLToPath(new URL('./sheets/starter.jsonc', import.meta.url));
const ROOT = join(CAPTURE, '../..');

/** One bar: `pass` is null while it waits on something (the review, the reader). */
export interface Row {
  readonly id: string;
  readonly bar: string;
  readonly value: string;
  readonly pass: boolean | null;
  /** What to change, in plain words, when it fails or is pending. */
  readonly fix?: string;
  /** Reported, not a bar. */
  readonly advisory?: boolean;
}

const rel = (p: string): string => relative(process.cwd(), p) || '.';
const mb = (bytes: number): string => `${(bytes / 1e6).toFixed(2)} MB`;

/** A palm on a surface, over the contact's hold (trial brief `docs/features/contact-and-pose-look.md`), metres. */
const CONTACT_LIMITS = { gap: 0.003, sink: 0.003 } as const;

/** `make.ts words`: every name a sheet can use, from the code. */
function words(): string {
  const list = (xs: readonly string[]) => xs.join(' | ');
  return [
    'avatar      house:clay | house:ink | house:light   (also stock, fixture:<name>, or a GLB path)',
    `finish      ${list(FINISHES)}`,
    'look card   (a performer\'s "look"; every field is required)',
    `  build     ${list(BUILDS)}`,
    `  skin      ${list(Object.keys(SKIN))}`,
    `  eyes      ${list(Object.keys(EYES))}`,
    `  hair      style: ${list(HAIR_STYLES)}`,
    `            colour: ${list(Object.keys(HAIR_COLOUR))}`,
    `  glasses   ${list(GLASSES)}`,
    `  clothing  ${Object.entries(CLOTHING).map(([k, v]) => `${k} (top rgb ${v.top.join(',')}, trousers rgb ${v.trousers.join(',')})`).join('\n            ')}`,
    '            fixed outfits: no other colours',
    `directions  ${list(Object.keys(DEFAULT_TIMING))}`,
    `expression  ${list(Object.keys(FACE_MIXES))}   (at card size smile and sad read best)`,
    `            or face channels, each 0..1: { "jawOpen": 0.5, … } from ${list(FACE_CHANNELS)}`,
    `gesture     ${list(Object.keys(GESTURES))}   (wave takes side, count, at)`,
    `state       ${list(Object.keys(STATES))}`,
    `hand shape  ${list(Object.keys(HAND_SHAPES))}`,
    `contact     { "kind": "contact", "part": ${list(CONTACT_PARTS)}, "on": "<performer>.<surface>", "fit": "rest" }   (trial; no distance or angle)`,
    `  surfaces  ${list(CONTACT_SURFACES)}`,
    `bend        amount 0..1 (forward from the waist; reach and look are solved on the bent body)`,
    `measures    ${list(MEASURES)}; landmark heights ${list(LANDMARKS)}   (e.g. "0.5 step", "hanging-hand")`,
    'timing      anticipation, attack, hold, settle (seconds) on any direction; delay shifts it in the beat',
  ].join('\n');
}

/** The version directory for a sheet's next build, and the one before it. */
async function versionDir(sheetFile: string): Promise<{ dir: string; previous?: string }> {
  const abs = resolve(sheetFile);
  const name = basename(abs).replace(/\.jsonc?$/, '');
  const home = !abs.startsWith(OUTPUT + sep) ? join(PIECES, name) : name === 'sheet' ? dirname(abs) : join(dirname(abs), name);
  await mkdir(home, { recursive: true });
  const taken = (await readdir(home)).map((n) => /^v(\d+)$/.exec(n)?.[1]).filter((n): n is string => !!n).map(Number);
  const n = taken.length ? Math.max(...taken) + 1 : 1;
  return { dir: join(home, `v${n}`), ...(n > 1 ? { previous: join(home, `v${n - 1}`) } : {}) };
}

/** A mark a hand reaches to during [from, to], with its side; the aim's hand position comes from it. */
function reachMarkDuring(sheet: BeatSheet, performer: string, side: string, from: number, to: number): string | undefined {
  for (const b of sheet.beats) {
    if (b.performer !== performer) continue;
    for (const d of b.directions) {
      if (d.kind !== 'reach' || d.side !== side || typeof d.at !== 'string' || !Object.hasOwn(sheet.marks ?? {}, d.at)) continue;
      const r = resolveTiming(b, d);
      if (r.start < to && r.end > from) return d.at;
    }
  }
  return undefined;
}

/** One number in the sheet a fit may move, read and written on a copy. */
interface Knob { readonly label: string; readonly steps: readonly number[]; get(s: BeatSheet): number; set(s: BeatSheet, v: number): BeatSheet }

const MOVE = [-0.2, -0.15, -0.1, -0.05, 0.05, 0.1, 0.15, 0.2];
const LIFT = [-0.12, -0.08, -0.04, -0.02, 0.02, 0.04, 0.08, 0.12];
const r2 = (v: number) => Math.round(v * 100) / 100;

/** The numeric axes of a point (a mark or an object's `at`), at `read`/`write` in the sheet. */
function pointKnobs(name: string, read: (s: BeatSheet) => Point | undefined, write: (s: BeatSheet, p: Point) => BeatSheet, start: BeatSheet): Knob[] {
  const p = read(start);
  if (Array.isArray(p)) {
    return [0, 1, 2].map((i) => ({ label: `${name}[${i}]`, steps: MOVE,
      get: (s) => (read(s) as readonly number[])[i]!,
      set: (s, v) => write(s, (read(s) as readonly number[]).map((x, j) => (j === i ? r2(v) : x)) as unknown as Point) }));
  }
  if (typeof p !== 'object' || p === null) return [];
  const place = p as Place;
  const keys = (['forward', 'right', place.height !== undefined ? 'height' : 'up'] as const).filter((k) => place[k] === undefined || typeof place[k] === 'number');
  return keys.map((k) => ({ label: `${name}.${k}`, steps: MOVE,
    get: (s) => { const v = (read(s) as Place)[k]; return typeof v === 'number' ? v : 0; },
    set: (s, v) => write(s, { ...(read(s) as Place), [k]: r2(v) } as Point) }));
}

function markKnobs(sheet: BeatSheet, mark: string): Knob[] {
  return pointKnobs(`marks.${mark}`, (s) => s.marks?.[mark], (s, p) => ({ ...s, marks: { ...s.marks, [mark]: p } as NonNullable<BeatSheet['marks']> }), sheet);
}

/** An object's place and, for a single box or cylinder, its height: the knobs that move where it is reached. */
function objectKnobs(sheet: BeatSheet, id: string): Knob[] {
  const o = sheet.objects?.[id];
  if (!o) return [];
  const put = (s: BeatSheet, next: ObjectSpec): BeatSheet => ({ ...s, objects: { ...s.objects, [id]: next } });
  const knobs = o.at === undefined || typeof o.at === 'string' ? [] : pointKnobs(`objects.${id}.at`, (s) => s.objects?.[id]?.at, (s, p) => put(s, { ...s.objects![id]!, at: p }), sheet);
  if (Array.isArray(o.size) && typeof o.size[1] === 'number') {
    knobs.push({ label: `objects.${id}.size[1] (its height)`, steps: LIFT,
      get: (s) => (s.objects![id]!.size as readonly number[])[1]!,
      set: (s, v) => { const z = s.objects![id]!.size as readonly number[]; return put(s, { ...s.objects![id]!, size: [z[0]!, r2(v), z[2]!] } as ObjectSpec); } });
  }
  return knobs;
}

type Miss = { kind: 'aim' | 'put' | 'grip'; beat: string; side: string };

/** How far a solve is from the bar for this miss: 1 or less lands, and the words for it. */
function missScore(take: ReturnType<typeof solveTake>, m: Miss): { e: number; words: string } {
  const L = OBJECT_LIMITS;
  const reachMiss = take.tracks.flatMap((t) => t.reaches).some((x) => x.targetDistance - x.stopShort > 0.02 && x.outOfReach > 0.01);
  const pen = reachMiss ? 100 : 0;
  if (m.kind === 'aim') {
    const a = take.objects.aims.find((x) => x.beat === m.beat && x.side === m.side);
    return a ? { e: a.residual / L.aimResidual + pen, words: `${a.residual.toFixed(1)}°` } : { e: Infinity, words: 'no aim' };
  }
  if (m.kind === 'put') {
    const p = take.objects.puts.find((x) => x.beat === m.beat && x.side === m.side);
    return p ? { e: Math.max(p.distance / L.putDistance, p.tilt / L.putTilt) + pen, words: `${(p.distance * 1000).toFixed(1)} mm, ${p.tilt.toFixed(1)}°` } : { e: Infinity, words: 'no put' };
  }
  const g = take.objects.grips.find((x) => x.beat === m.beat && x.side === m.side);
  return g ? { e: Math.max(g.distance / L.gripDistance, g.angle / L.gripAngle) + pen, words: `${(g.distance * 1000).toFixed(1)} mm, ${g.angle.toFixed(1)}°` } : { e: Infinity, words: 'no grip' };
}

/** The knobs that move where the hand has to be for this miss. */
function knobsFor(sheet: BeatSheet, m: Miss): { knobs: Knob[]; none?: string } {
  const b = sheet.beats.find((x) => x.id === m.beat)!;
  const kind = m.kind === 'grip' ? 'take' : m.kind;
  const d = b.directions.find((x) => x.kind === kind && 'side' in x && x.side === m.side) ?? b.directions.find((x) => x.kind === kind);
  if (!d) return { knobs: [], none: `beat ${m.beat} has no ${kind} direction to fit` };
  if (m.kind === 'aim') {
    const r = resolveTiming(b, d);
    const mark = reachMarkDuring(sheet, b.performer, m.side, r.start, r.end);
    if (!mark) return { knobs: [], none: `no reach with the ${m.side} hand to a named mark during beat ${m.beat}: add one ("kind": "reach", "side": "${m.side}", "at": "<mark>", "stopShort": 0) with the mark beside and above what it pours on, so the hand is somewhere it can tip the tool from` };
    return { knobs: markKnobs(sheet, mark) };
  }
  const knobs: Knob[] = [];
  const target = d as { at?: Point; on?: string; object?: string };
  if (m.kind === 'put') {
    if (target.on) knobs.push(...objectKnobs(sheet, target.on));
    else if (typeof target.at === 'string' && Object.hasOwn(sheet.marks ?? {}, target.at)) knobs.push(...markKnobs(sheet, target.at));
    else if (typeof target.at === 'string' && target.at.includes('.')) knobs.push(...objectKnobs(sheet, target.at.split('.')[0]!));
  } else {
    const id = target.object;
    if (id) {
      knobs.push(...objectKnobs(sheet, id).filter((k) => !k.label.includes('size')));
      const on = sheet.objects?.[id]?.on;
      if (on) knobs.push(...objectKnobs(sheet, on));
    }
  }
  return knobs.length ? { knobs } : { knobs, none: 'nothing in the sheet places it by numbers: give the surface or the mark a place ({ "of": "<performer>", "forward": … }) so it can be nudged' };
}

/**
 * For a grip, put or aim that misses: moves the numbers that decide where the
 * hand must go (a mark, the object's place, the surface's place and height),
 * one at a time and then the best two together, and solves again (about half
 * a second each), so the build can print the edit that lands it.
 */
async function fitMiss(sheetFile: string, m: Miss): Promise<string> {
  if (process.env.MAKE_NO_FIT) return '(fit skipped: MAKE_NO_FIT)';
  try { return await fitMissOrThrow(sheetFile, m); } catch (e) { return `(the fit could not run: ${(e as Error).message})`; }
}

/** For a take: the same sheet with the take's palm set each other way. */
function palmChoices(sheet: BeatSheet, m: Miss): { s: BeatSheet; edit: string }[] {
  if (m.kind !== 'grip') return [];
  const out: { s: BeatSheet; edit: string }[] = [];
  for (const palm of ['up', 'down', 'in', 'toward', undefined] as const) {
    let changed = false;
    const beats = sheet.beats.map((b) => b.id !== m.beat ? b : { ...b, directions: b.directions.map((d) => {
      if (d.kind !== 'take' || d.side !== m.side || d.palm === palm) return d;
      changed = true;
      const { palm: _old, ...rest } = d;
      return palm ? { ...rest, palm } : rest;
    }) });
    if (changed) out.push({ s: { ...sheet, beats }, edit: palm ? `the take's "palm": "${palm}"` : 'no "palm" on the take' });
  }
  return out;
}

async function fitMissOrThrow(sheetFile: string, m: Miss): Promise<string> {
  const { sheet, avatars, sources } = await loadSheet(sheetFile);
  const { knobs, none } = knobsFor(sheet, m);
  if (none && !palmChoices(sheet, m).length) return none;
  const score = (s: BeatSheet) => {
    if (validateSheet(s).length) return { e: Infinity, words: 'invalid' };
    try { return missScore(solveTake(s, avatars, sources), m); } catch { return { e: Infinity, words: 'did not solve' }; }
  };
  const start = score(sheet);
  type Try = { s: BeatSheet; e: number; words: string; edits: string[] };
  const tried: Try[] = [];
  for (const k of knobs) for (const step of k.steps) {
    const v = k.get(sheet) + step;
    const s = k.set(sheet, v);
    tried.push({ s, ...score(s), edits: [`${k.label} ${k.get(sheet)} → ${r2(v)}`] });
  }
  for (const c of palmChoices(sheet, m)) tried.push({ s: c.s, ...score(c.s), edits: [c.edit] });
  tried.sort((a, b) => a.e - b.e);
  let best = tried[0]!;
  if (best.e > 1) {
    const base = best;
    const second = [...knobs.map((k) => ({ k })), ...palmChoices(base.s, m).map((c) => ({ c }))];
    for (const c of second.filter((x): x is { c: { s: BeatSheet; edit: string } } => 'c' in x).map((x) => x.c)) {
      if (base.edits[0]!.includes('palm')) break;
      const t = score(c.s);
      if (t.e < best.e) best = { s: c.s, ...t, edits: [...base.edits, c.edit] };
    }
    for (const k of knobs) {
      if (base.edits[0]!.startsWith(`${k.label} `)) continue;
      for (const step of k.steps.filter((_, i) => i % 2 === 1)) {
        const v = k.get(base.s) + step;
        const s = k.set(base.s, v);
        const t = score(s);
        if (t.e < best.e) best = { s, ...t, edits: [...base.edits, `${k.label} ${k.get(sheet)} → ${r2(v)}`] };
      }
    }
  }
  if (!tried.length || best.e >= start.e) return `no nudge within 20 cm helps (still ${start.words}): move the performer or the object so the hand meets it in front of the body, between waist and chest height`;
  return `${best.e <= 1 ? 'lands' : 'best found'} with ${best.edits.join(' and ')} (${best.words})`;
}

/** The face-box fix: what widens the card's frame. */
const FACE_FIX = 'the bar reads the median face outside the sheet\'s marked face-away seconds, and a face that tips down or away is shorter on the card; '
  + `mark a performer's seconds that turn the head down or away on purpose with "faceAway": [{ "from", "to", "why" }] (at most ${Math.round(FACE_AWAY_MAX_SHARE * 100)} % of the piece) `
  + '(for one performer the card frames from the hips and head, so objects do not change it): '
  + 'look at objects mostly with the eyes ("head": 0.3 or less), look at the viewer for more than half the take, '
  + 'keep forward leans short, and use one performer where the idea allows (two halve the face)';

/** The seconds where the face is under the bar, so the fix names the beats to change. */
function smallFace(p: { readonly travelPerSecond: readonly { readonly from: number; readonly faceDevicePx?: number | null; readonly faceAway?: boolean }[] }, barPx: number): string {
  const small = p.travelPerSecond.filter((s) => !s.faceAway && typeof s.faceDevicePx === 'number' && s.faceDevicePx < barPx);
  return small.length ? `the face is under ${barPx} px at ${small.map((s) => `${s.from}-${s.from + 1} s (${s.faceDevicePx})`).join(', ')}; ` : '';
}

const STORY_BAR = 'a fresh reader gets the setup, the event and the reaction';
const STORY_FIX = 'write the sheet\'s "story" first (hologram-authoring skill, "First, the story"), then beats that show it';

/**
 * The main bar (brief slice 8): a fresh reader, told nothing, gets who and where,
 * what happens, and how the person reacts. Fails at once for a sheet with no story.
 */
async function storyRow(reviewDir: string, sheet: BeatSheet | undefined): Promise<Row> {
  if (!sheet?.story) return { id: 'story', bar: STORY_BAR, value: 'the sheet has no story', pass: false, fix: STORY_FIX };
  const event = storyEventProblem(sheet);
  if (event) return { id: 'story', bar: STORY_BAR, value: event, pass: false, fix: 'the event needs a take, put or drop, or a world line, after the setup (hologram-authoring skill, "First, the story")' };
  const file = join(reviewDir, 'comparison.json');
  type Part = { says: string; seen: string | null; reads: boolean | null; revise: string | null };
  let c: { story?: Record<string, Part> | null };
  try { c = JSON.parse(await readFile(file, 'utf8')); } catch { return { id: 'story', bar: STORY_BAR, value: 'no review', pass: null, fix: 'run without --quick to make the review pack' }; }
  if (!c.story) return { id: 'story', bar: STORY_BAR, value: 'comparison.json has no story', pass: null, fix: `run make.ts again without --quick to write a fresh ${rel(file)}` };
  // The request part (when the sheet gives one) checks the story against what was asked, not only against itself.
  const parts = [...STORY_PARTS, ...(sheet.story.request ? ['request' as const] : [])].map((k) => ({ k, p: c.story![k] }));
  const unread = parts.filter(({ p }) => typeof p?.reads !== 'boolean');
  if (unread.length) return { id: 'story', bar: STORY_BAR, value: `${parts.length - unread.length} of ${parts.length} parts graded`, pass: null, fix: `have a fresh grader fill story.{${parts.map(({ k }) => k).join(',')}}.seen/reads/revise in ${rel(file)} from the reader's part 4, then run make.ts verdict ${rel(dirname(reviewDir))}` };
  const missed = parts.filter(({ p }) => p!.reads === false);
  return { id: 'story', bar: STORY_BAR, value: missed.length ? `missed: ${missed.map(({ k }) => k).join(', ')}` : `${parts.map(({ k }) => k).join(', ')} read`, pass: missed.length === 0,
    ...(missed.length ? { fix: missed.map(({ k, p }) => `${k}: ${p!.revise ?? `the reader saw "${p!.seen}"; make "${p!.says}" plainer`}`).join('; ') } : {}) };
}

/** The reading bar from a filled comparison.json; pending while any beat is unread. A bar beside the story row (slice 8). */
async function readingRow(reviewDir: string): Promise<Row> {
  const file = join(reviewDir, 'comparison.json');
  let c: { beats: { beat: string; intent: string | null; seen: string | null; reads: boolean | null; revise: string | null }[]; piece?: { reads: boolean | null } };
  try { c = JSON.parse(await readFile(file, 'utf8')); } catch { return { id: 'reading', bar: 'a fresh reader reads every beat', value: 'no review', pass: null, fix: 'run without --quick to make the review pack' }; }
  if (!Array.isArray(c?.beats)) return { id: 'reading', bar: 'a fresh reader reads every beat', value: 'comparison.json has no beats list', pass: null, fix: `run make.ts again without --quick to write a fresh ${rel(file)}` };
  const noIntent = c.beats.filter((b) => !b.intent);
  if (!c.beats.length || noIntent.length) return { id: 'reading', bar: 'a fresh reader reads every beat', value: `${noIntent.length} of ${c.beats.length} beats have no intent`, pass: false, fix: `give ${noIntent.map((b) => b.beat).join(', ') || 'every beat'} an "intent" (what a reader should see) and run make.ts again` };
  const beats = c.beats;
  // Only a real true or false counts as graded; anything else (a string, a missing field) waits.
  const unread = beats.filter((b) => typeof b.reads !== 'boolean');
  const missed = beats.filter((b) => b.reads === false);
  if (unread.length || (c.piece && typeof c.piece.reads !== 'boolean')) {
    return { id: 'reading', bar: 'a fresh reader reads every beat', value: `${beats.length - unread.length} of ${beats.length} graded${c.piece && typeof c.piece.reads !== 'boolean' ? ', the piece not graded' : ''}`, pass: null,
      fix: `give a fresh reader only ${rel(join(reviewDir, 'reader'))}/ (its README.md says what to answer), save the account as ${rel(join(reviewDir, 'reader.md'))}, have a fresh grader fill seen/reads/revise in ${rel(file)} from it, then run make.ts verdict ${rel(dirname(reviewDir))}` };
  }
  return { id: 'reading', bar: 'a fresh reader reads every beat', value: `${beats.length - missed.length} of ${beats.length} beats read${c.piece?.reads === false ? '; the piece as a whole did not' : ''}`,
    pass: missed.length === 0 && c.piece?.reads !== false,
    ...(missed.length ? { fix: missed.map((b) => `${b.beat}: ${b.revise ?? `the reader saw "${b.seen}"; make "${b.intent}" plainer`}`).join('; ') } : {}) };
}

/**
 * The face bar on the seconds the sheet does not mark face-away (owner, 2026-11-21): the median face outside the
 * marks must meet it. The marked seconds and their median are in the value, not barred.
 */
export function faceBoxRow(p: OnScreen['performers'][number], performers: number): Row {
  const split = p.faceSplitDevicePx;
  const barPx = faceBarPx(performers, BAR.faceBoxDevicePx);
  const pass = faceBarPasses(split, barPx);
  const marks = p.faceAway.length ? `; marked away ${p.faceAway.map((a) => `${a.from}–${a.to} s (${a.why})`).join(', ')}: ${split.marked ?? 'no face'} px there` : '';
  return { id: `faceBox.${p.name}`, bar: `face ≥ ${barPx} device px brow to chin on the phone card${performers === 2 ? ' (the pair bar)' : ''}, outside marked face-away seconds`,
    value: `${split.unmarked ?? 'no face'} px${p.faceAway.length ? ' outside the marks' : ''} (${p.faceMmOnPhone} mm over the take)${marks}`, pass,
    ...(pass ? {} : { fix: `${smallFace(p, barPx)}${FACE_FIX}` }) };
}

/** The degrees the review swings a second camera about the cast, so an arm in the body shows from the side. */
const SIDE_ORBIT = 70;

/** The visual review bar from `review/visual/verdict.json`; pending until a reviewer writes it. */
async function visualRow(reviewDir: string): Promise<Row> {
  const dir = join(reviewDir, 'visual');
  const bar = 'a visual reviewer passes the arm motion, the clipping and the face';
  const fix = `give ${rel(join(dir, 'BRIEF.md'))} to the design-reviewer subagent (model opus; its paths are relative to apps/capture), save its JSON answer as ${rel(join(dir, 'verdict.json'))}, then run make.ts verdict ${rel(dirname(reviewDir))}`;
  let v: { reviewer?: string; pass?: unknown; findings?: { t?: number; what?: string; fix?: string }[] };
  try { v = JSON.parse(await readFile(join(dir, 'verdict.json'), 'utf8')); } catch {
    try { await stat(join(dir, 'BRIEF.md')); } catch { return { id: 'visual', bar, value: 'no review', pass: null, fix: 'run without --quick to make the review pack' }; }
    return { id: 'visual', bar, value: 'not reviewed', pass: null, fix };
  }
  if (typeof v.pass !== 'boolean') return { id: 'visual', bar, value: 'verdict.json has no true or false "pass"', pass: null, fix };
  const findings = Array.isArray(v.findings) ? v.findings : [];
  const said = findings.map((f) => `${typeof f.t === 'number' ? `${f.t.toFixed(1)} s ` : ''}${f.what ?? ''}${f.fix ? ` (fix: ${f.fix})` : ''}`).join('; ');
  return { id: 'visual', bar, value: `${v.pass ? 'passed' : 'failed'} by ${v.reviewer ?? 'a reviewer'}${findings.length ? `, ${findings.length} finding${findings.length > 1 ? 's' : ''}` : ''}`,
    pass: v.pass, ...(v.pass ? {} : { fix: said || 'the reviewer gave no finding: ask it again for what it saw' }) };
}

/** The brief a visual reviewer reads: the stills to look at, the worst measured arm moments, what to judge, the answer's form. */
async function writeVisualBrief(reviewDir: string, tracks: readonly { spec: { id: string }; arms?: ArmReport }[]): Promise<void> {
  const dir = join(reviewDir, 'visual');
  await mkdir(dir, { recursive: true });
  const reader = join(reviewDir, 'reader');
  const files = (await readdir(reader).catch(() => [] as string[])).filter((f) => f.startsWith('sheet-') && f.endsWith('.jpg')).sort();
  const at = (w: { value: number; t: number; where: string }, unit: string, k = 1): string => `${(Math.max(0, w.value) * k).toFixed(unit === 'cm' ? 1 : 0)} ${unit} at ${w.t.toFixed(2)} s${w.where ? ` (${w.where})` : ''}`;
  const measured = tracks.filter((t) => t.arms).map((t) => {
    const r = t.arms!;
    return `- ${t.spec.id}: deepest into the body ${at(r.bodyDepth, 'cm', 100)}; into a prop ${at(r.propDepth, 'cm', 100)}; forearm twist ${at(r.twist, '°')}; wrist bend ${at(r.wristBend, '°')}; elbow past straight ${at(r.hyperextension, '°')}, off its hinge ${at(r.elbowSideways, '°')}`;
  });
  const root = (f: string): string => rel(f);
  const brief = [
    '# Visual review: arm motion, clipping and face',
    '',
    'You review one hologram take: a recorded avatar that acts a short scene. A viewer sees it on a phone card. The numbers below come from a measure of the solved take; you judge what the eye sees. Be strict. A fault that an owner sees once in a video is a fail.',
    '',
    '## Look at these stills (each tile shows its take time)',
    '',
    ...files.map((f) => `- ${root(join(reader, f))}${f.startsWith('sheet-orbit') ? ` (the card's moments from ${SIDE_ORBIT}° to the side, where an arm in the body shows)` : ''}`),
    '',
    '## The worst measured moments (look at the tiles nearest these times)',
    '',
    ...(measured.length ? measured : ['- no arm measure for this take']),
    '',
    '## Judge each of these',
    '',
    '1. Arm motion: does each arm move like a person\'s arm? Fail an elbow that points the wrong way, a forearm or wrist turned past what a person can turn, a hand that faces an odd way for what it does, a jerk or a snap.',
    '2. Clipping: fail any hand, forearm or upper arm that goes into the torso, the legs, the head, or an object it does not hold (an oven, a table).',
    '3. Face: fail a face that is broken, stretched, frozen in a strange look, or hidden for the whole take.',
    '',
    '## Answer',
    '',
    'End your reply with one JSON block and nothing after it:',
    '',
    '```json',
    '{ "reviewer": "<your model name>", "pass": true, "findings": [ { "t": 2.4, "what": "the right forearm goes into the chest", "fix": "what to change" } ] }',
    '```',
    '',
    '"pass" is false when any finding is a fault from the list above. Give the take time of each finding.',
    ''
  ].join('\n');
  await writeFile(join(dir, 'BRIEF.md'), brief);
}

/** The card names performers by their GLB node (the first is `RecordedAvatar`); the sheet's ids are in the same order. */
function faceRows(onScreen: OnScreen, ids: readonly string[]): Row[] {
  const rows: Row[] = [];
  for (const [i, perf] of onScreen.performers.entries()) {
    const p = { ...perf, name: onScreen.performers.length === ids.length ? ids[i]! : perf.name };
    rows.push(faceBoxRow(p, onScreen.performers.length));
    const still = p.travelPerSecond.filter((s) => s.still).map((s) => `${s.from}–${s.from + 1} s`);
    if (still.length) rows.push({ id: `still.${p.name}`, bar: 'something moves every second at card size', value: `frozen ${still.join(', ')}`, pass: false, advisory: true, fix: 'give that second a direction (a look, a breath expression, a small weight shift) or shorten the hold' });
  }
  for (const o of onScreen.objects) if (o.wholeOnCard < 1) rows.push({ id: `onCard.${o.name}`, bar: 'each object wholly on the card', value: `${Math.round(o.wholeOnCard * 100)} % of the take`, pass: false, advisory: true, fix: `move ${o.name} nearer the performer` });
  return rows;
}

function formatRows(rows: readonly Row[]): string {
  const mark = (r: Row) => (r.pass === true ? 'pass' : r.pass === null ? 'wait' : r.advisory ? 'note' : 'FAIL');
  return rows.map((r) => `  ${mark(r).padEnd(4)} ${r.id}: ${r.value}  [${r.bar}]${r.fix && r.pass !== true ? `\n         fix: ${r.fix}` : ''}`).join('\n');
}

function verdictLine(rows: readonly Row[]): { text: string; failed: boolean } {
  const failed = rows.filter((r) => r.pass === false && !r.advisory);
  const waiting = rows.filter((r) => r.pass === null);
  if (failed.length) return { text: `NOT YET: ${failed.length} bar${failed.length > 1 ? 's' : ''} failed (${failed.map((r) => r.id).join(', ')}). Fix those in the sheet and run make.ts again.`, failed: true };
  if (waiting.length) return { text: `BUILT, bars pass so far; waiting on ${waiting.map((r) => r.id).join(', ')}.`, failed: false };
  return { text: 'DONE: every bar passes. Pick it, or publish with publish.ts (production by default; --check validates only).', failed: false };
}

async function writeReport(dir: string, sheetFile: string, rows: readonly Row[], notes: readonly string[]): Promise<string> {
  const v = verdictLine(rows);
  await writeFile(join(dir, 'report.json'), `${JSON.stringify({ sheet: resolve(sheetFile), verdict: v.text, rows, notes }, null, 2)}\n`);
  const md = [`# ${basename(dir)} of ${rel(sheetFile)}`, '', v.text, '', '```', formatRows(rows), '```', '', ...notes.map((n) => `- ${n}`), ''].join('\n');
  await writeFile(join(dir, 'report.md'), md);
  return v.text;
}

async function make(sheetFile: string, quick: boolean): Promise<boolean> {
  const notes: string[] = [];
  const rows: Row[] = [];
  // 1. The sheet: read it and check it before anything is solved.
  let sheet: BeatSheet;
  try { sheet = parseSheetText(await readFile(sheetFile, 'utf8'), rel(sheetFile)); } catch (e) { console.error(`FIX THE SHEET: ${(e as Error).message}`); return false; }
  // A missing array (no "beats", a beat without "directions") is a sheet problem, not a crash.
  let problems: string[];
  try { problems = validateSheet(sheet); } catch (e) { console.error(`FIX THE SHEET (${rel(sheetFile)}): ${(e as Error).message}; compare it with make.ts new <name>, which writes every field`); return false; }
  for (const p of sheet.performers ?? []) {
    if (houseFinish(p.avatar) && !p.look) notes.push(`performer ${p.id} has no look: it wears the house default; add a "look" card to customise it (make.ts words)`);
  }
  for (const b of sheet.beats ?? []) if (!b.intent) notes.push(`beat ${b.id} has no intent: the reader cannot be checked against it`);
  if (problems.length) {
    console.error(`FIX THE SHEET (${rel(sheetFile)}):\n  ${problems.join('\n  ')}`);
    return false;
  }
  let { dir, previous } = await versionDir(sheetFile);
  // A full run after a --quick one of the same sheet finishes that version rather than making an identical next one.
  if (!quick && previous && !(await stat(join(previous, 'review', 'reader', 'review.mp4')).then(() => true, () => false))) {
    const before = await readFile(join(previous, basename(sheetFile)), 'utf8').catch(() => null);
    if (before === (await readFile(sheetFile, 'utf8'))) {
      dir = previous;
      const n = Number(basename(previous).slice(1));
      previous = n > 1 ? join(dirname(previous), `v${n - 1}`) : undefined;
      notes.push(`the sheet is unchanged since the --quick build, so this run finishes ${basename(dir)}`);
    }
  }
  await mkdir(dir, { recursive: true });
  const take = join(dir, 'take.glb');
  console.log(`${rel(sheetFile)} → ${rel(dir)}/`);

  // 2. Build.
  let built;
  try { built = await build(sheetFile, take); } catch (e) { console.error(`THE BUILD STOPPED: ${(e as Error).message}`); return false; }
  await copyFile(sheetFile, join(dir, basename(sheetFile)));
  console.log(`  built: ${built.take.times.length} frames, ${(built.take.times.length / built.take.fps).toFixed(1)} s, ${mb(built.bytes)}`);
  const phases: Phase[] = [...built.phases];
  console.log(`  phases: ${phaseLine(phases)}`);
  const glb = new Uint8Array(await readFile(take));
  const doc = parseGlb(glb);
  const looks = ((doc.json.asset as { extras?: { holoim?: { looks?: unknown[] } } }).extras?.holoim?.looks ?? []) as { performer?: string; card?: unknown; finish?: string }[];
  for (const l of looks) console.log(`  look: ${JSON.stringify(l)}`);

  // 3. Objects on their marks; reaches within reach.
  const L = OBJECT_LIMITS;
  for (const g of built.take.objects.grips) {
    const pass = g.distance <= L.gripDistance && g.angle <= L.gripAngle;
    rows.push({ id: `grip.${g.beat}`, bar: `fist within ${L.gripDistance * 1000} mm and ${L.gripAngle}° of the grip`, value: `${(g.distance * 1000).toFixed(1)} mm, ${g.angle.toFixed(1)}°`, pass, ...(pass ? {} : { fix: await fitMiss(sheetFile, { kind: 'grip', beat: g.beat, side: g.side }) }) });
  }
  for (const p of built.take.objects.puts) {
    const pass = p.distance <= L.putDistance && p.tilt <= L.putTilt;
    rows.push({ id: `put.${p.beat}`, bar: `within ${L.putDistance * 1000} mm and ${L.putTilt}° of upright`, value: `${(p.distance * 1000).toFixed(1)} mm, ${p.tilt.toFixed(1)}°`, pass, ...(pass ? {} : { fix: await fitMiss(sheetFile, { kind: 'put', beat: p.beat, side: p.side }) }) });
  }
  for (const a of built.take.objects.aims) {
    const pass = a.residual <= L.aimResidual;
    rows.push({ id: `aim.${a.beat}`, bar: `${a.object}'s tool within ${L.aimResidual}° of its target`, value: `${a.residual.toFixed(1)}°`, pass, ...(pass ? {} : { fix: await fitMiss(sheetFile, { kind: 'aim', beat: a.beat, side: a.side }) }) });
  }
  // A palm on a surface (trial): the gap at the palm's center and the deepest hand skin in the target, over the hold.
  if (built.take.objects.contacts.length) await writeFile(join(dir, 'contacts.json'), `${JSON.stringify(built.take.objects.contacts, null, 2)}\n`);
  for (const k of built.take.objects.contacts) {
    const pass = k.frames > 0 && k.gap <= CONTACT_LIMITS.gap && k.sink <= CONTACT_LIMITS.sink && !k.notPossible;
    const fix = k.notPossible ?? (k.frames === 0 ? 'the contact has no hold frames: give it a hold' : k.gap > CONTACT_LIMITS.gap ? 'the palm does not get to the surface: move the performer nearer, or add a step' : 'the hand goes into the surface: report it (the fit should lift it out)');
    rows.push({ id: `contact.${k.beat}`, bar: `palm on ${k.on}: gap at the palm's center ≤ ${CONTACT_LIMITS.gap * 1000} mm and hand skin ≤ ${CONTACT_LIMITS.sink * 1000} mm inside, over the hold`, value: `gap ${(k.gap * 1000).toFixed(1)} mm, sink ${(k.sink * 1000).toFixed(1)} mm, ${k.short.toFixed(0)}° from flat, ${k.frames} frames`, pass, ...(pass ? {} : { fix }) });
  }
  for (const t of built.take.tracks) for (const r of t.reaches) {
    const miss = r.targetDistance - r.stopShort > 0.02;
    // A point within the arm that the palm still misses: another beat (a gesture such as a shrug, or an overlapping reach) moves the same arm.
    const fix = r.outOfReach > 0.01
      ? `the point is beyond the arm even leaning: move it (or the performer) about ${(r.outOfReach * 100).toFixed(0)} cm nearer, add a step, or a bend for a low point`
      : 'the point is within reach but the palm does not get there: another beat moves this arm at the same time (a gesture such as a shrug, or an overlapping reach); give the arm to one beat at a time';
    rows.push({ id: `reach.${r.beat}`, bar: 'the palm gets to its point (within 2 cm, leaning allowed)', value: `${(r.targetDistance * 1000).toFixed(0)} mm from it`, pass: !miss, ...(miss ? { fix } : {}) });
  }
  for (const t of built.take.tracks) {
    const line = bodyLine(t.motion);
    await writeFile(join(dir, `motion.${t.spec.id}.json`), `${JSON.stringify(t.motion)}\n`);
    rows.push({ id: `body.${t.spec.id}`, bar: 'feet planted, joints in range, no pops', value: line.split(';')[0]!, pass: !line.startsWith('FAIL'), advisory: true, ...(line.startsWith('FAIL') ? { fix: 'a step or a bend is too big or too quick: make it smaller or give it more attack time' } : {}) });
    const sm = measureSmoothness(t.motion);
    const S = SMOOTH_LIMITS;
    const w = sm.worst;
    rows.push({ id: `smooth.${t.spec.id}`, bar: `no joint slows under ${S.stallShare * 100}% of its speed around it and goes on the same way (a stammer)`, value: w ? `worst ${(w.share * 100).toFixed(0)}% at ${w.t.toFixed(2)} s, ${w.joint} ${w.speed.toFixed(2)} m/s between ${w.around.toFixed(2)} m/s; ${sm.over} moments over` : 'no slow moment between two moves', pass: sm.over === 0, ...(sm.over ? { fix: `the body stops between two moves that go the same way (at ${w!.t.toFixed(2)} s): overlap them (start the second before the first arrives, or give the first a longer attack), or make it one move` } : {}) });
    const jm = measureJumps(t.motion);
    const jw = jm.worst;
    rows.push({ id: `jump.${t.spec.id}`, bar: `no hand or elbow changes its velocity by more than ${S.jump} m/s between two frames (a snap)`, value: jw ? `worst ${jw.change.toFixed(2)} m/s at ${jw.t.toFixed(2)} s, ${jw.joint}; ${jm.over} frames over` : 'no hand or elbow tracked', pass: jm.over === 0, ...(jm.over ? { fix: `the arm snaps at ${jw!.t.toFixed(2)} s: a reach target or a clearing changes inside one frame; give the beat a longer attack, or move the point so the arm does not pass through the body` } : {}) });
    const turnBones = (['left', 'right'] as const).flatMap((side) => {
      const ch = t.avatar.arms[side];
      return ([['shoulder', ch.shoulder], ['upper arm', ch.upperArm], ['forearm', ch.foreArm], ['hand', ch.hand]] as const)
        .flatMap(([name, bone]) => { const rotation = t.rotations.get(bone); return rotation ? [{ joint: `${side} ${name}`, rotation }] : []; });
    });
    const tj = measureTurnJumps(built.take.times, turnBones);
    const tw = tj.worst;
    rows.push({ id: `turn.${t.spec.id}`, bar: `no arm joint changes its turning speed by more than ${S.turn}°/s between two frames (a snap about its own line)`, value: tw ? `worst ${tw.change.toFixed(0)}°/s at ${tw.t.toFixed(2)} s, ${tw.joint}; ${tj.over} frames over` : 'no arm joint tracked', pass: tj.over === 0, ...(tj.over ? { fix: `the ${tw!.joint} snaps at ${tw!.t.toFixed(2)} s: a palm or a grip turn starts or flips inside one frame; give the beat that turns the palm a longer attack or start it earlier, or report it with the sheet (a solver fault)` } : {}) });
    await writeFile(join(dir, `smooth.${t.spec.id}.json`), `${JSON.stringify(sm.stalls.map((x) => ({ t: x.t, joint: x.joint, share: Math.round(x.share * 1000) / 1000, speed: Math.round(x.speed * 100) / 100, around: Math.round(x.around * 100) / 100 })))}\n`);
  }
  if (built.take.props.length) {
    const pj = measurePropJumps(built.take.times, built.take.props.map((p) => ({ id: p.prop.id, position: p.position })));
    const pw = pj.worst;
    rows.push({ id: 'jump.props', bar: `no object changes its velocity by more than ${SMOOTH_LIMITS.jump} m/s between two frames (a snap)`, value: pw ? `worst ${pw.change.toFixed(2)} m/s at ${pw.t.toFixed(2)} s, ${pw.joint}; ${pj.over} frames over` : 'no object', pass: pj.over === 0, ...(pj.over ? { fix: `${pw!.joint} jumps at ${pw!.t.toFixed(2)} s: the hand is moved off it after the grip (a clearing out of the body or a support); give the hand room (move the object or the performer) or a longer attack` } : {}) });
  }

  // Arms: nothing through the body or a prop, every joint in a human range.
  for (const t of built.take.tracks) {
    const r = t.arms;
    if (!r) continue;
    const A = ARM_LIMITS;
    const at = (w: { t: number; where: string }): string => `at ${w.t.toFixed(2)} s, ${w.where}`;
    const cm = (v: number): string => `${(Math.max(0, v) * 100).toFixed(1)} cm`;
    const arm = (id: string, bar: string, value: string, over: number, fix: string): void => {
      rows.push({ id: `arms.${id}.${t.spec.id}`, bar, value: `${value}; ${over} of ${r.frames} frames over`, pass: over === 0, ...(over ? { fix } : {}) });
    };
    arm('body', `no arm or hand more than ${A.bodyDepth * 100} cm into the body or the head`, `deepest ${cm(r.bodyDepth.value)} ${at(r.bodyDepth)}`, r.over.bodyDepth, 'move the point out from the body (in front of the chest, out from the thighs), or give the hand a stopShort');
    arm('prop', `no arm or hand more than ${A.propDepth * 100} cm into an object it does not touch`, `deepest ${cm(r.propDepth.value)} ${at(r.propDepth)}`, r.over.propDepth, `the arm goes through an object (${r.propDepth.where} at ${r.propDepth.t.toFixed(2)} s): give the performer room (an arm at rest in it means they stand in it: move them about 10 cm away or turn them), raise or move the point, or reach from the open side`);
    arm('twist', `forearm twist within ${A.twist}° of neutral`, `worst ${r.twist.value.toFixed(0)}° ${at(r.twist)}`, r.over.twist, 'ask for a palm the forearm can turn to (palm up and palm down are each a quarter turn), or turn the body toward the point');
    arm('wrist', `wrist bend within ${A.wristBend}°`, `worst ${r.wristBend.value.toFixed(0)}° ${at(r.wristBend)}`, r.over.wristBend, 'the palm faces a way the wrist cannot bend: change the palm, or bring the point in front of the shoulder');
    arm('elbow', `elbow straight at most ${A.hyperextension}° past straight and at most ${A.elbowSideways}° off its hinge`, `past straight ${Math.max(0, r.hyperextension.value).toFixed(0)}° ${at(r.hyperextension)}, sideways ${r.elbowSideways.value.toFixed(0)}° ${at(r.elbowSideways)}`, r.over.hyperextension + r.over.elbowSideways, 'the elbow bends the wrong way: this is a solver fault, report it with the sheet');
    if (r.held.length) {
      arm('held', `no finger or palm more than ${A.heldDepth * 1000} mm into what the hand holds`, `deepest ${(Math.max(0, r.heldDepth.value) * 1000).toFixed(1)} mm ${at(r.heldDepth)}`, r.over.heldDepth, 'the hand sinks into what it holds: this is a solver fault (the fingers must close on its surface), report it with the sheet');
      // Carried frames: a held run without its first and last 0.4 s (the hand closing on the object where it rests, and setting it down).
      const runs: { t: number; share: number; where: string }[][] = [];
      for (const x of r.support) { const run = runs[runs.length - 1]; if (run && x.t - run[run.length - 1]!.t < 0.05) run.push(x); else runs.push([x]); }
      const carried = runs.flatMap((run) => run.filter((x) => x.t >= run[0]!.t + 0.4 && x.t <= run[run.length - 1]!.t - 0.4));
      if (carried.length) {
        const low = carried.reduce((m, x) => (x.share < m.share ? x : m));
        arm('support', `the hand holds up at least ${A.support * 100}% of the bottom of what it carries`, `least ${(low.share * 100).toFixed(0)}% at ${low.t.toFixed(2)} s, ${low.where}`, carried.filter((x) => x.share < A.support).length, 'the hand holds the object from above, and it looks stuck to the palm: take it from the side ("palm": "in", the grip at its middle) and carry it on the palm ("palm": "up")');
        await writeFile(join(dir, `support.${t.spec.id}.json`), `${JSON.stringify(carried.map((x) => ({ t: x.t, share: Math.round(x.share * 1000) / 1000 })))}\n`);
      }
      await writeFile(join(dir, `held-depth.${t.spec.id}.json`), `${JSON.stringify(r.held.map((h) => ({ t: h.t, mm: Math.round(h.depth * 10000) / 10, where: h.where })))}\n`);
    }
  }

  // The palm's skin on what it holds (the contact's skinGap, for a held object): a note, not a bar.
  for (const g of built.take.objects.heldGaps ?? []) await writeFile(join(dir, `held-gap.${g.side}.${g.object}.json`), `${JSON.stringify(g.byFrame ?? [])}\n`);
  for (const g of built.take.objects.heldGaps ?? []) notes.push(`held.skinGap ${g.side} on ${g.object}: worst ${(g.skinGap * 1000).toFixed(1)} mm at ${g.t.toFixed(2)} s over ${g.frames} frames`);

  // Two performers do not go into each other (B-094): skin, head, arms and what they hold.
  for (const pr of built.take.pairs) {
    const P = PAIR_LIMITS;
    const w = pr.worst;
    rows.push({ id: `bodies.${pr.a}-${pr.b}`, bar: `no part of one performer (or what they hold) more than ${P.bodyDepth * 100} cm into the other`, value: `deepest ${(w.value * 100).toFixed(1)} cm at ${w.t.toFixed(2)} s${w.where ? `, ${w.where}` : ''}; ${pr.over} of ${pr.frames} frames over`, pass: pr.over === 0, ...(pr.over ? { fix: `the two bodies go into each other (${w.where} at ${w.t.toFixed(2)} s): stand them further apart, turn one away, or shorten the step or reach toward the other` } : {}) });
    await writeFile(join(dir, `bodies.${pr.a}-${pr.b}.json`), `${JSON.stringify(pr.perFrame.map((x) => ({ t: Math.round(x.t * 1000) / 1000, cm: Math.round(x.depth * 1000) / 10, where: x.where })))}\n`);
  }

  // Eyes: each pupil shows between its lids (an eye turned past them shows only white and reads as rolled).
  for (const t of built.take.tracks) {
    const e = t.eyes;
    if (!e) continue;
    const lim = Object.entries(e.limitsDeg).map(([s, l]) => `${s} up ${l[0]}° down ${l[1]}° left ${l[2]}° right ${l[3]}°`).join('; ');
    const first = e.first ? `, first at ${e.first.t.toFixed(2)} s, ${e.first.side} eye at yaw ${e.first.yawDeg}° pitch ${e.first.pitchDeg}°` : '';
    const pass = e.out <= IRIS_OUT_MAX_FRAMES;
    rows.push({ id: `eyes.${t.spec.id}`, bar: `each pupil in view between the lids (the held lids, from in front); out on at most ${IRIS_OUT_MAX_FRAMES} frames`, value: `${e.out} of ${e.frames} frames out${first} (in view up to: ${lim || 'no eye bones'})`, pass, ...(pass ? {} : { fix: 'an eye turns past its lids: the look solve keeps the gaze in view, so something else turns the eye bones (an imported take, or an eye pose): report it with the sheet' }) });
  }

  // 4. Size per avatar file, and the Quick Look budget.
  for (const p of built.take.sheet.performers) {
    const file = await resolveAvatar(p.avatar, sheetFile, p.look);
    const bytes = (await stat(file)).size;
    rows.push({ id: `size.${p.id}`, bar: `avatar file ≤ ${mb(BAR.sizeBytes)}`, value: mb(bytes), pass: bytes <= BAR.sizeBytes, ...(bytes > BAR.sizeBytes ? { fix: 'this avatar is over the budget: use a house: avatar, which is within it' } : {}) });
  }
  const checked = validateTake(glb, { quickLook: true });
  const ql = checked.facts?.quickLook;
  rows.push({ id: 'quickLook', bar: 'fit to publish, within the Quick Look budget', value: ql ? `deformed ${ql.deformed.toExponential(2)}, rigid ${ql.rigid.toExponential(2)} point-frames` : 'unreadable', pass: checked.problems.length === 0, ...(checked.problems.length ? { fix: `${checked.problems.join('; ')} (a shorter take, or fewer performers or objects)` } : {}) });

  // 5. Against the version before.
  if (previous) {
    try {
      const diff = diffTakes(parseGlb(new Uint8Array(await readFile(join(previous, 'take.glb')))), doc);
      notes.push(`against ${basename(previous)}: ${diff.spans.length ? diff.spans.map((s) => `${s.fromSec}–${s.toSec} s changed (${s.channels} ch)`).join(', ') : 'no difference'}`);
    } catch { /* the previous version did not build */ }
  }
  console.log(summarize(actingReport(doc, 'take.glb')).split('\n').map((l) => `  ${l}`).join('\n'));

  // 6. Review: the card, the face box, the reader's pack.
  const staticFailed = rows.some((r) => r.pass === false && !r.advisory);
  if (quick || staticFailed) {
    if (staticFailed && !quick) notes.push('review skipped: a bar above failed, so fix it first');
    const frames = join(dir, 'frames');
    const r = spawnSync('node', ['--conditions=development', '--import', 'tsx', fileURLToPath(new URL('./viewer-check.ts', import.meta.url)), take, '--frames', frames], { cwd: CAPTURE, encoding: 'utf8' });
    for (const m of (r.stdout ?? '').matchAll(/^phase (.+): ([\d.]+) s$/gm)) phases.push({ name: m[1]!, seconds: Number(m[2]) });
    if (r.status === 0) {
      spawnSync('node', ['packages/tooling-testing/src/preview.mjs', frames], { cwd: ROOT, encoding: 'utf8' });
      notes.push(`twelve stills: ${rel(frames)}-sheet.jpg (look at it before the full review)`);
    } else notes.push(`stills failed: ${(r.stderr || r.stdout).split('\n').slice(-3).join(' ')}`);
    rows.push({ id: 'faceBox', bar: `face ≥ ${BAR.faceBoxDevicePx} device px on the card (${PAIR_FACE_BAR_PX} px for two performers)`, value: 'not measured', pass: null, fix: 'run without --quick (the review measures it)' });
    rows.push(await storyRow(join(dir, 'review'), sheet), await visualRow(join(dir, 'review')), await readingRow(join(dir, 'review')));
  } else {
    console.log('  reviewing (real time, a few minutes)…');
    const { onScreen } = await review(take, { sheet: join(dir, 'take.beats.json'), out: join(dir, 'review'), orbit: SIDE_ORBIT });
    rows.push(...faceRows(onScreen, built.take.sheet.performers.map((p) => p.id)));
    const reviewDir = join(dir, 'review');
    spawnSync('node', ['packages/tooling-testing/src/preview.mjs', join(reviewDir, 'reader')], { cwd: ROOT, encoding: 'utf8' });
    notes.push(`watch: ${rel(join(reviewDir, 'reader', 'review.mp4'))}; card stills: ${rel(join(reviewDir, 'reader'))}/sheet-card-NN.jpg (preview with node packages/tooling-testing/src/preview.mjs <file>)`);
    await writeVisualBrief(reviewDir, built.take.tracks);
    rows.push(await storyRow(reviewDir, sheet), await visualRow(reviewDir), await readingRow(reviewDir));
  }

  notes.push(`phases: ${phaseLine(phases)}`);
  await writeFile(join(dir, 'phases.json'), `${JSON.stringify(phases, null, 2)}\n`);
  const verdict = await writeReport(dir, sheetFile, rows, notes);
  console.log(`\n${formatRows(rows)}\n`);
  for (const n of notes) console.log(`  - ${n}`);
  console.log(`\n${verdict}\n  report: ${rel(join(dir, 'report.md'))}`);
  return !verdictLine(rows).failed;
}

async function verdict(dir: string): Promise<boolean> {
  const report = JSON.parse(await readFile(join(dir, 'report.json'), 'utf8')) as { sheet: string; rows: Row[]; notes: string[] };
  // The sheet as it was built (its copy in the version), else the sheet file.
  const built = await readFile(join(dir, 'sheet.jsonc'), 'utf8').then((t) => parseSheetText(t, join(dir, 'sheet.jsonc')), () => undefined)
    ?? await readFile(report.sheet, 'utf8').then((t) => parseSheetText(t, report.sheet), () => undefined);
  // The face rows again from the review's measures, so a face bar changed since the build applies.
  const onScreen = await readFile(join(dir, 'review', 'on-screen.json'), 'utf8').then((t) => JSON.parse(t) as OnScreen, () => undefined);
  const isFace = (id: string) => /^(faceBox|still|onCard)\./.test(id);
  const kept = report.rows.filter((r) => r.id !== 'reading' && r.id !== 'story' && r.id !== 'visual' && !(onScreen && isFace(r.id)));
  const face = onScreen ? faceRows(onScreen, built?.performers.map((p) => p.id) ?? []) : [];
  const rows = [...kept, ...face, await storyRow(join(dir, 'review'), built), await visualRow(join(dir, 'review')), await readingRow(join(dir, 'review'))];
  const text = await writeReport(dir, report.sheet, rows, report.notes);
  console.log(`${formatRows(rows)}\n\n${text}`);
  return !verdictLine(rows).failed;
}

async function main(): Promise<void> {
  process.stdout.on('error', (e: NodeJS.ErrnoException) => { if (e.code === 'EPIPE') process.exit(0); throw e; });
  const args = process.argv.slice(2);
  const quick = args.includes('--quick');
  const rest = args.filter((a) => a !== '--quick');
  const usage = 'usage: make.ts new <name> | make.ts words | make.ts <sheet.jsonc> [--quick] | make.ts verdict <version dir>';
  if (rest[0] === 'words') { console.log(words()); return; }
  if (rest[0] === 'new') {
    const name = rest[1];
    if (!name || !/^[a-z0-9][a-z0-9-]*$/.test(name)) { console.error(`${usage}\n  a name is lower-case letters, digits and dashes, e.g. gardener-hello`); process.exit(2); }
    const home = join(PIECES, name);
    const file = join(home, 'sheet.jsonc');
    try { await stat(file); console.error(`${rel(file)} already exists: edit it, or pick another name`); process.exit(2); } catch { /* new */ }
    await mkdir(home, { recursive: true });
    await copyFile(STARTER, file);
    console.log(`${rel(file)}\n  edit it (every choice is listed in its comments), then: node --conditions=development --import tsx scripts/authoring/make.ts ${rel(file)}`);
    return;
  }
  if (rest[0] === 'verdict') {
    if (!rest[1]) { console.error(usage); process.exit(2); }
    process.exit((await verdict(resolve(rest[1]))) ? 0 : 1);
  }
  if (!rest[0]) { console.error(usage); process.exit(2); }
  process.exit((await make(rest[0], quick)) ? 0 : 1);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
