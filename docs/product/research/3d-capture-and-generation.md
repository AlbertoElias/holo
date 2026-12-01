# 3D Object Generation & Mobile Capture Investigation

**Status:** Research & recommendation (checked 2026-12-01). Supporting note for
[phone reality capture](../concepts/phone-reality-capture.md) (IDEA-077),
[object search](../../features/object-search.md) (PRD-060), and
[splat capture](../../features/splat-capture.md). Not a committed implementation
plan.

**Layers:** Event (real and generated objects/places staged inside a take) and
View (GLB mesh rendering, Spark Gaussian splat LoD, Quick Look USDZ fallback).
Evaluated against [what a hologram is](../concepts/what-a-hologram-is.md).

---

## 1. Verdict on the 7 Investigated Tools

| Tool | Still relevant? | Category | Formats | Platform / API | Cost (checked Dec 2026) | Verdict for HoloIM |
| --- | --- | --- | --- | --- | --- | --- |
| **Polycam** | Partially | Mobile capture (LiDAR, photo, splats) | GLB, USDZ, OBJ, PLY | iOS full; Android Object Mode only (no splats/Space); no lightweight web-embed API | Free tier limited; paid subscription for exports | **Keep as optional BYO-file source only.** Android parity is weak and exports are paywalled. |
| **Scaniverse** (Niantic Spatial) | **Yes** | Mobile capture (places & objects) | **SPZ**, PLY, GLB, FBX | iOS + Android; Classic on-device splats + cloud Sites; NSDK mesh download API | **$0/mo** General plan (export SPZ/PLY/FBX/GLB; cloud credits top-up $1/1,800) | **Best free companion app for real places today.** Native `.spz` metric-scale scans already match HoloIM's `HOLOIM_place` + Spark pipeline. |
| **Luma** (3D Capture / Genie) | **No** | Former NeRF/splat capture & text-to-3D | — | Genie & Flythroughs sunset Jan 1, 2026; Android app removed; web redirects to Dream Machine | N/A | **Drop.** Luma pivoted to Dream Machine video; 3D capture is maintenance-only / sunset. |
| **RealityScan** (Epic Games) | **Yes** (companion) | Mobile photogrammetry (real objects) | **GLB** (Android), OBJ (iOS); desktop exports GLB/FBX/OBJ | iOS 16.1+ & Android ARCore (up to 300 photos, cloud processing) | Free for personal use & companies <$1M revenue | **Best free companion app for high-detail real object meshes**, when a creator is willing to walk around an object in a separate app. |
| **Hyperscape** (Meta Horizon) | **No** | Headset room capture (Quest 3/3S) | **None** (private Meta cloud only) | Quest 3/3S only (not mobile); March 2026 update removed Horizon World publishing; no SPZ/PLY/GLB export | Free (Beta) | **Drop.** Walled garden with zero file export and hours-long cloud processing. |
| **SAM 3D** (Meta: `sam-3d-objects` & `sam-3d-body`) | **Yes (high priority)** | Single-photo real object (& body) → 3D | **GLB mesh** + **PLY splat** + 3D pose/layout | Open weights (SAM License, commercial OK); hosted API on fal.ai (`fal-ai/sam-3/3d-objects`) | **$0.02 / object** on fal.ai (or self-hosted GPU) | **Best fit for in-app mobile capture of real objects.** Turns one messy phone photo + tap/text mask into a textured GLB in seconds, removing walk-around friction. |
| **SpAItial** (`spaitial.ai`: Echo-2 & Echo-3) | **Yes (watch / pro tier)** | Phone real-space reconstruction (Echo-3) & text/image → 3D world (Echo-2) | **SPZ**, SOG, PLY, textured **GLB**, simplified collision mesh, USDZ | iOS Capture app + **Developer API** (REST, free derived exports) | Echo-2: **$1.60/world** (HQ $8); Echo-3: **$9 + $0.01/frame** ($12–$59/scan) or $3/min ($9 min) in iOS app | **Strongest API-native world model**, especially Echo-3's hole-filling + collision mesh + `.spz`, but too expensive per take for casual consumer capture. Good candidate for an optional "Pro Place" backend. |

---

## 2. Better & Newer Options to Add

Splitting by job reveals much stronger options than a single-tool list,
especially for **text/image-to-3D** and **in-browser mobile capture**.

### A. Text / Image to 3D Objects (Props — API-ready GLB)

