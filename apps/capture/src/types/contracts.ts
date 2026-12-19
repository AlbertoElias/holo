import type { Finish, LookCard } from '@holoim/avatar-look';
import type { Handedness } from '@holoim/xr-ui-core';


export type AppMode = 'desktop-third' | 'desktop-first' | 'vr' | 'mock-vr' | 'ar';

/** `selfie`: the phone journey's view (docs/features/phone-capture.md), in front of the avatar, waist up; view only, so exports are unchanged. */
export type DesktopViewMode = 'third' | 'first' | 'selfie';
export type StageSpot = 'auto' | 'left' | 'right' | 'front';
export type SelfieEmote = 'smile' | 'wow' | 'wink' | 'thinking';
export type VrHandSide = 'left' | 'right';

export const TRACKED_HAND_JOINT_NAMES = [
  'wrist',
  'thumb-metacarpal',
  'thumb-phalanx-proximal',
  'thumb-phalanx-distal',
  'thumb-tip',
  'index-finger-metacarpal',
  'index-finger-phalanx-proximal',
  'index-finger-phalanx-intermediate',
  'index-finger-phalanx-distal',
  'index-finger-tip',
  'middle-finger-metacarpal',
  'middle-finger-phalanx-proximal',
  'middle-finger-phalanx-intermediate',
  'middle-finger-phalanx-distal',
  'middle-finger-tip',
  'ring-finger-metacarpal',
  'ring-finger-phalanx-proximal',
  'ring-finger-phalanx-intermediate',
  'ring-finger-phalanx-distal',
  'ring-finger-tip',
  'pinky-finger-metacarpal',
  'pinky-finger-phalanx-proximal',
  'pinky-finger-phalanx-intermediate',
  'pinky-finger-phalanx-distal',
  'pinky-finger-tip'
] as const;

export type TrackedHandJointName = (typeof TRACKED_HAND_JOINT_NAMES)[number];

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

export interface QuatLike {
  x: number;
  y: number;
  z: number;
  w: number;
}

export interface CharacterSnapshot {
  position: Vec3Like;
  velocityY: number;
  grounded: boolean;
  horizontalSpeed: number;
  targetHorizontalSpeed: number;
  jumpQueued: boolean;
  avatarVisualOffsetY: number;
}

export interface HandPoseSnapshot {
  poseValid: boolean;
  targetPosition: Vec3Like;
  targetQuaternion: QuatLike;
  bonePosition: Vec3Like | null;
  sensorPosition: Vec3Like | null;
  jointTrackedCount?: number;
  calibrated?: boolean;
  pinchDistanceMeters?: number | null;
  fingerTips?: {
    thumb: Vec3Like | null;
    index: Vec3Like | null;
    middle: Vec3Like | null;
    ring: Vec3Like | null;
    pinky: Vec3Like | null;
  };
  retargetDataQuality?: {
    trackedSegments: number;
    heldSegments: number;
    fallbackSegments: number;
  };
  fingerLocalQuaternions?: {
    thumb: QuatLike | null;
    index: QuatLike | null;
    middle: QuatLike | null;
  };
}

export interface UiViewModel {
  mode: AppMode;
  controls: string;
  loadState: 'loading' | 'ready' | 'warning' | 'error';
  warning: string | null;
  recordingState: 'idle' | 'recording' | 'exporting';
  recordingMessage: string | null;
  heightFit: { enabled: boolean; pending: boolean; eyeHeight: number | null };
  micPermission: 'pending' | 'granted' | 'denied';
  /** The supplied object, chosen before recording. */
  object: { status: 'none' | 'loading' | 'ready' | 'error'; name: string | null; message: string | null };
  /** A scanned place as the set (docs/features/splat-capture.md); `enabled` only with `?placeCapture=1`. */
  place: { enabled: boolean; status: 'none' | 'loading' | 'ready' | 'error'; name: string | null; message: string | null };
  /** The prepared tray (PRD-045): item names in slot order. */
  tray: TrayUiState;
  faceCamera: 'off' | 'starting' | 'tracking' | 'no-face' | 'denied' | 'unavailable';
  /** Upper-body and hand tracking from the camera (docs/features/selfie-gestures.md). */
  bodycam: { enabled: boolean; status: 'off' | 'starting' | 'ready' | 'unavailable'; handsVisible: boolean };
  /** The dominant hand, stored per device (docs/features/ui-redesign.md, Q8). */
  handedness: Handedness;
  /** Running time of the take, whole seconds as ms, on the simulation clock. */
  recordingElapsedMs: number;
  /** How long the open Ink trace has run (whole seconds as ms, simulation clock), or null while not tracing (PRD-023 v1). */
  tracingElapsedMs: number | null;
  /** What the dock's VR and AR entries offer. */
  xrEntry: { vr: XrEntryOffer; ar: XrEntryOffer };
  /** A brief word after a Halo action ("Mark undone"), on the status line; null otherwise. */
  notice: string | null;
  /**
   * The house base's look (docs/features/your-look.md), or null for any other
   * avatar. `look` and `finish` are the latest pick, shown at once; `status`
   * is `dressing` until the avatar wears it.
   */
  houseLook: HouseLookUi | null;
  /** The look step's photo choice (docs/features/directed-performance.md, slice 5b): kept apart from `houseLook`, so a change's status does not replace it. */
  lookPhoto: LookPhotoUi;
}

