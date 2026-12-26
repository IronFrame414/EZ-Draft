// EZD-1001c (vault/build/assumptions/EZD-1001c.md Settled "Texture source": "images scaled to at most 1024 px on a
// coarse-pointer device"), moved here by EZD-3133 so the catalog finishes (finishes.ts) and the selection pictures
// (selection-materials.ts) share it without the selection side reaching the catalog's code. No imports.
// "Tablet" (Q-0633): lib/device/device-layout.ts COARSE_POINTER_QUERY, repeated here so this lazy chunk keeps that
// constant out of the editor's first download (11 Budgets); finishes.test.ts holds the two equal.
export const FINISH_COARSE_QUERY = '(any-pointer: coarse)';
// The longest side of a texture on a coarse-pointer device (Settled "Texture source").
export const COARSE_TEXTURE_MAX_PX = 1024;

type Sized = { width: number; height: number };

/** The size an image is drawn at: unchanged, or its longest side brought down to `max`. */
export function fitWithin(size: Sized, max: number): Sized {
  const longest = Math.max(size.width, size.height);
  if (!(longest > max)) return { width: size.width, height: size.height };
  const k = max / longest;
  return {
    width: Math.max(1, Math.round(size.width * k)),
    height: Math.max(1, Math.round(size.height * k)),
  };
}
