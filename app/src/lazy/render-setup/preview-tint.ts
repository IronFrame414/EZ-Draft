// EZD-1107 (phase-11 EZD-1107 "before Generate the After side is the shaded 3D model from the chosen angle with the
// preset's light color, or the tinted photo; no AI call and no cost"; vault/build/assumptions/EZD-1107.md Settled
// "Preview tint per style preset": "Preview-only light color in the browser: Daylight neutral white, Golden warm amber,
// Airy cool bright, Evening dim warm; never sent, no request on click"). Pure: a colour laid over the After side.
export const STYLE_PRESETS = ['Daylight', 'Golden', 'Airy', 'Evening'] as const;
export type StylePreset = (typeof STYLE_PRESETS)[number];

/** Board S08Render: Daylight is the selected tile (vault/build/assumptions/EZD-1107.md Open "Preset before Step 2"). */
export const DEFAULT_PRESET: StylePreset = 'Daylight';

export type PreviewTint = {
  /** The light's colour, laid over the image. */
  readonly color: string;
  readonly opacity: number;
  /** How it mixes with the image (CSS mix-blend-mode). */
  readonly blend: 'soft-light' | 'multiply' | 'screen';
};

// Daylight neutral white; Golden warm amber; Airy cool bright; Evening dim warm.
export const PREVIEW_TINTS: Readonly<Record<StylePreset, PreviewTint>> = {
  Daylight: { color: 'rgb(255, 255, 255)', opacity: 0.12, blend: 'soft-light' },
  Golden: { color: 'rgb(255, 176, 64)', opacity: 0.35, blend: 'soft-light' },
  Airy: { color: 'rgb(214, 232, 255)', opacity: 0.3, blend: 'screen' },
  Evening: { color: 'rgb(90, 52, 24)', opacity: 0.45, blend: 'multiply' },
};

export function previewTint(style: string | null | undefined): PreviewTint {
  return PREVIEW_TINTS[(STYLE_PRESETS as readonly string[]).includes(style ?? '') ? (style as StylePreset) : DEFAULT_PRESET];
}
