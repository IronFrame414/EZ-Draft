// EZD-3145 (2.5D build spec "Rendering pipeline > Image rules": "Quality levels: Preview (low samples, small size) and
// Final (full samples, 1920 wide or larger)"; AC-EZD-3145-1; vault/build/assumptions/EZD-3145.md): a bundle render's
// two quality levels, the one place each level's sample count and output width live. scene.json (scene.ts) is built
// from them at the press, and the renders route checks a bundle render's scene.json against its level before it is
// queued. Pure: no zod, no three, so the Render view's press and the server both read it.

export const RENDER_QUALITIES = ['preview', 'final'] as const;
export type RenderQuality = (typeof RENDER_QUALITIES)[number];

/** A level's output width in pixels (the height follows the camera's aspect) and its render sample count. */
export type QualitySettings = { readonly width: number; readonly samples: number };

export const QUALITY_SETTINGS: Readonly<Record<RenderQuality, QualitySettings>> = {
  preview: { width: 960, samples: 32 },
  final: { width: 1920, samples: 512 },
};

/** The level a bundle press starts on. */
export const DEFAULT_QUALITY: RenderQuality = 'final';

/** The tallest output side scene.json takes (scene-schema.ts SCENE_OUTPUT_MAX_PX; quality.test.ts pins the two). */
export const QUALITY_MAX_SIDE_PX = 8192;

export const isRenderQuality = (v: unknown): v is RenderQuality =>
  typeof v === 'string' && (RENDER_QUALITIES as readonly string[]).includes(v);

/**
 * scene.json's output for `quality` seen at `aspect` (width over height; 4:3 when it is not a positive number): the
 * level's width, the height that keeps the aspect (at least 1, at most QUALITY_MAX_SIDE_PX), and the level's samples.
 */
export function qualityOutput(
  quality: RenderQuality,
  aspect: number,
): { width: number; height: number; samples: number } {
  const { width, samples } = QUALITY_SETTINGS[quality];
  const a = Number.isFinite(aspect) && aspect > 0 ? aspect : 4 / 3;
  const height = Math.min(QUALITY_MAX_SIDE_PX, Math.max(1, Math.round(width / a)));
  return { width, height, samples };
}

/** Whether a scene.json's output is what `quality` asks: its width and its samples. */
export function outputMatchesQuality(
  output: { readonly width: number; readonly samples?: number | undefined },
  quality: RenderQuality,
): boolean {
  const s = QUALITY_SETTINGS[quality];
  return output.width === s.width && output.samples === s.samples;
}
