// EZD-3127 (2.5D build spec "Selection types", row Product image: "Image at true size on the surface"; AC-EZD-3127-1;
// vault/build/assumptions/EZD-3127.md): how many times an image of a real width and height repeats across a surface,
// for the 3D materials (EZD-3133). Pure: no imports. All sizes are decimal inches. The counts are the plain ratios
// (120" across a 24" image is 5; 100" is 4.1666...), the repeat a texture takes, so the last copy is cut at the
// surface's edge rather than stretched.

export type RealSize = { width: number; height: number };
export type ImageRepeat = { across: number; up: number };

const positive = (n: number) => Number.isFinite(n) && n > 0;

/** The repeats of `image` across (width) and up (height) `surface`, or null when a size is not above zero. */
export function imageRepeat(surface: RealSize, image: RealSize): ImageRepeat | null {
  if (!positive(surface.width) || !positive(surface.height)) return null;
  if (!positive(image.width) || !positive(image.height)) return null;
  return { across: surface.width / image.width, up: surface.height / image.height };
}