| Tool / Model | Input | Output | Latency | Cost (Dec 2026) | Why it matters for HoloIM |
| --- | --- | --- | --- | --- | --- |
| **Tripo API (v3 — H3.1 / P2.0)** | Text, image, multi-view | **GLB** default (PBR on by default), USDZ, FBX; explicit `face_limit` / low-poly | ~15–40s async + webhooks | Prepaid $0.01/credit: **$0.20–$0.30** (text), **$0.30–$0.40** (image) on H3.1; $1.10–$1.30 on P2 | **Top pick for hosted text/image-to-3D props.** Official JS/TS SDK, pay-as-you-go without a seat subscription, clean low-poly caps for mobile budgets. |
| **Microsoft TRELLIS.2-4B** | Single image | **GLB** with full PBR (including transparency & open surfaces) | ~3s (512³) to ~17s (1024³) on H100 | **MIT license** (open weights); ~$0.22/run on Replicate or self-hosted GPU | **Top open-weights pick.** Zero vendor lock-in; O-Voxel representation handles thin/open shapes (leaves, fabric, handles) well. Pair with a fast text-to-image step for text-to-3D. |
| **Meshy API (Meshy 7.1 / 6)** | Text, image, multi-image | GLB, USDZ, FBX; remesh, auto-rigging & animation | ~30–60s async + SSE/webhooks | Pro plan €19/mo+ (~$0.20–$0.30/model) | Broadest pipeline if HoloIM ever wants auto-rigged/animated props; subscription gate makes it slightly less convenient than Tripo for pay-per-use. |
| **Tencent Hunyuan3D 3.1** | Text, image, multi-view | GLB, OBJ | ~20–45s | Prepaid $15 / 1,000 credits on Tencent Cloud (+ open-weights lineage) | Strong geometry/texture alternative to Tripo/Meshy; PBR costs extra credits on hosted API. |
| **Hyper3D Rodin (Gen-2.5)** | Text, image, multi-view | GLB, USDZ, FBX | ~30–90s | $24–$30/mo+ | High-detail hero props, overkill/slower for quick mobile takes. |

### B. Mobile Capture of Real Objects & Places

| Tool / Model | Job | Input | Output | Cost | Why it matters for HoloIM |
| --- | --- | --- | --- | --- | --- |
| **SAM 3D Objects** (`fal-ai/sam-3/3d-objects`) | Real object (in-app web) | **1 phone photo** + tap/text mask | **GLB** + PLY | **$0.02/object** | Works directly from `<input type="file" capture="environment">` in mobile Safari & Chrome — no companion app required. |
| **KIRI Engine** | Real object or room (companion app) | Photos, featureless-object scan, LiDAR, 3DGS video | GLB, glTF, USDZ, PLY, OBJ | Free tier + paid Pro | Strongest cross-platform (iOS + Android) alternative to Polycam, especially for shiny/featureless objects. |
| **Apple Object Capture API** (RealityKit) | Real object (iOS native only) | Guided iPhone walk-around | USDZ / mesh | Free (Apple SDK) | Best zero-cost on-device object photogrammetry **if** HoloIM ever builds a native iOS wrapper; unavailable in mobile web browsers. |
| **Apple SHARP** (`apple/ml-sharp`) | Real place backdrop (in-app web) | **1 phone photo** | Metric-scale 3DGS `.ply` → `.spz` | Open weights (<1s on GPU) | Turns a single room photo into a metric-scale Gaussian splat in under a second. Great for quick parallax backdrops (near-view only, not 360° walk-around). |
| **World Labs Atlas** (replaces Marble, whose API sunsets Jan 8, 2027) | Imagined / photo-seeded 3D place | Text, photos, posed RGBD | **SPZ**, PLY, collider & HQ GLB | $0.50 draft / $5.00 refined (15–25 min) | High visual quality, but 15–25 min refined latency rules out live mobile capture; viable only for pre-authored sets. |

---

## 3. How They Work Together in a HoloIM Hologram

HoloIM's existing file contract already separates **places** from **objects**
for good physical and rendering reasons. Keeping that split clean lets every
tool above plug into the same single-GLB hologram format.

### Format & Contract Split

