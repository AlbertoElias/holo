import { useEffect, useRef, useState, useSyncExternalStore, type MouseEvent as ReactMouseEvent } from 'react';

import { tokens } from '@holoim/design-tokens';
import { Chip, ChoiceGroup, defaultHitInput, Dock, GlyphControl, GlyphSvg, Halo, HaloRing, HandednessPicker, SettingsSection, SideSheet, Type, typeRoleStyle, useHint } from '@holoim/ui-dom';
import {
  FLAT_CAPTURE_HALO_ACTIONS,
  PHONE_EDGES,
  VIEW_TARGETS,
  chromeVisible,
  createRecordingUiState,
  glyphAppearance,
  glyphDrawing,
  glyphMetrics,
  hitAreaApx,
  recordingText,
  type Control,
  type HitInput,
  type ViewTarget
} from '@holoim/xr-ui-core';

import { ObjectFinder } from './ObjectFinder';
import { DockGlyphButton, TrayRow, useAboveDock, useTrayGlyph } from './TrayRow';
import type { StageSpot, UiViewModel, XrEntryOffer } from '../types/contracts';
import type { CaptureUiBridge } from './captureUiBridge';
import { captureHelp, isTouchDevice } from './captureHelp';
import { PostPanel } from './PostPanel';
import { LookPanel } from './LookPanel';
import { LiveCueHud, SelfieCuePanel, loadSelfieCues, parseCueBeats, saveSelfieCues, type SelfieCueConfig } from './SelfieCuePanel';
import { hasSavedHouseLook } from '../avatar/houseLook';
import { isSelfieJourney } from '../post/postFlow';

// Capture on a flat screen (styleguide 1.2, 5.2, 8.5; docs/features/ui-redesign.md
// slice 4): state on the top status line, actions in the bottom dock on its
// shade, lists and settings in the side sheet. While a take runs only the
// stop control and "Recording 0:12" show.

function resolveStatusText(state: UiViewModel): string {
  if (state.loadState === 'loading') {
    return 'Loading scene...';
  }

  if (state.loadState === 'error') {
    return state.warning ?? 'Failed to load scene/avatar assets.';
  }

  if (state.loadState === 'warning') {
    return state.warning ?? 'Loaded with warnings: spawn/physics setup incomplete.';
  }

  return state.warning ?? `Loaded. ${state.controls}`;
}

/** The one notice the top status line carries, most urgent first; null when there is nothing to say. */
function resolveNotice(state: UiViewModel): string | null {
  if (state.notice) return state.notice;
  if (state.loadState === 'loading') return 'Loading the scene…';
  if (state.loadState === 'error' || state.loadState === 'warning') return state.warning ?? resolveStatusText(state);
  if (state.recordingState === 'exporting') return state.recordingMessage ?? 'Exporting…';
  if (state.recordingState === 'idle' && state.recordingMessage) return state.recordingMessage;
  if (state.object.status === 'error' && state.object.message) return state.object.message;
  if (state.tray.message) return state.tray.message;
  if (state.micPermission === 'denied') return 'No microphone: takes save without sound.';
  // Selfie mode falls back to the avatar's own face; say why, once, up top.
  const camera = isSelfieJourney() ? faceCameraProblem(state.faceCamera) : null;
  if (camera) return `${camera} The avatar keeps its own face.`;
  if (isSelfieJourney() && state.recordingState === 'idle') {
    if (state.bodycam.enabled && state.bodycam.status === 'starting') return 'Starting face & hand tracking…';
    if (state.faceCamera === 'no-face') return state.bodycam.enabled ? 'Step into view so your face and hands show.' : 'Face the camera so your expressions show.';
    if (state.faceCamera === 'tracking' && state.bodycam.enabled && state.bodycam.status === 'ready' && !state.bodycam.handsVisible) {
      return 'Step back a little so your hands are in frame.';
    }
  }
  return null;
}

function useTouchDevice(): boolean {
  const [touch, setTouch] = useState(isTouchDevice);
  useEffect(() => {
    let query: MediaQueryList;
    try {
      query = window.matchMedia('(pointer: coarse)');
    } catch {
      return undefined;
    }
    const update = (): void => setTouch(query.matches);
    query.addEventListener?.('change', update);
    return () => query.removeEventListener?.('change', update);
  }, []);
  return touch;
}

