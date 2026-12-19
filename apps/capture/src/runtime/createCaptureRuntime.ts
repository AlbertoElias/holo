import { nonDominantHand, type Handedness } from '@holoim/xr-ui-core';
import { isSelfieJourney, postFlow } from '../post/postFlow';
import { ScreenInputSystem } from '@holoim/xr-ui-iwsdk';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { Vector3 } from 'three';
import { LocomotionAnimator } from '../animation/LocomotionAnimator';
import { attachLocomotion, sampleAvatarPose } from '../animation/locomotionLibrary';
import { ArmClearance } from '../animation/ArmClearance';
import { JumpArms } from '../animation/JumpArms';
import { TerrainLegSolver } from '../animation/TerrainLegSolver';
import { AvatarRig } from '../avatar/AvatarRig';
import { HouseLookController } from '../avatar/HouseLookController';
import { PhotoLookController } from '../avatar/photoLook';
import { currentHouseLook, dressHouseBase, resolveHouseLook, sameHouseLook, wantedHouseLook } from '../avatar/houseLook';
import { BodyTracking } from '../body/BodyTracking';
import { CrouchState } from '../body/crouch';
import { CameraController } from '../camera/CameraController';
import { STOCK_AVATAR_URL, loadRuntimeConfig } from '../config/runtimeConfig';
import { applyIwerMockVrPoseInput } from '../debug/iwerRuntime';
import { ChromeProbe } from '../debug/chromeProbe';
import { DiagnosticViews } from '../debug/DiagnosticViews';
import { sampleBodycam } from '../bodycam/snapshot';
import { FaceDriver } from '../face/FaceDriver';
import { faceCameraOnByDefault } from '../face/WebcamFace';
import { DesktopPointAction } from '../input/DesktopPointAction';
import { InputController } from '../input/InputController';
import { VrLocomotion } from '../input/VrLocomotion';
import { CaptureObjects } from '../objects/CaptureObjects';
import { CharacterMotor } from '../physics/CharacterMotor';
import type { CapturePlace } from '../place/CapturePlace';
import { RecordingSession } from '../recording/RecordingSession';
import { activeCamera, type CaptureContext } from '../systems/captureContext';
import { registerCaptureSystems } from '../systems';
import { samplePoseCost } from '../systems/BodyPoseSystem';
import type { CaptureUiBridge } from '../ui/captureUiBridge';
import { PointCrosshair } from '../ui/PointCrosshair';
import { UIStateStore } from '../ui/UIStateStore';
import { saveHandedness } from '@holoim/ui-dom';
import { TouchStickView } from '../ui/TouchStickView';
import { FlatHalo } from '../ui/flatHalo';
import { PhoneArChrome } from '../ui/PhoneArChrome';
import { VrChrome } from '../ui/VrChrome';
import { prefetchStats } from '../objects/objectSearch';
import { voiceLog } from '../objects/voiceInput';
import { HeadsetHolds } from '../xr/HeadsetHolds';
import { ArSpectator } from '../xr/ArSpectator';
import { HandEmbodiment } from '../xr/HandEmbodiment';
import { HeightFit } from '../xr/HeightFit';
import { ScreenHolds } from '../xr/ScreenHolds';
import { XrTracking } from '../xr/XrTracking';
import { type BodycamLogEntry, installAutomationHooks, tracesSnapshot } from './automationHooks';
import { CaptureHistory, type HistoryEntry } from './CaptureHistory';
import { createHaloActions } from './haloActions';
import type { PointHistoryEntry } from '../recording/PointSampleStore';
import { createCaptureStage, holdXrInputBetweenFrames, syncPlayerToRig } from './captureStage';
import { renderCaptureTextState } from './captureTextState';
import { FrameLoop } from './FrameLoop';
import { mountXrEntry } from './xrEntry';

export interface CaptureRuntime {
  uiBridge: CaptureUiBridge;
  // Loads the scene and avatar, then starts the frame loop.
  start(): Promise<void>;
}