| Hologram role | Canonical representation | HoloIM contract | Why this representation | Best sources |
| --- | --- | --- | --- | --- |
| **Place** (set or site) | **Gaussian Splat (`.spz`)** | `HOLOIM_place` extension (`RecordedPlace` node: light 200k SH0 in GLB + up to 3M SH1 detail in `<id>-place.spz`), rendered via Spark LoD, clipped by cloche | Photoreal rooms/outdoors at small byte size; progressive feed paint + per-device LoD | **Scaniverse** (free real walk-around), **Apple SHARP** (1-photo quick backdrop), **SpAItial Echo-3 / Echo-2** (pro real or text/image place) |
| **Object** (prop) | **Uncompressed PBR Mesh (`.glb`)** | `HOLOIM_objects` (`RecordedObject` node, max 40 MB/object, 64 MB tray, 100 MB total hologram), Rapier collider, raycastable for pointing, converts to **Quick Look USDZ** | Props must be grabbed, staged in selfie mode, collide with physics, resolve pointing rays, and survive USDZ conversion (Quick Look ignores splats) | **Poly Haven** (free instant search), **SAM 3D Objects** (1-photo real object), **Tripo H3.1 / TRELLIS.2** (text/image-to-3D), **RealityScan / KIRI** (BYO high-detail scan) |
| **Performer** | **Avatar + motion + voice** | `HOLOIM_humanoid` + `KHR_audio` + `HOLOIM_meaning` | Embodied event at true scale | Phone selfie camera, VR/AR headset, or prompt-to-hologram |

### One Shared Pipeline in `apps/viewer-api`

`apps/capture/src/objects/suppliedObject.ts` currently rejects GLBs that use
`KHR_draco_mesh_compression`, `EXT_meshopt_compression`,
`KHR_mesh_quantization`, `KHR_texture_basisu`, or skins, and caps single
objects at 40 MB and textures at 4096 px. External generators and scanners
regularly emit compressed meshes, huge textures, off-center pivots, or
arbitrary scale.

Rather than adding per-vendor logic to `apps/capture`, route every generated
or single-photo object through one server-side **GLB normalizer** in
`apps/viewer-api` (extending the pattern already used by `apps/viewer-api/src/routes/objects.ts`
for Poly Haven packing):

```mermaid
flowchart LR
  subgraph MobileCapture["Mobile Web Capture (apps/capture)"]
    U1["1. Search library (Poly Haven)"]
    U2["2. Snap real object (1 photo)"]
    U3["3. Generate (text / ref image)"]
    U4["4. Import scan (.glb / .spz / .ply)"]
  end

  subgraph ApiPipeline["apps/viewer-api"]
    PH["Poly Haven packer (existing)"]
    SAM["SAM 3D Objects ($0.02)"]
    GEN["Tripo H3.1 ($0.20–$0.40) or TRELLIS.2"]
    NORM["GLB Normalizer: decompress, 1–2K textures, bottom-center pivot, scale, provenance"]
  end

  subgraph Hologram["Single Exported Hologram (.glb)"]
    OBJ["HOLOIM_objects (mesh props + USDZ)"]
    PLC["HOLOIM_place (SPZ splat + cloche)"]
    EVT["HOLOIM_humanoid + KHR_audio + HOLOIM_meaning"]
  end

  U1 --> PH --> NORM
  U2 --> SAM --> NORM
  U3 --> GEN --> NORM
  NORM --> OBJ
  U4 -->|".glb"| NORM
  U4 -->|".spz / .ply"| PLC
  MobileCapture --> EVT
```

**What the normalizer does (4 deterministic steps):**
1. **Unpack & strip unsupported extensions** (Draco, meshopt, quantization, KTX2, skins) so `checkSuppliedGlb` always accepts the result.
2. **Enforce mobile budgets** (decimate to ≤30k–50k tris, resize textures to 1024–2048 px) so a multi-prop take stays well under the 100 MB upload cap and converts cleanly to Quick Look USDZ.
3. **Normalize transform**: Y-up, front-facing, bottom-center at `(0, 0, 0)`, and scaled to a real-world target height (user-confirmed or category default).
4. **Stamp provenance**: write `asset.extras.holoimCredit` / provenance metadata distinguishing `library` (Poly Haven CC0), `reconstruction` (SAM 3D / RealityScan / Scaniverse), and `generated` (Tripo / TRELLIS.2 / SpAItial Echo-2), satisfying Principle 7 of [what a hologram is](../concepts/what-a-hologram-is.md).

### Recommended Mobile User Flow (Under 2 Minutes, No Mandatory Second App)

1. **Prop acquisition inside `ObjectFinder`** (building on [selfie prop staging](../../features/selfie-prop-staging.md)):
   - **Search** (existing): instant free Poly Haven props.
   - **Snap** (new, highest leverage): open phone rear camera → take 1 photo → tap object (or auto-mask) → `fal-ai/sam-3/3d-objects` ($0.02) → normalized GLB stages beside the performer in ~10s.
   - **Generate** (new): type a short prompt (or pick a reference image) → Tripo H3.1 (~$0.25) or TRELLIS.2 → normalized GLB stages in ~20–35s.
   - **Import** (existing file picker): bring in a `.glb` from RealityScan, KIRI Engine, or Polycam for hero real objects.