// A dock control pressed by pointer gives focus back to the scene, so Space
// (jump) or R (record) never re-presses it. Keyboard presses keep focus.
function returnFocusToScene(event: ReactMouseEvent<HTMLElement>): void {
  if (event.detail === 0) return;
  const control = (event.target as Element).closest('button');
  if (control instanceof HTMLElement) queueMicrotask(() => control.blur());
}

const visuallyHidden = {
  position: 'absolute',
  width: 1,
  height: 1,
  overflow: 'hidden',
  clip: 'rect(0 0 0 0)',
  clipPath: 'inset(50%)',
  whiteSpace: 'nowrap'
} as const;

export function CaptureOverlay({ bridge }: { bridge: CaptureUiBridge }) {
  const state = useSyncExternalStore(bridge.subscribe, bridge.getSnapshot, bridge.getSnapshot);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const touch = useTouchDevice();
  const recording = createRecordingUiState(state.recordingState, state.recordingMessage);
  const isRecording = recording.status === 'recording';
  const target = touch ? VIEW_TARGETS.phone : VIEW_TARGETS.desktop;
  // The layout and help follow the primary pointer; hit areas take a finger
  // wherever one can reach the screen, a touch laptop's too (6.1).
  const input: HitInput = touch ? 'touch' : defaultHitInput();
  const show = (control: Control): boolean => chromeVisible(control, isRecording);
  const notice = resolveNotice(state);
  const vrMode = state.mode === 'vr' || state.mode === 'mock-vr';
  const flat = !vrMode && state.mode !== 'ar';
  const [findOpen, setFindOpen] = useState(false);
  // True while the tray was opened by the dock glyph: Escape or a press elsewhere then closes it (T held opens it without this).
  const trayOpenedByUi = useRef(false);
  const aboveDock = useAboveDock(input);
  const selfie = touch && isSelfieJourney();
  const [stageSpot, setStageSpot] = useState<StageSpot>('auto');
  // In selfie mode the count waits for the camera (and body/hand models when enabled) so the avatar is live from frame one.
  const cameraStarting = state.faceCamera === 'starting' || (state.bodycam.enabled && state.bodycam.status === 'starting');
  const countdown = useCountdown(3, cameraStarting, () => bridge.toggleRecording());
  const activateSlot = (slot: number): void => {
    if (selfie) bridge.stageTraySlot(slot, stageSpot);
    else bridge.summonTraySlot(slot);
  };
  const trayGlyph = useTrayGlyph(bridge, state.tray.open, touch, trayOpenedByUi, activateSlot);
  const trayOpen = state.tray.open;

  const summonSlot = (slot: number): void => {
    activateSlot(slot);
    trayOpenedByUi.current = false;
    bridge.setTrayOpen(false);
  };
  const openFind = (): void => {
    if (document.pointerLockElement) document.exitPointerLock();
    setLookOpen(false);
    setCuesOpen(false);
    setFindOpen(true);
  };
  // Live beat, emote & teleprompter cues (docs/features/selfie-cues.md): selfie mode only.
  const [cuesOpen, setCuesOpen] = useState(false);
  const [cueConfig, setCueConfig] = useState<SelfieCueConfig>(loadSelfieCues);
  const [manualBeatIndex, setManualBeatIndex] = useState(0);
  const cueBeats = parseCueBeats(cueConfig.script);
  const cuesShown = flat && selfie && cuesOpen && state.recordingState === 'idle' && !countdown.running;
  const updateCueConfig = (next: SelfieCueConfig): void => {
    setCueConfig(next);
    saveSelfieCues(next);
  };
  const openCues = (): void => {
    if (document.pointerLockElement) document.exitPointerLock();
    setFindOpen(false);
    setLookOpen(false);
    if (trayOpen) bridge.setTrayOpen(false);
    setCuesOpen(true);
  };
  // The look panel (docs/features/your-look.md): only for the house base, only between takes.
  const [lookOpen, setLookOpen] = useState(false);
  const houseLook = state.houseLook;
  const lookShown = flat && lookOpen && houseLook !== null && state.recordingState === 'idle' && !countdown.running;
  const openLook = (): void => {
    if (document.pointerLockElement) document.exitPointerLock();
    setFindOpen(false);
    setCuesOpen(false);
    if (trayOpen) bridge.setTrayOpen(false);
    setLookOpen(true);
  };
  // The selfie journey opens it by itself the first time, before the first Record.
  const lookOffered = useRef(false);
  useEffect(() => {
    if (lookOffered.current || !selfie || !houseLook || state.loadState === 'loading' || state.loadState === 'error') return;
    lookOffered.current = true;
    if (!hasSavedHouseLook()) openLook();
  });
  useEffect(() => {
    if (trayOpen) {
      setLookOpen(false);
      setCuesOpen(false);
    }
  }, [trayOpen]);
  // A take closes it: after Stop, the slot above the dock belongs to the Post panel.
  const takeBegun = state.recordingState !== 'idle' || countdown.running;
  useEffect(() => {
    if (takeBegun) {
      setLookOpen(false);
      setCuesOpen(false);
    }
  }, [takeBegun]);
  useEffect(() => {
    if (isRecording) setManualBeatIndex(0);
  }, [isRecording]);
  const activeBeatIndex =
    cueConfig.paceSec > 0
      ? Math.max(manualBeatIndex, Math.floor(state.recordingElapsedMs / (cueConfig.paceSec * 1000)))
      : manualBeatIndex;
  useEffect(() => {
    if (!lookOpen && !cuesOpen) return undefined;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        setLookOpen(false);
        setCuesOpen(false);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [lookOpen, cuesOpen]);

  useEffect(() => {
    if (!trayOpen) trayOpenedByUi.current = false;
  }, [trayOpen]);

  useEffect(() => {
    if (!trayOpen) return undefined;
    const close = (): void => {
      if (!trayOpenedByUi.current) return;
      trayOpenedByUi.current = false;
      bridge.setTrayOpen(false);
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') close();
    };
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target;
      if (target instanceof Element && target.closest('[data-capture-tray-row], [data-testid="dock-tray"]')) return;
      close();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [trayOpen, bridge]);

  useEffect(() => {
    if (!findOpen) return undefined;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setFindOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [findOpen]);

  // Everything but stop and the running time leaves while a take runs.
  useEffect(() => {
    if (isRecording) setSettingsOpen(false);
  }, [isRecording]);

  return (
    <div data-capture-overlay="" style={{ position: 'fixed', inset: 0, pointerEvents: 'none', zIndex: 10 }}>
      <div id="status" role="status" style={visuallyHidden}>
        {resolveStatusText(state)}
      </div>

      {notice !== null && show('status') ? (
        <div
          data-capture-status-line=""
          style={{
            position: 'absolute',
            top: `max(env(safe-area-inset-top), ${glyphMetrics({ headset: false }).gapApx}px)`,
            left: 0,
            right: 0,
            display: 'flex',
            justifyContent: 'center',
            // Clear of the back-swipe edges on a phone.
            paddingInline: `max(env(safe-area-inset-left), ${PHONE_EDGES.side}px)`
          }}
        >
          <Chip target={target}>
            <Type variant="controlLabel" style={{ color: 'var(--holoim-color-text)' }}>
              {notice}
            </Type>
          </Chip>
        </div>
      ) : null}

      <Dock input={input} unfold aria-label="Capture" data-capture-dock="" onClickCapture={returnFocusToScene} style={{ pointerEvents: 'none', ...(settingsOpen ? { visibility: 'hidden' } : null) }}>
        {show('settings') ? (
          <GlyphControl
            glyph={null}
            label="Settings"
            input={input}
            aria-haspopup="dialog"
            aria-expanded={settingsOpen}
            onPress={() => setSettingsOpen((open) => !open)}
          />
        ) : null}
        <span data-capture-record="" style={{ display: 'inline-flex', alignItems: 'center', gap: glyphMetrics({ headset: false }).gapApx }}>
          <GlyphControl
            glyph="record"
            recording={isRecording}
            label={recording.actionLabel}
            input={input}
            onPress={() => {
              if (!recording.canToggle) return;
              if (countdown.running) countdown.cancel();
              else if (!isRecording && selfie && state.mode !== 'ar') countdown.start();
              else bridge.toggleRecording();
            }}
          />
          {countdown.running ? (
            <Type variant="timecode" as="span" data-capture-countdown="" aria-live="assertive">
              {countdown.held ? 'Starting camera' : countdown.value}
            </Type>
          ) : null}
          {isRecording ? (
            <Type variant="timecode" as="time" data-capture-running-time="">
              {recordingText(state.recordingElapsedMs)}
            </Type>
          ) : null}
        </span>
        {flat && show('halo') ? <DockHalo bridge={bridge} input={input} touch={touch} /> : null}
        {flat && show('tray') ? (
          <DockGlyphButton
            glyph="tray"
            label="Tray"
            hint={touch ? undefined : 'Tray · hold T'}
            testId="dock-tray"
            input={input}
            highlighted={trayOpen}
            expanded={trayOpen}
            onPress={trayGlyph.toggle}
            pointerHandlers={trayGlyph.pointerHandlers}
          />
        ) : null}
        {flat && show('putBack') && state.tray.holding && state.recordingState !== 'exporting' ? (
          <DockGlyphButton glyph="putBack" label="Put back" hint={touch ? undefined : 'Put back · Backspace'} testId="dock-put-back" input={input} onPress={() => bridge.putBackHeld()} />
        ) : null}
        {flat && show('find') ? (
          <DockGlyphButton glyph="find" label="Find" testId="dock-find" input={input} highlighted={findOpen} expanded={findOpen} onPress={() => (findOpen ? setFindOpen(false) : openFind())} />
        ) : null}
        {flat && houseLook && state.recordingState === 'idle' && !countdown.running ? (
          <GlyphControl glyph={null} label="Look" input={input} data-testid="dock-look" aria-expanded={lookShown} onPress={() => (lookShown ? setLookOpen(false) : openLook())} />
        ) : null}
        {flat && selfie && state.recordingState === 'idle' && !countdown.running ? (
          <GlyphControl glyph={null} label="Cues" input={input} data-testid="dock-cues" aria-expanded={cuesShown} onPress={() => (cuesShown ? setCuesOpen(false) : openCues())} />
        ) : null}
        {vrMode && show('record') && !isRecording ? (
          <GlyphControl glyph={null} label="Refit height" input={input} disabled={!state.heightFit.enabled} onPress={() => bridge.refitHeight()} />
        ) : null}
        {state.mode === 'ar' && show('exitAr') ? <GlyphControl glyph={null} label="Recenter AR" input={input} onPress={() => bridge.recenterAr()} /> : null}
        {show('exitAr') ? <XrEntryControl id="VRButton" mode="VR" offer={state.xrEntry.vr} input={input} onPress={() => bridge.toggleXr('vr')} /> : null}
        {show('exitAr') ? <XrEntryControl id="ARButton" mode="AR" offer={state.xrEntry.ar} input={input} onPress={() => bridge.toggleXr('ar')} /> : null}
      </Dock>

      <KeyHaloRing bridge={bridge} />

      {flat ? (
        <TrayRow
          tray={state.tray}
          touch={touch}
          input={input}
          armedSlot={trayGlyph.armedSlot}
          bottom={aboveDock}
          stageControls={
            selfie ? (
              <SelfieStageBar
                spot={stageSpot}
                stagedCount={state.tray.stagedCount}
                target={target}
                onSpot={setStageSpot}
                onClear={bridge.clearStagedProps}
              />
            ) : undefined
          }
          addFiles={<TrayFilesPicker bridge={bridge} tray={state.tray} input={input} />}
          onSummon={summonSlot}
          onRemove={(slot) => bridge.removeTraySlot(slot)}
        />
      ) : null}

      <PostPanel input={input} target={target} bottom={aboveDock} hidden={isRecording || findOpen || trayOpen || lookShown || cuesShown} exporting={state.recordingState === 'exporting'} />

      {lookShown && houseLook ? <LookPanel look={houseLook} photo={state.lookPhoto} input={input} target={target} bottom={aboveDock} onChange={(next) => bridge.setLook(next)} onPhoto={bridge.pickLookPhoto} onPrevious={bridge.previousLook} onHeight={bridge.setLookPanelHeight} /> : null}

      {cuesShown ? (
        <SelfieCuePanel
          config={cueConfig}
          input={input}
          target={target}
          bottom={aboveDock}
          onChange={updateCueConfig}
          onEmote={(emote) => bridge.triggerEmote(emote)}
        />
      ) : null}

      {flat && selfie && isRecording ? (
        <LiveCueHud
          beats={cueBeats}
          activeIndex={activeBeatIndex}
          target={target}
          bottom={aboveDock}
          onNextBeat={() => setManualBeatIndex((idx) => Math.min(idx + 1, Math.max(0, cueBeats.length - 1)))}
          onEmote={(emote) => bridge.triggerEmote(emote)}
        />
      ) : null}

      {flat && findOpen ? (
        <FindSheet
          input={input}
          target={target}
          bottom={aboveDock}
          raised={trayOpen}
          loading={state.tray.loading}
          selfie={selfie}
          onPick={(url) => {
            if (selfie) {
              bridge.stagePropUrl(url, stageSpot);
              setFindOpen(false);
            } else {
              bridge.loadTrayUrls([url]);
            }
          }}
        />
      ) : null}

      <div style={{ pointerEvents: 'auto' }}>
        <SideSheet open={settingsOpen && !isRecording} title="Settings" target={target} onClose={() => setSettingsOpen(false)}>
          <SettingsBody bridge={bridge} state={state} touch={touch} input={input} />
        </SideSheet>
      </div>
    </div>
  );
}

const STAGE_SPOT_OPTIONS: ReadonlyArray<{ value: StageSpot; label: string }> = [
  { value: 'auto', label: 'Auto' },
  { value: 'left', label: 'Left' },
  { value: 'right', label: 'Right' },
  { value: 'front', label: 'Front' }
];

function SelfieStageBar({
  spot,
  stagedCount,
  target,
  onSpot,
  onClear
}: {
  spot: StageSpot;
  stagedCount: number;
  target: ViewTarget;
  onSpot: (spot: StageSpot) => void;
  onClear: () => void;
}) {
  return (
    <Chip target={target} data-testid="selfie-stage-bar" role="group" aria-label="Stage spot" style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '4px 6px' }}>
      {STAGE_SPOT_OPTIONS.map((option) => {
        const active = spot === option.value;
        return (
          <button
            key={option.value}
            type="button"
            data-testid={`stage-spot-${option.value}`}
            aria-pressed={active}
            onClick={() => onSpot(option.value)}
            style={{
              minHeight: 32,
              paddingInline: 9,
              borderRadius: tokens.chip.radius - 2,
              border: `1px solid ${active ? 'var(--holoim-color-highlight)' : 'transparent'}`,
              background: active ? 'rgb(var(--holoim-color-gold-rgb) / 18%)' : 'transparent',
              color: active ? 'var(--holoim-color-highlight)' : 'var(--holoim-color-text-muted)',
              font: 'inherit',
              fontSize: 12.5,
              cursor: 'pointer',
              WebkitTapHighlightColor: 'transparent'
            }}
          >
            {option.label}
          </button>
        );
      })}
      {stagedCount > 0 ? (
        <button
          type="button"
          data-testid="clear-staged-props"
          onClick={onClear}
          style={{
            minHeight: 32,
            paddingInline: 9,
            marginLeft: 2,
            borderRadius: tokens.chip.radius - 2,
            border: '1px solid rgb(var(--holoim-color-gold-rgb) / 40%)',
            background: 'transparent',
            color: 'var(--holoim-color-text)',
            font: 'inherit',
            fontSize: 12.5,
            cursor: 'pointer',
            WebkitTapHighlightColor: 'transparent'
          }}
        >
          Clear ({stagedCount})
        </button>
      ) : null}
    </Chip>
  );
}

// Find on a flat screen: the object finder in a small sheet above the dock, so
// it stays reachable during a take, when the Settings sheet is closed.
function FindSheet({ input, target, bottom, raised, loading, selfie, onPick }: { input: HitInput; target: ViewTarget; bottom: string; raised: boolean; loading: boolean; selfie: boolean; onPick: (url: string) => void }) {
  const gap = glyphMetrics({ headset: false }).gapApx;
  return (
    <div style={{ position: 'absolute', left: 0, right: 0, bottom: raised ? `calc(${bottom} + 96px)` : bottom, display: 'flex', justifyContent: 'center', paddingInline: `max(env(safe-area-inset-left), ${PHONE_EDGES.side}px)`, pointerEvents: 'none' }}>
      <div style={{ pointerEvents: 'auto', width: 'min(100%, 28rem)', maxHeight: '60vh', overflowY: 'auto', borderRadius: tokens.chip.radius }}>
        <Chip target={target} role="dialog" aria-label="Find an object" data-testid="find-sheet" style={{ display: 'grid', gap, padding: gap * 1.5 }}>
          <ObjectFinder disabled={loading} input={input} quickPicks={selfie} stageOnPick={selfie} onPick={onPick} />
        </Chip>
      </div>
    </div>
  );
}

// The Halo on a flat screen (slice 5): press and hold its dock glyph, move
// towards a direction, let go; a flick commits without the ring drawing. Its
// ring is lifted above the dock so the south place stays on screen.
function DockHalo({ bridge, input, touch }: { bridge: CaptureUiBridge; input: HitInput; touch: boolean }) {
  const { layout } = bridge.halo;
  const hit = hitAreaApx(input, glyphMetrics({ headset: false }).iconApx);
  // The shared hover hint names the key, as on Tray; touch has no hover and no key.
  const { handlers: hintOn, hint } = useHint(touch ? undefined : 'Halo · hold B');
  return (
    <span data-capture-halo="" style={{ pointerEvents: 'auto', display: 'inline-flex' }}>
      {hint}
      <Halo
        actions={FLAT_CAPTURE_HALO_ACTIONS}
        ringLiftApx={layout.radiusApx + layout.slotApx / 2 + glyphMetrics({ headset: false }).gapApx}
        onCommit={(commit) => {
          if (commit.action) bridge.runHaloAction(commit.action, touch ? 'touch' : 'mouse');
        }}
        trigger={(view) => {
          const appearance = glyphAppearance({ hovered: view.ringDrawn }, { headset: false });
          return (
            <span
              role="img"
              aria-label="Halo: click, or hold and move to a direction"
              {...hintOn}
              style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', minWidth: hit, minHeight: hit, cursor: 'pointer' }}
            >
              <span style={{ display: 'inline-flex', width: tokens.glyph.icon, height: tokens.glyph.icon }}>
                <GlyphSvg drawing={glyphDrawing('halo')} appearance={appearance} />
              </span>
            </span>
          );
        }}
      />
    </span>
  );
}

// The ring a held B draws, where the press happened (the screen's centre under pointer lock).
function KeyHaloRing({ bridge }: { bridge: CaptureUiBridge }) {
  const view = useSyncExternalStore(bridge.halo.subscribe, bridge.halo.getSnapshot, bridge.halo.getSnapshot);
  if (!view.open || !view.ringDrawn) return null;
  return (
    <div data-capture-key-halo="" style={{ position: 'absolute', left: view.at.x, top: view.at.y, width: 0, height: 0 }}>
      <HaloRing layout={bridge.halo.layout} highlighted={view.highlighted} />
    </div>
  );
}

function XrEntryControl({ id, mode, offer, input, onPress }: { id: string; mode: 'VR' | 'AR'; offer: XrEntryOffer; input: HitInput; onPress: () => void }) {
  // An entry the browser cannot offer is left out rather than talked about (styleguide 10, principle 5).
  if (offer !== 'available' && offer !== 'active') return null;
  return <GlyphControl glyph={null} id={id} label={`${offer === 'active' ? 'Exit' : 'Enter'} ${mode}`} input={input} onPress={onPress} />;
}

function SettingsBody({ bridge, state, touch, input }: { bridge: CaptureUiBridge; state: UiViewModel; touch: boolean; input: HitInput }) {
  const desktop = state.mode === 'desktop-third' || state.mode === 'desktop-first';
  return (
    <>
      <SettingsSection title="Hand">
        <HandednessPicker value={state.handedness} onChange={(handedness) => bridge.setHandedness(handedness)} input={input} />
      </SettingsSection>

      {desktop ? (
        <>
          <SettingsSection title="Face camera">
            <ChoiceGroup
              label="Face camera"
              value={faceCameraOn(state.faceCamera) ? 'on' : 'off'}
              options={FACE_CAMERA_OPTIONS}
              input={input}
              onChange={(next) => {
                if ((next === 'on') !== faceCameraOn(state.faceCamera)) bridge.toggleFaceCamera();
              }}
            />
            {faceCameraProblem(state.faceCamera) ? (
              <Type variant="captionUnderCard" as="p" data-testid="face-camera-status" style={{ margin: 0 }}>
                {faceCameraProblem(state.faceCamera)}
              </Type>
            ) : null}
          </SettingsSection>

          <SettingsSection title="Camera tracking">
            <ChoiceGroup
              label="Camera tracking"
              value={state.bodycam.enabled ? 'body' : 'face'}
              options={CAMERA_TRACKING_OPTIONS}
              input={input}
              onChange={(next) => bridge.setBodycamEnabled(next === 'body')}
            />
            {state.bodycam.enabled && state.bodycam.status === 'unavailable' ? (
              <Type variant="captionUnderCard" as="p" data-testid="bodycam-status" style={{ margin: 0 }}>
                Hand tracking could not start; using face only.
              </Type>
            ) : null}
          </SettingsSection>
        </>
      ) : null}

      {state.place.enabled ? (
        <SettingsSection title="Place">
          <div>
            <PlacePicker bridge={bridge} place={state.place} disabled={state.recordingState !== 'idle'} input={input} />
          </div>
          {state.place.message ? (
            <Type variant="captionUnderCard" as="p" style={{ margin: 0 }}>
              {state.place.message}
            </Type>
          ) : null}
        </SettingsSection>
      ) : null}

      <details data-testid="controls-help">
        <summary style={{ ...typeRoleStyle('byline'), cursor: 'pointer', color: 'var(--holoim-color-gold)' }}>{touch ? 'Touch controls' : 'Keys'}</summary>
        <div style={{ display: 'grid', gap: glyphMetrics({ headset: false }).gapApx, paddingTop: glyphMetrics({ headset: false }).gapApx }}>
          {captureHelp(state.mode, touch).map((line) => (
            <Type key={line} variant="captionUnderCard" as="p" style={{ margin: 0 }}>
              {line}
            </Type>
          ))}
          {typeof window !== 'undefined' && window.isSecureContext === false ? (
            <Type variant="captionUnderCard" as="p" style={{ margin: 0 }}>
              VR and AR need HTTPS.
            </Type>
          ) : null}
        </div>
      </details>
    </>
  );
}

// A file input under its word: the input is the control (one tab stop, named
// for assistive tech and checks), the word its drawing, at the input's hit
// area and dimmed like a disabled glyph control.
function FilePickerWord({ label, ariaLabel, accept, multiple, disabled, input, onFiles }: { label: string; ariaLabel: string; accept: string; multiple?: boolean; disabled: boolean; input: HitInput; onFiles: (files: File[]) => void }) {
  const hit = hitAreaApx(input, 0);
  return (
    <label style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', minWidth: hit, minHeight: hit, paddingInline: glyphMetrics({ headset: false }).gapApx / 2, opacity: disabled ? tokens.glyph.idleOpacity : 1 }}>
      <Type variant="controlLabel" aria-hidden="true" style={{ color: 'var(--holoim-color-gold)', whiteSpace: 'nowrap' }}>
        {label}
      </Type>
      <input
        aria-label={ariaLabel}
        type="file"
        multiple={multiple}
        accept={accept}
        disabled={disabled}
        style={{ position: 'absolute', inset: 0, opacity: 0, cursor: disabled ? 'default' : 'pointer' }}
        onChange={(event) => {
          const files = [...(event.currentTarget.files ?? [])];
          if (files.length > 0) onFiles(files);
          event.currentTarget.value = '';
        }}
      />
    </label>
  );
}

// A scanned place (docs/features/splat-capture.md): one .spz or .ply, chosen before recording, replaces the set.
function PlacePicker({ bridge, place, disabled, input }: { bridge: CaptureUiBridge; place: UiViewModel['place']; disabled: boolean; input: HitInput }) {
  const label = place.status === 'loading' ? 'Reading the scan…' : place.status === 'ready' ? `Place: ${place.name}` : 'Choose a scan…';
  return (
    <FilePickerWord
      label={label}
      ariaLabel="Choose a scanned place (.spz, .ply)"
      accept=".spz,.ply"
      disabled={disabled || place.status === 'loading'}
      input={input}
      onFiles={(files) => bridge.loadPlaceFile(files[0]!)}
    />
  );
}

const FACE_CAMERA_OPTIONS = [
  { value: 'on', label: 'On' },
  { value: 'off', label: 'Off' }
] as const;

const CAMERA_TRACKING_OPTIONS = [
  { value: 'body', label: 'Face + hands' },
  { value: 'face', label: 'Face' }
] as const;

// A file input under a glyph: the input is the control (one tab stop, named for assistive tech), the glyph its drawing, a hint its name.
function FilePickerGlyph({ hint, ariaLabel, accept, multiple, disabled, input, onFiles }: { hint: string; ariaLabel: string; accept: string; multiple?: boolean; disabled: boolean; input: HitInput; onFiles: (files: File[]) => void }) {
  const hit = hitAreaApx(input, tokens.glyph.icon);
  const { handlers, hint: bubble } = useHint(input === 'touch' ? undefined : hint);
  const appearance = glyphAppearance({}, { headset: false });
  return (
    <label {...handlers} style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', minWidth: hit, minHeight: hit, opacity: disabled ? tokens.glyph.idleOpacity : 1 }}>
      <span style={{ display: 'inline-flex', width: tokens.glyph.icon, height: tokens.glyph.icon }}>
        <GlyphSvg drawing={glyphDrawing('upload')} appearance={appearance} />
      </span>
      <input
        aria-label={ariaLabel}
        type="file"
        multiple={multiple}
        accept={accept}
        disabled={disabled}
        style={{ position: 'absolute', inset: 0, opacity: 0, cursor: disabled ? 'default' : 'pointer' }}
        onChange={(event) => {
          const files = [...(event.currentTarget.files ?? [])];
          if (files.length > 0) onFiles(files);
          event.currentTarget.value = '';
        }}
      />
      {bubble}
    </label>
  );
}

// The prepared tray (PRD-045): up to five GLBs or images, added from the tray itself.
function TrayFilesPicker({ bridge, tray, input }: { bridge: CaptureUiBridge; tray: UiViewModel['tray']; input: HitInput }) {
  return (
    <FilePickerGlyph
      hint="Add files"
      ariaLabel="Add tray items (.glb, .png, .jpg)"
      accept=".glb,model/gltf-binary,.png,image/png,.jpg,.jpeg,image/jpeg"
      multiple
      disabled={tray.loading}
      input={input}
      onFiles={(files) => bridge.loadTrayFiles(files)}
    />
  );
}

function faceCameraOn(state: UiViewModel['faceCamera']): boolean {
  return state === 'starting' || state === 'tracking' || state === 'no-face';
}

/** Said only when the camera needs attention: on and off speak for themselves. */
function faceCameraProblem(state: UiViewModel['faceCamera']): string | null {
  switch (state) {
    case 'denied':
      return 'The camera is blocked. Allow it in the browser.';
    case 'unavailable':
      return 'No camera found.';
    default:
      return null;
  }
}

/** How long a selfie countdown waits for the face camera before counting without it. */
const CAMERA_WAIT_MS = 15_000;

/**
 * Before a selfie take, 3-2-1 in the dock beside Record: time to put the phone
 * down or step back. Record again cancels it.
 */
/**
 * 3-2-1, then `onDone`. It holds at the start while `hold` is true (the camera
 * is still starting), but never longer than `maxHoldMs`: a camera that never
 * starts (a permission prompt left open, a stuck device) must not block Record.
 */
function useCountdown(from: number, hold: boolean, onDone: () => void, maxHoldMs = CAMERA_WAIT_MS): { running: boolean; value: number; held: boolean; start: () => void; cancel: () => void } {
  const [value, setValue] = useState<number | null>(null);
  const [holdExpired, setHoldExpired] = useState(false);
  const done = useRef(onDone);
  done.current = onDone;
  const held = hold && !holdExpired;
  useEffect(() => {
    if (value === null || !held) return undefined;
    const timer = window.setTimeout(() => setHoldExpired(true), maxHoldMs);
    return () => window.clearTimeout(timer);
  }, [value === null, held, maxHoldMs]);
  useEffect(() => {
    if (value === null || held) return undefined;
    const timer = window.setTimeout(() => {
      if (value <= 1) {
        setValue(null);
        done.current();
      } else setValue(value - 1);
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [value, held]);
  const reset = (next: number | null): void => {
    setHoldExpired(false);
    setValue(next);
  };
  return { running: value !== null, value: value ?? 0, held, start: () => reset(from), cancel: () => reset(null) };
}
