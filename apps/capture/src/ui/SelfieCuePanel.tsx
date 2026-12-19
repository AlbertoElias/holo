import { tokens } from '@holoim/design-tokens';
import { Chip, Type } from '@holoim/ui-dom';
import { PHONE_EDGES, glyphMetrics, hitAreaApx, type HitInput, type ViewTarget } from '@holoim/xr-ui-core';

import type { SelfieEmote } from '../types/contracts';

// Live beat, emote & teleprompter cues in mobile selfie mode (docs/features/selfie-cues.md).
// Pure DOM chrome: never recorded into the exported hologram.

export type CuePaceSec = 0 | 5 | 8;

export interface SelfieCueConfig {
  /** One beat per line; blank lines are skipped during recording. */
  script: string;
  /** 0 = manual Next tap; 5 or 8 = auto-advance on recordingElapsedMs. */
  paceSec: CuePaceSec;
}

const STORAGE_KEY = 'holoim.selfieCues.v1';

export const CUE_TEMPLATES: ReadonlyArray<{ id: string; label: string; script: string }> = [
  {
    id: 'intro',
    label: 'Intro',
    script: 'Hook: Say hello & wave\nMain: Share your one big thing\nOutro: Smile & sign off'
  },
  {
    id: 'demo',
    label: 'Demo',
    script: 'Setup: Point to your prop\nShow: Walk through how it works\nWrap: Share your takeaway'
  },
  {
    id: 'story',
    label: 'Story',
    script: 'Beat 1: Set the scene\nBeat 2: The twist\nBeat 3: Punchline & smile'
  }
];

export const EMOTE_OPTIONS: ReadonlyArray<{ value: SelfieEmote; label: string }> = [
  { value: 'smile', label: 'Smile' },
  { value: 'wow', label: 'Wow' },
  { value: 'wink', label: 'Wink' },
  { value: 'thinking', label: 'Think' }
];

const PACE_OPTIONS: ReadonlyArray<{ value: CuePaceSec; label: string }> = [
  { value: 0, label: 'Manual' },
  { value: 5, label: '5s' },
  { value: 8, label: '8s' }
];

export function parseCueBeats(script: string): string[] {
  return script
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

export function loadSelfieCues(): SelfieCueConfig {
  const fallback: SelfieCueConfig = { script: CUE_TEMPLATES[0]!.script, paceSec: 0 };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<SelfieCueConfig>;
    const script = typeof parsed.script === 'string' ? parsed.script : fallback.script;
    const paceSec: CuePaceSec = parsed.paceSec === 5 || parsed.paceSec === 8 ? parsed.paceSec : 0;
    return { script, paceSec };
  } catch {
    return fallback;
  }
}

export function saveSelfieCues(config: SelfieCueConfig): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Private/sandboxed storage: keep in memory only.
  }
}

function pillStyle(active: boolean, minHeight: number) {
  return {
    minHeight,
    paddingInline: 11,
    borderRadius: tokens.chip.radius,
    border: `1px solid ${active ? 'var(--holoim-color-highlight)' : 'rgb(var(--holoim-color-gold-rgb) / 45%)'}`,
    background: active ? 'rgb(var(--holoim-color-gold-rgb) / 18%)' : 'transparent',
    color: active ? 'var(--holoim-color-highlight)' : 'var(--holoim-color-text)',
    font: 'inherit',
    fontSize: 13,
    cursor: 'pointer',
    WebkitTapHighlightColor: 'transparent'
  } as const;
}