2. **Place acquisition** (building on [splat capture](../../features/splat-capture.md)):
   - **Today**: import a free `.spz` scan from **Scaniverse** (already supported by `packages/place` + Spark).
   - **Next (in-app)**: single-photo **Apple SHARP** backdrop (`<2s` GPU → `.spz`) for quick seated/selfie backgrounds without leaving the browser.
   - **Optional pro tier**: **SpAItial Echo-2 / Echo-3** API for full walkable generated or hole-filled real rooms (`.spz` + simplified collision mesh).
3. **Perform, point, and post**: stage props around the performer (selfie) or in the scanned room (AR/VR/desktop), speak and gesture, export one `.glb`, upload, and share.

---

## 4. Hologram Test & Key Risks

Checked against [what a hologram is](../concepts/what-a-hologram-is.md):

1. **Tied to the event, not the screen:** Yes — captured/generated objects and places are placed in 3D space at moments in the event.
2. **True scale is fact (Principle 6 — main risk):** Scaniverse, SpAItial Echo-3, and Apple SHARP output metric scale. **SAM 3D Objects, Tripo, Meshy, and TRELLIS.2 do not know true physical size.** Capture must require a quick scale confirmation (e.g., category default + pinch/slider with a live cm/m readout) and mark unmeasured scale as inferred.
3. **Recorded, inferred, and added stay distinguishable (Principle 7):** Every object and place must carry provenance (`reconstruction` vs `generated` vs `library`) in `extras` / `HOLOIM_place.provenance` so viewers can tell a scanned mug from a generated dragon.
4. **Works on a flat phone (Principle 4):** Keeping props as normalized GLBs ensures they render in the phone portal, WebXR AR, and iOS Quick Look USDZ; keeping places as two-tier SPZ ensures fast feed first-paint with graceful fallback on Quick Look.
5. **Latency & cost guardrails:** Single-photo SAM 3D ($0.02) is cheap enough for casual mobile use; text-to-3D ($0.20–$0.40) and Echo-3 ($12+) need per-user quotas or BYOK (matching the pattern in [prompt-to-hologram](../../features/prompt-to-hologram.md)).

---

## 5. Sources Checked (2026-12-01)

- **SpAItial** — [spaitial.ai](https://www.spaitial.ai/), [Exports & Coordinates](https://docs.spaitial.ai/api/exports), [Credits & Billing](https://docs.spaitial.ai/api/credits-billing)
- **Meta SAM 3D** — [github.com/facebookresearch/sam-3d-objects](https://github.com/facebookresearch/sam-3d-objects), [ai.meta.com/research/sam3d](https://ai.meta.com/research/sam3d/), [fal.ai SAM 3D Objects API & pricing](https://fal.ai/models/fal-ai/sam-3/3d-objects)
- **Scaniverse / Niantic Spatial** — [nianticspatial.com/pricing](https://www.nianticspatial.com/pricing), [Site Scans & Meshes docs](https://www.nianticspatial.com/docs/nsdk/how-to/vps/tooling/manage_test_scans/)
- **Luma AI** — [Luma 3D Capture App Store release notes](https://apps.apple.com/us/app/luma-3d-capture/id1615849914), [Radiance Fields: Luma AI status](https://radiancefields.com/platforms/luma-ai)
- **Meta Horizon Hyperscape** — [Radiance Fields: Meta Hyperscape status](https://radiancefields.com/platforms/meta), [Meta Spatial SDK Splats](https://latest.developers.meta.com/horizon/documentation/spatial-sdk/spatial-sdk-splats/)
- **Polycam / RealityScan / KIRI Engine** — [3Dmag Android & iOS scanner comparisons (Oct 2026)](https://www.3dmag.com/3d-scanners/3d-scanner-app-for-android-2/)
- **Text/Image-to-3D APIs & Open Weights** — [Sloyd 3D API comparison (Oct 2026)](https://www.sloyd.ai/blog/best-3d-model-generation-apis), [Oryn Meshy vs Tripo vs Hunyuan3D vs Rodin (Nov 2026)](https://oryn.dev/blog/meshy-vs-tripo), [microsoft/TRELLIS.2](https://github.com/microsoft/TRELLIS.2/)
- **Apple SHARP & World Labs Atlas** — [apple/ml-sharp](https://github.com/apple/ml-sharp), [World Labs Marble API deprecation](https://docs.worldlabs.ai/api), [World Labs Atlas pricing & API](https://playableworldai.com/world-labs-atlas)