/** Composition root: World, capture's services and systems, one frame loop. */
export async function createCaptureRuntime(container: HTMLElement): Promise<CaptureRuntime> {
  const config = loadRuntimeConfig();
  const stage = await createCaptureStage(container);
  const { world, scene, renderer, cameraRig } = stage;
  // World's loop ran its initial level load; capture's frame loop replaces it
  // once the avatar has loaded.
  renderer.setAnimationLoop(null);
  const xrEntry = mountXrEntry(world);

  const avatar = new AvatarRig(stage.worldGroup, renderer);
  const motor = new CharacterMotor();
  const locomotion = new VrLocomotion();
  const camera = new CameraController({
    renderer,
    xrCamera: stage.xrCamera,
    desktopCamera: stage.desktopCamera,
    cameraRig,
    avatarRig: avatar,
    embodyOffset: config.embodyOffset,
    rigYaw: () => locomotion.turnYaw
  });
  const inputParam = new URLSearchParams(window.location.search).get('input');
  const bodycamByDefault = inputParam === 'camera' || (inputParam !== 'face' && isSelfieJourney());
  if (isSelfieJourney()) camera.desktopViewMode = 'selfie';
  camera.selfieBodyFraming = bodycamByDefault;
  const tracking = new XrTracking(renderer, config.mockVrEnabledFromQuery, {
    handPitchDeg: config.handTrackPitchDeg,
    handYawDeg: config.handTrackYawDeg,
    handRollDeg: config.handTrackRollDeg,
    handInwardYawDeg: config.handTrackInwardYawDeg,
    controllerPitchDeg: config.controllerTrackPitchDeg,
    controllerYawDeg: config.controllerTrackYawDeg,
    controllerRollDeg: config.controllerTrackRollDeg
  }, bodycamByDefault);
  const ui = new UIStateStore();
  ui.setBodycamState({ enabled: bodycamByDefault, status: 'off', handsVisible: false });
  ui.setXrEntry(xrEntry.offers);
  xrEntry.onChange(() => ui.setXrEntry(xrEntry.offers));
  const touchStick = new TouchStickView(container);
  // Capture's one undo history (docs/features/archive/undo-redo.md): marks and traces join it here, objects and the tray in CaptureObjects.
  const history = new CaptureHistory();
  const pointEntries = new WeakMap<PointHistoryEntry, HistoryEntry>();
  // The Halo's actions (slice 5), one runner for every input that summons it.
  const haloActions = createHaloActions({
    ui,
    recording: { toggle: () => recording.toggle() },
    getPointSamples: () => recording.recorder.pointSamples,
    history,
    entryFor: (point) => pointEntries.get(point),
    getTimeSec: () => capture.frame.elapsedSec,
    anyTraceDrawn: () => vrChrome.liveTrace.anyDrawn()
  });
  const flatHalo = new FlatHalo((commit) => {
    if (commit.action) haloActions.run(commit.action, 'key');
  });
  const input = new InputController({
    domElement: renderer.domElement,
    isXrPresenting: () => tracking.isXrPresenting(),
    look: camera,
    onRecordToggle: () => recording.toggle(),
    onTouchStick: (stick) => touchStick.update(stick),
    halo: flatHalo,
    pickObject: (ndcX, ndcY, anywhere, far) => objects.pickAt(stage.desktopCamera, ndcX, ndcY, anywhere, far),
    isHoldingObject: () => objects.isHolding()
  });
  const setHandedness = (handedness: Handedness): void => {
    saveHandedness(handedness);
    ui.setHandedness(handedness);
  };
  const body = new BodyTracking(avatar, config.avatarForwardOffset);
  const heightFit = new HeightFit({
    ui,
    // VR, or a headset in passthrough AR (it embodies the performer as VR does); never a phone camera author.
    isRealVrPresenting: () => tracking.isXrPresenting() && xrEntry.sessionMode !== 'none' && !capture.frame.arCameraAuthor && !tracking.mock.enabled,
    isRecordingSizeLocked: () => recording.isSizeLocked
  });
  const recording = new RecordingSession({
    ui,
    renderer,
    getAvatar: () => ({ avatar: avatar.avatar, worldModel: avatar.worldModel }),
    onSizeLocked: () => heightFit.calibration.interrupt(),
    onTakeStart: () => {
      // Recording again drops a take still waiting for Post.
      postFlow.discard();
      objects.startTake();
      history.clear();
      history.capped = false;
    },
    isCameraAuthor: () => capture.frame.arCameraAuthor,
    isPlacementSettled: () => capture.ar.isSettled(),
    // A take never starts on half a look change.
    avatarSettled: () => houseLook.settled(),
    setFrame: stage.worldGroup,
    deliverTake: postFlow.deliverTake,
    getPlace: () => (place?.current ? { prepare: (path, maxSpzBytes) => place.prepareExport(path, maxSpzBytes), glbByteBudget: () => place.glbByteBudget() } : undefined)
  });
  // A mark or trace that began is a meaning entry: undone, it leaves the take as if it never happened.
  recording.recorder.pointSamples.onEntry = (point) => {
    const samples = recording.recorder.pointSamples;
    const entry: HistoryEntry = {
      kind: 'meaning',
      word: point.kind === 'hold' ? 'Mark' : 'Trace',
      undo: (at) => samples.undoEntry(point, at.timeSec),
      redo: () => samples.redoEntry(point),
      discard: () => samples.discardUndone(point)
    };
    pointEntries.set(point, entry);
    history.push(entry);
  };
  // A finished take's meaning can no longer change: its history goes when it stops.
  let lastRecordingState = ui.getState().recordingState;
  ui.subscribe((state) => {
    if (lastRecordingState === 'recording' && state.recordingState !== 'recording') {
      history.clear();
      history.capped = true;
    }
    lastRecordingState = state.recordingState;
  });
  const hands = new HandEmbodiment(tracking, avatar, () => motor.getWorld(), config);
  const objects = new CaptureObjects({
    worldGroup: stage.worldGroup,
    renderer,
    loader: stage.loader,
    avatar,
    tracking,
    ui,
    embodyOffset: config.embodyOffset,
    isTakeActive: () => ui.getState().recordingState !== 'idle',
    getHandedness: () => ui.getState().handedness,
    history
  });
  // A scanned place as the set (docs/features/splat-capture.md), behind `?placeCapture=1` until 2a and 2b are verified.
  // Its own chunk, with Spark's: a capture page without a place never loads either.
  const place: CapturePlace | null = config.placeCapture
    ? new (await import('../place/CapturePlace')).CapturePlace({ stage, avatar, motor, objects, ui, flip: config.placeFlip, isTakeBusy: () => recording.isTakeBusy() })
    : null;
  if (place) ui.setPlaceState({ enabled: true, status: 'none', name: null, message: null });
  const vrChrome = new VrChrome({
    world,
    xrCamera: stage.xrCamera,
    store: ui,
    renderer,
    scene,
    tracking,
    refitHeight: () => heightFit.requestRefit(),
    toggleRecording: () => recording.toggle(),
    setHandedness,
    ownsSelect: (source) => headsetHolds.ownsSelect(source, capture.frame.elapsedSec),
    pickObject: (url) => void objects.loadTrayUrls([url]),
    tray: objects.tray,
    removeTraySlot: (slot) => void objects.removeTraySlot(slot),
    getAvatarRoot: () => avatar.avatarRoot,
    getOpenTrace: () => recording.recorder.pointSamples.openTrace(),
    // `houseLook` is built below; these run only once Look opens.
    setLook: (next) => {
      photoLook.forget();
      houseLook.setLook(next);
    },
    pickLookPhoto: () => photoLook.pick(),
    previousLook: () => photoLook.previous(),
    withHeadShown: (draw, layer) => avatar.withFirstPersonHeadShown(draw, layer),
    headVisibleToEye: () => avatar.firstPersonHeadVisibleToEye()
  });
  // Recenter, from the AR control or the phone dock: refused while a take is starting, recording or exporting.
  const recenterAr = (): void => {
    // Only a camera author's set is placed in the room; a headset in passthrough stands on it as in VR.
    if (!capture.frame.arCameraAuthor) return;
    if (recording.isTakeBusy()) {
      ui.flashNotice('Stop recording to recenter.');
      return;
    }
    capture.ar.recenter();
  };
  const phoneChrome = new PhoneArChrome({
    world,
    store: ui,
    renderer,
    xrCamera: stage.xrCamera,
    isSettled: () => capture.ar.isSettled(),
    isTakeBusy: () => recording.isTakeBusy(),
    toggleRecording: () => recording.toggle(),
    recenter: recenterAr,
    // The session ends as Android's back ends it: a take in progress stops and exports on the session's end.
    exit: () => xrEntry.toggle('ar'),
    scene,
    setFrame: stage.worldGroup,
    // The set's own model: the objects, the avatar and the chrome are not what a placement lands on.
    setTargets: () => (avatar.worldModel ? [avatar.worldModel] : []),
    trayThumbnail: (slot) => objects.trayThumbnail(slot),
    placeFromTray: (slot, point, yaw, timeSec) => objects.placeFromTray(slot, point, yaw, timeSec),
    objects: () => objects.registry.eventObjects(),
    putBack: (object, timeSec) => objects.putBack(object, timeSec),
    removeTraySlot: (slot) => void objects.removeTraySlot(slot)
  });
  // A removal renumbers the tray: a phone tap queued for a slot number would summon its neighbour.
  objects.onTrayChanged = () => phoneChrome.trayChanged();
  const headsetHolds = new HeadsetHolds({
    tracking,
    root: vrChrome.root,
    renderer,
    getHandedness: () => ui.getState().handedness,
    // A hand grabbing, or holding the tray open, is doing that: no mark or Halo on it.
    isHandBusy: (side) => objects.grabInput.get(side).pressed || (side === nonDominantHand(ui.getState().handedness) && objects.trayGesture.isHeld()),
    onHaloAction: (action, kind, side, at, pressSec) => {
      haloActions.run(action, kind, pressSec, side);
      vrChrome.haloFeedback(side, at, kind);
    }
  });
  headsetHolds.bind();

  const capture: CaptureContext = {
    config,
    stage,
    xrEntry,
    avatar,
    motor,
    camera,
    tracking,
    input,
    point: new DesktopPointAction({
      avatar,
      desktopCamera: stage.desktopCamera,
      crosshair: new PointCrosshair(container),
      embodyOffset: config.embodyOffset,
      getPointSamples: () => recording.recorder.pointSamples,
      getHandedness: () => ui.getState().handedness
    }),
    locomotion,
    body,
    heightFit,
    crouch: new CrouchState(),
    hands,
    objects,
    face: new FaceDriver(cameraRig, (state) => ui.setFaceCamera(state), tracking.camera, (status) => ui.setBodycamState({ status })),
    animator: new LocomotionAnimator(),
    terrainLegs: new TerrainLegSolver(),
    armClearance: new ArmClearance(),
    jumpArms: new JumpArms(),
    ar: new ArSpectator(scene, renderer, stage.worldGroup, avatar, config.embodyOffset),
    ui,
    vrChrome,
    phoneChrome,
    headsetHolds,
    screenHolds: new ScreenHolds({
      samples: () => recording.cameraRecorder.pointSamples,
      isTakeOpen: () => recording.cameraRecorder.isEnabled(),
      setFrame: stage.worldGroup,
      xrCamera: () => renderer.xr.getCamera(),
      viewport: () => ({ width: window.innerWidth, height: window.innerHeight })
    }),
    recording,
    diagnostics: new DiagnosticViews({
      scene,
      renderer,
      worldGroup: stage.worldGroup,
      avatar,
      tracking,
      getLookYaw: () => camera.lookYaw,
      getBodyYaw: () => body.solver.bodyYaw,
      getHud: () => vrChrome.root
    }),
    frame: { deltaSec: 0, elapsedSec: 0, steps: 0, xrPresenting: false, arCameraAuthor: false, vrActive: false, bodyTracking: false, character: null, travelLocalYaw: null },
    clockMode: () => loop.clockMode
  };
  world.globals.capture = capture;

  let started = false;
  const holdXrInput = holdXrInputBetweenFrames(world);
  const loop = new FrameLoop({
    world,
    sampleInput: (deltaSec, timeSec) => {
      holdXrInput(deltaSec, timeSec);
      // Fingers held on the screen: under the manual clock the steps run outside XR frames, so their rays refresh here.
      const xrFrame = renderer.xr.getFrame();
      if (xrFrame) world.getSystem(ScreenInputSystem)?.refreshTouches(xrFrame);
    },
    acquire: (frame) => {
      // IWSDK's pointers live under world.player; capture moves its own rig.
      syncPlayerToRig(world, cameraRig);
      tracking.captureFloorHeadPose(frame);
      if (frame) {
        recording.recordInputFrame(frame);
        tracking.noteXrFrame(frame);
        capture.face.xrGaze.noteXrFrame(frame, renderer.xr.getReferenceSpace());
      }
    },
    present: (draw) => {
      const view = activeCamera(capture);
      if (draw) {
        renderer.render(scene, view);
        capture.diagnostics.render();
        return;
      }
      // A skipped draw still applies render()'s side effects, so world
      // matrices and the XR camera are exactly as a drawn frame leaves them.
      scene.updateMatrixWorld();
      if (renderer.xr.isPresenting && renderer.xr.cameraAutoUpdate) renderer.xr.updateCamera(view);
    },
    isStarted: () => started,
    simulationSteps: () => capture.frame.steps
  });

  const houseLook = new HouseLookController({
    loader: stage.loader, avatar, face: capture.face, armClearance: capture.armClearance, recording, ui
  });
  const photoLook = new PhotoLookController({ houseLook, recording, ui });

  const chromeProbe = new ChromeProbe();
  const onResize = (): void => camera.onResize();

  const loadAssets = async (): Promise<void> => {
    const load = (url: string): Promise<GLTF> => new Promise((resolve, reject) => stage.loader.load(url, resolve, undefined, reject));
    try {
      // Only the stock avatar carries its own clips; any other most likely needs the locomotion library: fetch it alongside.
      let library: Promise<GLTF> | undefined;
      const loadLibrary = () => (library ??= load(config.locomotionLibraryUrl));
      if (config.avatarUrl !== STOCK_AVATAR_URL) void loadLibrary().catch(() => undefined);
      const [sceneGltf, loadedAvatar] = await Promise.all([load(config.sceneUrl), load(config.avatarUrl)]);
      // The house base in a saved or linked look loads dressed in it (docs/features/your-look.md).
      let avatarGltf = loadedAvatar;
      const shipped = currentHouseLook(loadedAvatar.scene);
      if (shipped) {
        const want = resolveHouseLook(shipped, wantedHouseLook());
        if (!sameHouseLook(shipped, want)) {
          try {
            avatarGltf = await stage.loader.parseAsync(await dressHouseBase(want), '');
          } catch (error) {
            console.warn('[look] the saved look did not load; the house base loads as shipped', error);
          }
        }
      }
      avatar.applyLoadedModels(sceneGltf.scene, avatarGltf.scene, config, {
        json: avatarGltf.parser.json,
        associations: avatarGltf.parser.associations
      });
      capture.terrainLegs.attach(avatar);
      // The skin beside the hips and torso is measured in the rest pose, before any animation writes the skeleton.
      capture.armClearance.measure(avatar.avatarRoot, avatar.humanoid);
      hands.attach();
      capture.point.attach();
      objects.attach();
      // Bind pose is measured before any animation writes the skeleton.
      body.measureBindPose();
      const spawned = await motor.init(avatar);
      hands.ensureSensors();
      if (avatar.avatar) {
        await attachLocomotion({
          animator: capture.animator, avatar: avatar.avatar, ownClips: avatarGltf.animations,
          humanoid: avatar.humanoid, library: loadLibrary
        });
        capture.jumpArms.attach(avatar.avatar, avatar.humanoid, capture.animator.getLeap());
      }
      // Bound at bind pose, like the body, before any system writes the eyes.
      if (avatar.avatar && avatar.humanoid) {
        capture.face.attach(avatar.avatar, {
          head: avatar.bone('head'), leftEye: avatar.bone('leftEye'), rightEye: avatar.bone('rightEye')
        });
        avatar.humanoid.warnOnce();
        houseLook.attach();
        // On by default: a refusal or a missing camera only changes the state the settings sheet shows.
        if (faceCameraOnByDefault()) void capture.face.startCamera();
      }
      // The supplied object loads after the avatar, so its bone names never shadow the avatar's.
      if (config.objectUrl) await objects.loadUrl(config.objectUrl);
      if (config.trayUrls.length > 0) await objects.loadTrayUrls(config.trayUrls, false);
      // The scan replaces the set once the set, the avatar and the motor are up; a failure keeps the set.
      if (place && config.placeUrl) await place.load({ kind: 'url', url: config.placeUrl });
      ui.setLoadState(spawned ? 'ready' : 'warning', spawned ? null : 'Loaded with warnings: spawn/physics setup incomplete.');
      registerCaptureSystems(world);
      started = true;
    } catch (error) {
      console.error(error);
      ui.setLoadState('error', 'Failed to load scene/avatar assets.');
    }
  };

  return {
    uiBridge: {
      subscribe: (listener) => ui.subscribe(() => listener()),
      getSnapshot: () => ui.getState(),
      refitHeight: () => heightFit.requestRefit(),
      toggleRecording: () => recording.toggle(),
      halo: { subscribe: flatHalo.subscribe, getSnapshot: flatHalo.getSnapshot, layout: flatHalo.layout },
      runHaloAction: (action, kind) => {
        haloActions.run(action, kind);
      },
      loadPlaceFile: (file) => void place?.load({ kind: 'file', file }),
      loadTrayFiles: (files) => void objects.loadTrayFiles(files),
      loadTrayUrls: (urls) => void objects.loadTrayUrls(urls),
      setTrayOpen: (open) => input.setTrayOpenFromUi(open),
      summonTraySlot: (slot) => input.queueSummonSlot(slot),
      stageTraySlot: (slot, spot) => {
        if (objects.stageFromTray(slot, spot, camera.lookYaw)) ui.flashNotice('Prop staged');
      },
      stagePropUrl: (url, spot) => {
        void objects.stageUrl(url, spot, camera.lookYaw).then((staged) => {
          if (staged) ui.flashNotice('Prop staged');
        });
      },
      clearStagedProps: () => {
        const cleared = objects.clearStagedProps();
        if (cleared > 0) ui.flashNotice(cleared === 1 ? 'Prop put back' : `${cleared} props put back`);
      },
      removeTraySlot: (slot) => input.queueTrayRemove(slot),
      putBackHeld: () => input.queuePutBack(),
      toggleFaceCamera: () => capture.face.toggleCamera(),
      setBodycamEnabled: (enabled) => {
        camera.selfieBodyFraming = enabled;
        ui.setBodycamState({ enabled, handsVisible: enabled ? ui.getState().bodycam.handsVisible : false });
        capture.face.setBodycamEnabled(enabled);
      },
      triggerEmote: (emote) => capture.face.triggerEmote(emote),
      setHandedness,
      toggleXr: (mode) => {
        const entering = !world.session;
        xrEntry.toggle(mode);
        // Camera takes need the microphone, and a prompt needs this tap's user
        // activation. It is asked for after launchXR, which has already called
        // requestSession synchronously, and never awaited before it.
        if (entering && mode === 'ar') recording.holdMicForArTake();
      },
      recenterAr,
      setLook: (next) => {
        photoLook.forget();
        return houseLook.setLook(next);
      },
      pickLookPhoto: () => photoLook.pick(),
      previousLook: () => photoLook.previous(),
      setLookPanelHeight: (px) => {
        camera.lookPanelPx = px;
      }
    },
    start: async () => {
      const bodycamLog: BodycamLogEntry[] = [];
      installAutomationHooks({
        render_game_to_text: () => renderCaptureTextState(capture),
        advanceTime: (ms) => loop.advanceTime(ms),
        __setManualClock: (enabled, draw) => loop.setManualClock(enabled, draw),
        __setFrameStepping: (enabled, draw) => loop.setFrameStepping(enabled, draw),
        __setMockVrPose: (payload) => {
          applyIwerMockVrPoseInput(payload);
          const wasEnabled = tracking.mock.enabled;
          tracking.mock.apply(payload);
          // Real XR head height and the debug pose use different coordinate
          // spaces, so a baseline captured before the source switch is invalid.
          if (wasEnabled !== tracking.mock.enabled) capture.crouch.resetBaseline();
        },
        __setMockInput: (payload) => {
          input.applyMockInput(payload);
          if (payload.thumbstick) locomotion.setThumbstick(payload.thumbstick);
          if (payload.turnMode) locomotion.setTurnMode(payload.turnMode);
        },
        __respawnCharacter: () => motor.respawn(),
        __sampleHands: () => hands.sample(),
        __sampleBody: () => body.sample(cameraRig, tracking.getHeadPose()),
        __sampleArmClearance: () => ({
          widths: capture.armClearance.measured() ?? null,
          openDeg: { left: (capture.armClearance.lastOpenRad.left * 180) / Math.PI, right: (capture.armClearance.lastOpenRad.right * 180) / Math.PI }
        }),
        __samplePoseCost: (reset) => samplePoseCost(reset),
        __setBodyFaults: (faults) => body.setFaults(faults),
        __setHandOverlay: (enabled) => capture.diagnostics.setHandOverlay(enabled),
        __setHeightEvidenceView: (enabled) => capture.diagnostics.setHeightEvidenceView(enabled),
        __setSpectatorView: (mode, options) => capture.diagnostics.setSpectatorView(mode, options),
        __captureHandCalibrationPose: () => hands.captureCalibrationPose(),
        __resetHandCalibrationPose: () => hands.resetCalibrationPose(),
        __loadObjectUrl: (url) => objects.loadUrl(url),
        __sampleHouseLook: () => ({ ...houseLook.sample(), memory: { ...renderer.info.memory } }),
        __samplePhotoLook: () => photoLook.sample(),
        __setHouseLook: async (next) => {
          photoLook.forget();
          if (!houseLook.setLook(next)) return false;
          await houseLook.settled();
          return true;
        },
        __loadTrayUrls: (urls) => objects.loadTrayUrls(urls),
        __setFaceInput: (sample) => capture.face.setAutomationInput(sample),
        __sampleFace: () => capture.face.snapshot(),
        __setFaceTrackerInput: (raw) => capture.face.setTrackerInput(raw),
        __sampleHumanoid: () => avatar.humanoid?.report() ?? null,
        __poseLocomotion: (state, profile, timeSec) => capture.animator.poseForCheck(state, profile, timeSec),
        __sampleAvatarPose: () => sampleAvatarPose(avatar, capture.animator),
        __toggleFaceCamera: () => capture.face.toggleCamera(),
        __setBodycamFrame: (frame) => {
          if (!frame) tracking.camera.release();
          else if (!tracking.isXrPresenting()) tracking.camera.feed(frame);
        },
        __sampleBodycam: (includeRecorded) => sampleBodycam(capture, includeRecorded),
        __bodycamTap: (on) => capture.face.setBodycamTap(on ? (frame, info) => bodycamLog.push({ nowMs: info.nowMs, ran: info.ran, frame }) : null),
        __bodycamSteppedStart: (url) => capture.face.startStepped(url),
        __bodycamSteppedFrame: (index, fps) => capture.face.steppedFrame(index, fps),
        __drainBodycamLog: () => bodycamLog.splice(0),
        __sampleBodycamTracker: () => {
          const stats = capture.face.bodycamStats();
          return stats ? { ...stats, camera: capture.face.webcam.state, cameraDelegate: capture.face.webcam.delegate, nowMs: performance.now() } : null;
        },
        __samplePhoneChrome: () => phoneChrome.probe(),
        __phoneTraySlotPosition: (slot) => phoneChrome.traySlotPosition(slot),
        __sampleChrome: () => ({ ui: ui.getState(), vr: vrChrome.snapshot(stage.xrCamera), touch: input.touch.snapshot() }),
        __chromeTarget: (target) => vrChrome.targetPosition(target),
        __trayClosePosition: (slot) => vrChrome.trayClosePosition(slot),
        __phoneTrayClosePosition: (slot) => phoneChrome.trayClosePosition(slot),
        __sampleObjectSearch: () => ({ headset: vrChrome.findSession.getState(), voiceLog: [...voiceLog], prefetch: { ...prefetchStats } }),
        __setRetainLastTake: (retain) => recording.setRetainLastTake(retain),
        __reexportLastTake: async () => {
          const bytes = await recording.reexportLastTake();
          if (!bytes) return null;
          let binary = '';
          const view = new Uint8Array(bytes);
          for (let i = 0; i < view.length; i += 0x8000) binary += String.fromCharCode(...view.subarray(i, i + 0x8000));
          return { base64: btoa(binary), byteLength: bytes.byteLength };
        },
        __setChromeProbe: (mode) => chromeProbe.set(mode, avatar.worldModel, avatar.avatarRoot, vrChrome.root),
        __setChromeVisible: (visible) => {
          vrChrome.root.visible = visible;
        },
        __sampleHolds: () => ({
          headset: headsetHolds.snapshot(),
          holds: recording.recorder.pointSamples.holdCounts(),
          traces: tracesSnapshot(recording.recorder.pointSamples),
          liveTrace: vrChrome.liveTrace.probe(),
          simSec: capture.frame.elapsedSec,
          touch: input.touch.snapshot().hold,
          flatHalo: flatHalo.getSnapshot(),
          actions: haloActions.log,
          history: { ...history.counts(), log: history.log }
        }),
        __toggleRecording: () => recording.toggle(),
        __runHaloAction: (action, input) => haloActions.run(action, input),
        __lastPointReport: () => recording.cameraRecorder.getLastPointReport() ?? null,
        __arWorldFrame: () => stage.worldGroup.matrixWorld.toArray(),
        __samplePlace: () => place?.report() ?? null,
        __probePlaceCasts: (points) => place?.probeCasts(points) ?? [],
        __loadPlaceUrl: (url) => place?.load({ kind: 'url', url }) ?? Promise.resolve(false),
        __setPlaceGlbBudget: (bytes) => place?.setGlbByteBudget(bytes),
        __setPlaceLodBudget: (splats) => place?.setLodBudget(splats),
        __pointLanding: () => capture.point.lastLanding(),
        __projectToScreen: (point) => {
          const ndc = new Vector3(point[0], point[1], point[2]).project(stage.desktopCamera);
          if (ndc.z > 1) return null;
          const rect = renderer.domElement.getBoundingClientRect();
          return { x: rect.left + ((ndc.x + 1) / 2) * rect.width, y: rect.top + ((1 - ndc.y) / 2) * rect.height };
        }
      });
      // ?manualClock=1: never tick on real time, so a replay starts from the
      // same state on any host (see __setFrameStepping).
      if (new URLSearchParams(window.location.search).get('manualClock') === '1') loop.setManualClock(true, false);
      tracking.mountToRig(cameraRig);
      input.init();
      window.addEventListener('resize', onResize);
      recording.requestMicPermission();
      await loadAssets();
      loop.start();
    }
  };
}
