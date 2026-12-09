# Feature brief: a hand that holds a big object with no handle

**Lead:** not assigned  
**Status:** Proposed; in the queue; design review not done  
**Layer:** event (the authoring tool builds the recorded event; no change to the view)

## Why

A held prop must sit in the hand. Today it does that only for a thin grip. When a
prop has a grip radius of 4.8 cm or more and no handle part, the hand goes into the
prop or stays away from it. The owner saw this in the baker's loaf and in the stone:
the thumb comes out through the top of the loaf.

Two bounded rounds tried to correct it in the solver. Both failed. The owner decided
on 2026-12-09 that there is no third trial round. This brief keeps the result and the
proposed design until the feature starts.

### What works today

- **A grip radius under 4.8 cm.** The fingers close round the grip with
  `k = clamp(1 + (0.015 − radius) × 12, 0.6, 1.3)`
  (`apps/capture/scripts/authoring/lib/direct.ts:2157`). At a radius of 4.83 cm or
  more, k stays at its floor of 0.6, so the curl does not follow the prop.
- **A named handle part.** `"grip": "<part>"` puts the grip on the centre of that
  part, along its long side, with a radius of half its smaller cross-section
  (`apps/capture/scripts/authoring/lib/props.ts:195-200`). A thin handle (a mug, a
  can, a tool) gives a small radius, and the hand holds it.

Until this feature lands, a held prop needs one of these two (the
`hologram-authoring` skill says so).

## User outcome

An author gives a big object (a loaf, a stone, a box) to a hand with no handle part.
At the take and during the carry, the palm and the fingers lie on the surface of the
object. No finger shows inside it, and no gap shows between the palm and the object.

## Scope

**Included:**

1. A take goal on the surface of the object: the palm centre goes to the surface
   point that faces the shoulder (the `surfaceGrip` point), out by the skin depth. The
   goal is not the grip centre inside the body.
2. A seat of the held object after the finger fit (the `seatHeld` step from round 2):
   the object moves out of the deepest skin point, and then back toward the palm only
   as far as no skin goes in.
3. A thumb spread (abduction) axis in the hand rig. Today `applyFinger` puts spread
   only on the other fingers.
4. A palm measure that counts the base of the thumb (thenar) and the knuckle pads, not
   only the skin patch at the palm centre.

**Excluded:** a target that moves during the hold (the door handle, the goodbye arm).
A two-hand hold. A change to a pin, a bar, a wrist limit or the solver time limit. The
merge of `bug/held-fingers` or `feature/held-contact` as they are.

## Undo

None. The feature changes the agent authoring tool (`scripts/authoring/`), not the
capture app, so it adds no authoring action to the capture history.

## Acceptance criteria

- [ ] On the baker loaf take (show and offer) and on the stone take, `arms.held` is
      3 mm or less.
- [ ] On the same two takes, `held.skinGap` (the palm skin to the held object's
      surface, the same rule as the contact skin gap) is 3 mm or less over the hold.
- [ ] `jump.props` stays under its bar (2 m/s) on both takes.
- [ ] In a close pose look from two camera sides, no finger shows inside the prop.
- [ ] `solver-regression.ts` with no `--write-pins`: all 7 cases (baker, crouch-v43,
      goodbye-v35, pinch-v14, slip-sO, stone-sD, stone-sE) are at or under their pins.

## Failure cases considered

| Failure case | Prevention or evidence |
|---|---|
| The take goal is inside the prop, so the closing hand pushes the resting prop 4–10 cm before the take arrives (round 2) | The take goal is on the surface; the seat runs only from the arrival |
| With no push before arrival, the thumb is 45 mm inside the stone (round 2, v10) | The surface goal puts the palm on the surface before the hand closes |
| The base of the thumb stands about 8 mm out from the palm centre, so the palm cannot get nearer on a flat face (round 2) | A thumb spread axis, and a palm measure that counts the thenar and the knuckle pads |
| A pushed-out prop sits further out, and arm clearing stops the palm-up reach short (stone-sD, stone-sE) | The regression is the check; the seat pulls the prop back to the palm |
| A take that stops at the real surface, with no seat, gives new jump and turn failures (round 1) | Surface goal and seat together; jump.props and turn are criteria |
| No hang for a body grip makes the stone cases worse (round 1) | Do not use the no-hang rule from round 1 |
| A present piece moves | The solver regression with the pins on `main` |

## Ownership