export interface LookPhotoUi {
  status: 'idle' | 'loading' | 'reading' | 'read' | 'refused' | 'error';
  /** The status line: the step in progress, the traits the photo set, or why it stopped. */
  message: string | null;
  /** One muted line: the traits the photo kept as they were, and why; null when none. */
  kept: string | null;
  /** True while "Previous look" can put back the look from before the photo. */
  previous: boolean;
}

export interface HouseLookUi {
  look: LookCard;
  finish: Finish;
  status: 'ready' | 'dressing' | 'error';
  message: string | null;
}

export type XrEntryOffer = 'unknown' | 'unsupported' | 'available' | 'active';

export interface BoneTransform {
  name: string;
  position: Vec3Like;
  quaternion: QuatLike;
}

export interface MorphTransform {
  path: string;
  influences: number[];
}

export interface RecordingFrame {
  timeSec: number;
  rootPosition: Vec3Like;
  rootQuaternion: QuatLike;
  bones: BoneTransform[];
  morphs: MorphTransform[];
  /** What drove each hand on this frame; absent on frames recorded without hand input (desktop, camera). */
  handSources?: Record<VrHandSide, HandPoseSource>;
}

// Tracked joints and the avatar bones at the same anatomical joints, in world
// space, for comparing how closely the avatar follows the user's hands.
// Input behind a hand pose: real XRHand joints, a controller, the
// deterministic mock payload, a camera tracker's hand (`camera-hand`, never a
// recorded `xr-hand` span), the last valid pose held through a dropout, a
// neutral pose shown before any tracking, or nothing.
export type HandPoseSource = 'xr-hand' | 'controller' | 'mock' | 'camera-hand' | 'held' | 'fallback' | 'none';

export type HandSample = {
  source: HandPoseSource;
  tracked: Partial<Record<TrackedHandJointName, [number, number, number]>>;
  avatar: Partial<Record<TrackedHandJointName, [number, number, number]>>;
  // Hand roll against the forearm about the forearm's axis, from bind (degrees):
  // the twist the wrist skin takes, for the arm checks' candy-wrapper reading.
  wristTwistDeg?: number;
};

export type Vec3Tuple = [number, number, number];

// 'hands': close-ups of both hands; 'body': a third-person view that follows
// the avatar with the tracked head path drawn over it.
export type SpectatorViewMode = 'off' | 'hands' | 'body' | 'body-fixed' | 'face';

// One frame of the VR body for fidelity checks, in world space. `trackedHead`
// is the app's own reading of the XR views (the check's ground truth comes
// from the recording itself); `rig` maps tracking space to world.
export type BodySample = {
  active: boolean;
  rig: { position: Vec3Tuple; quaternion: [number, number, number, number] };
  trackedHead: { local: Vec3Tuple; world: Vec3Tuple; worldQuaternion: [number, number, number, number] } | null;
  root: Vec3Tuple;
  bones: Partial<Record<string, Vec3Tuple>>;
  eyes: { left: Vec3Tuple; right: Vec3Tuple } | null;
  // True ground surface height and normal under each ankle and toe.
  ground: Partial<Record<'root' | 'leftAnkle' | 'rightAnkle' | 'leftToe' | 'rightToe', { y: number; normal: Vec3Tuple }>>;
  // Solver state, for diagnosis only; checks measure the bones instead.
  solver: { aligned: boolean; translating: boolean; turning: boolean; bodyYaw: number; steps: number; recordedSteps?: number; pelvisReachDrop?: number; swinging: { left: boolean; right: boolean } };
  dims: { legLength: number; ankleHeight: number; toeHeight: number; toeForward: number; eyeHeight: number; hipHeight: number; stanceWidth: number } | null;
};

export type MockVrPoseInput = {
  enabled?: boolean;
  head?: { position?: Vec3Like; quaternion?: QuatLike };
  hands?: Partial<
    Record<
      VrHandSide,
      {
        tracked?: boolean;
        position?: Vec3Like;
        quaternion?: QuatLike;
        joints?: Partial<Record<TrackedHandJointName, { tracked?: boolean; position?: Vec3Like; quaternion?: QuatLike }>>;
      }
    >
  >;
};

export type MockInputState = {
  forward?: boolean;
  back?: boolean;
  left?: boolean;
  right?: boolean;
  crouch?: boolean;
  jump?: boolean;
  // Desktop point action: hold it, steer the body yaw, and set the aim pitch.
  point?: boolean;
  lookYaw?: number;
  aimPitch?: number;
  /** VR thumbstick axes, −1..1 (`moveY` forward-positive). */
  thumbstick?: { moveX?: number; moveY?: number; turnX?: number; turnY?: number };
  turnMode?: 'snap' | 'smooth';
};

/** The tray as the dock row and the headset signifiers show it (docs/features/archive/tray-everywhere.md). */
export interface TrayUiState {
  /** Item names in slot order. */
  names: string[];
  /** Filled slots in order; slots past the last are empty. */
  slots: Array<{ slot: number; name: string; kind: 'model' | 'image'; thumbnail: string | null }>;
  loading: boolean;
  message: string | null;
  open: boolean;
  /** The summoning hand is full or reaching: a summon now does nothing. */
  blocked: boolean;
  /** Headset: the slot the summoning hand would take now, else null. */
  reachableSlot: number | null;
  /** A prop is held, so it can be put back (docs/features/archive/tray-remove.md). */
  holding: boolean;
  /** The slot a held prop would go back into now (headset, over the arc), or one a put-back just went into; else null. */
  returnSlot: number | null;
  /** Number of event props currently staged in the scene (docs/features/selfie-prop-staging.md). */
  stagedCount: number;
}