/** Pre-record cue sheet: pick a beat template, edit teleprompter lines, set pace, and test emotes. */
export function SelfieCuePanel({
  config,
  input,
  target,
  bottom,
  onChange,
  onEmote
}: {
  config: SelfieCueConfig;
  input: HitInput;
  target: ViewTarget;
  bottom: string;
  onChange: (next: SelfieCueConfig) => void;
  onEmote: (emote: SelfieEmote) => void;
}) {
  const gap = glyphMetrics({ headset: false }).gapApx;
  const hit = input === 'touch' ? Math.max(36, Math.round(hitAreaApx(input, 0) * 0.82)) : 30;
  return (
    <div
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        bottom,
        display: 'flex',
        justifyContent: 'center',
        paddingInline: `max(env(safe-area-inset-left), ${PHONE_EDGES.side}px)`,
        pointerEvents: 'none'
      }}
    >
      <div style={{ pointerEvents: 'auto', width: 'min(100%, 28rem)', maxHeight: '60vh', overflowY: 'auto', borderRadius: tokens.chip.radius }}>
        <Chip target={target} role="dialog" aria-label="Directing cues" data-testid="selfie-cue-panel" style={{ display: 'grid', gap, padding: gap * 1.5 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
            <Type variant="controlLabel">Beats & teleprompter</Type>
            <div role="group" aria-label="Beat templates" style={{ display: 'inline-flex', gap: 6 }}>
              {CUE_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  data-testid={`cue-template-${tpl.id}`}
                  onClick={() => onChange({ ...config, script: tpl.script })}
                  style={pillStyle(config.script.trim() === tpl.script.trim(), 30)}
                >
                  {tpl.label}
                </button>
              ))}
            </div>
          </div>

          <textarea
            aria-label="Teleprompter beats (one per line)"
            data-testid="cue-script-input"
            rows={3}
            value={config.script}
            placeholder="One beat per line…"
            onChange={(event) => onChange({ ...config, script: event.currentTarget.value })}
            style={{
              width: '100%',
              boxSizing: 'border-box',
              resize: 'vertical',
              padding: 8,
              borderRadius: tokens.chip.radius / 1.5,
              border: '1px solid rgb(var(--holoim-color-text-muted-rgb) / 55%)',
              background: 'rgb(var(--holoim-color-deep-sea-rgb) / 50%)',
              color: 'var(--holoim-color-text)',
              font: 'inherit',
              fontSize: 13.5,
              lineHeight: 1.4
            }}
          />

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
            <Type variant="byline">Advance</Type>
            <div role="group" aria-label="Beat pace" style={{ display: 'inline-flex', gap: 6 }}>
              {PACE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  data-testid={`cue-pace-${opt.value}`}
                  aria-pressed={config.paceSec === opt.value}
                  onClick={() => onChange({ ...config, paceSec: opt.value })}
                  style={pillStyle(config.paceSec === opt.value, 30)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div style={{ display: 'grid', gap: 6 }}>
            <Type variant="byline">Test live emote</Type>
            <div role="group" aria-label="Test emotes" style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {EMOTE_OPTIONS.map((emote) => (
                <button
                  key={emote.value}
                  type="button"
                  data-testid={`cue-preview-emote-${emote.value}`}
                  onClick={() => onEmote(emote.value)}
                  style={pillStyle(false, hit)}
                >
                  {emote.label}
                </button>
              ))}
            </div>
          </div>
        </Chip>
      </div>
    </div>
  );
}

/** Recording-time HUD in mobile selfie mode: top teleprompter card + bottom 1-tap emote strip. */
export function LiveCueHud({
  beats,
  activeIndex,
  target,
  bottom,
  onNextBeat,
  onEmote
}: {
  beats: readonly string[];
  activeIndex: number;
  target: ViewTarget;
  bottom: string;
  onNextBeat: () => void;
  onEmote: (emote: SelfieEmote) => void;
}) {
  const clamped = beats.length > 0 ? Math.min(activeIndex, beats.length - 1) : 0;
  const current = beats[clamped] ?? null;
  const next = beats[clamped + 1] ?? null;
  return (
    <>
      {current ? (
        <div
          data-testid="live-teleprompter"
          style={{
            position: 'absolute',
            top: 'max(env(safe-area-inset-top), 14px)',
            left: 0,
            right: 0,
            display: 'flex',
            justifyContent: 'center',
            paddingInline: `max(env(safe-area-inset-left), ${PHONE_EDGES.side}px)`,
            pointerEvents: 'none'
          }}
        >
          <div style={{ pointerEvents: 'auto', maxWidth: 'min(100%, 26rem)' }}>
            <Chip target={target} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px' }}>
              <div style={{ display: 'grid', gap: 2, minWidth: 0 }}>
                <Type variant="byline" data-testid="live-beat-counter">
                  Beat {clamped + 1} / {beats.length}
                </Type>
                <Type variant="controlLabel" data-testid="live-beat-text" style={{ color: 'var(--holoim-color-highlight)' }}>
                  {current}
                </Type>
                {next ? (
                  <Type variant="byline" style={{ opacity: 0.7 }}>
                    Next: {next}
                  </Type>
                ) : null}
              </div>
              {clamped < beats.length - 1 ? (
                <button
                  type="button"
                  data-testid="live-beat-next"
                  onClick={onNextBeat}
                  style={pillStyle(true, 34)}
                >
                  Next
                </button>
              ) : null}
            </Chip>
          </div>
        </div>
      ) : null}

      <div
        data-testid="live-emote-strip"
        role="group"
        aria-label="Live emotes"
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom,
          display: 'flex',
          justifyContent: 'center',
          paddingInline: `max(env(safe-area-inset-left), ${PHONE_EDGES.side}px)`,
          pointerEvents: 'none'
        }}
      >
        <div style={{ pointerEvents: 'auto' }}>
          <Chip target={target} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 8px' }}>
            {EMOTE_OPTIONS.map((emote) => (
              <button
                key={emote.value}
                type="button"
                data-testid={`live-emote-${emote.value}`}
                onClick={() => onEmote(emote.value)}
                style={pillStyle(false, 34)}
              >
                {emote.label}
              </button>
            ))}
          </Chip>
        </div>
      </div>
    </>
  );
}