| Role | Owner | Files or modules |
|---|---|---|
| Lead | Not assigned | Brief, integration, final handoff |
| Design reviewer | `design-reviewer` subagent | Read-only review before implementation (not done) |
| Implementer | Not assigned | `apps/capture/scripts/authoring/` (`lib/direct.ts`, `lib/props.ts`, the hand rig, `make.ts`) |
| Independent verifier | `verifier` subagent | Read-only verification; test artifacts only |

## Design decision

**Proposed:** a take goal on the surface, the seat after the finger fit, a thumb
spread axis, and a palm measure that counts the thenar and the knuckle pads. The
design review is not done.

**Alternatives tried:**

### Round 1: `bug/held-fingers`, commit 0169ecb711c6 (2026-12-01)

Changes: no hang for a prop whose grip centre is inside its body (a handle part keeps
its hang), and the thumb may open to a curl of −0.6. One more try, a take that stops
the fist at the real surface, was reverted (new jump, turn, arms.body and arms.prop
failures on the baker, and only 2 mm better).

| Row | Baker | Stone D3 |
|---|---|---|
| arms.held | 80.5 → 35.6 mm (fail) | 141.0 → 42.0 mm (fail) |

The solver regression got worse on 3 cases: goodbye-v35 (arms.body.him 33 mm, pin
29), stone-sD (smooth.me 8%, pin 19%) and stone-sE (reach.look-at-it 13 mm, jump.me
5.64 m/s, turn.me 5696°/s, arms.body.me 37 mm, arms.prop.me 22 mm, all over their
pins). Not kept.

### Round 2: `feature/held-contact`, commit 847f86411e21 (2026-12-07)

Changes: `seatHeld` after `fitGrip` (push the prop out of the deepest skin point, up
to 12 passes, then a bounded pull back toward the palm), the thumb open to −0.6, and
the new `held.skinGap` row. Built on the cuff base, avatar house:clay.

| Row | Stone v11 | Baker v3 | Bar |
|---|---|---|---|
| arms.held | 2.2 mm, pass (was 141.0) | 2.0 mm, pass (was 80.5) | 3 mm |
| held.skinGap | 51.2 mm at 4.40 s, fail | 59.3 mm at 3.20 s, fail | 3 mm |
| jump.props | 1.28 m/s, pass | 2.39 m/s at 3.00 s, fail | 2 m/s |
| grip.find / grip.take | 48.8 mm, 5.1° (was 2.1 mm) | 84.0 mm, 12.7° (was 0.3 mm) | 10 mm, 5° |

During the carry, the skin gap is about 9 mm on the stone and 2 mm or less on the
baker. The large gap is just after the take. The solver regression got worse on 4
cases: baker (grip.take 84 mm against pin 0.3; jump.props fails; arms.support.b 15%
against 25%), goodbye-v35 (grip.h-bag 9.1 mm against 0.4), stone-sD (grip.find and
reach.look-at-it fail) and stone-sE (grip.find 97.2 mm, reach.look-at-it 34 mm,
jump.props 5.41 m/s against 4.31, arms.body.me 22 mm against 20). Not kept.

### Causes

1. **The take goal is inside the prop.** The goal is the grip centre (loaf radius
   5.5 cm, stone 9 cm), inside the body of the object. When the hand closes, its skin
   goes in. A push then moves the resting prop by 48–84 mm before the take arrives.
   With no push, the hand stays inside the prop.
2. **The rig has no thumb spread axis.** Even with the thumb fully open, the base of
   the thumb stands about 8 mm out from the palm centre. On a flat face (the stone is
   30 × 11 × 25 cm), the palm-centre patch cannot get nearer.

## Open questions

- Does the surface goal fit the wrist limits on the loaf and the stone? The door try
  in the contact trial needed extend 69° against a limit of 55°.
- A palm-up support grip under the object, or a surface grip with a radius from the
  object's size? (`surfaceGrip` gave the stone a tighter, more sideways fist, and
  jump.me and arms.body.me got worse.)
- Where does the thumb spread axis come from on the house base, and does it change
  any present piece?
- Does the palm measure count the thenar and the knuckle pads as touching, or does the
  3 mm bar apply only to the palm centre?
- Does the seat run before the arrival, or only from it?

## Test plan and evidence

| Acceptance criterion | Workflow or command | Inspectable artifact/result |
|---|---|---|
| arms.held, skinGap, jump.props | `MAKE_NO_FIT=1 make.ts --quick` on copies of the stone and baker sheets | pending |
| No finger inside the prop | `pose-look.ts` at the take and during the carry | pending |
| No present piece moves | `solver-regression.ts` with no `--write-pins` | pending |
| Proof video | The baker and the stone, with a close clip at half speed | pending |

## Physical-device limits

None. The feature changes how a take is built. The takes play through the present
export and viewer, which do not change.
