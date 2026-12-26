// EZD-3138 (2.5D build spec "Flow of one render" step 2 "the camera and the output size"; "Image rules": "Final (full
// samples, 1920 wide or larger)"; vault/build/assumptions/EZD-3138.md): a bundle render's output size in pixels: the 3D
// view's aspect (4:3 without one, as Render on this device) at BUNDLE_LONG_EDGE on its long side. No three, no zod.
import { outputSize } from './device-render';

/** A bundle render's long side, in pixels. */
export const BUNDLE_LONG_EDGE = 1920;

/** The output size of a bundle render seen at `aspect` (width over height). */
export const bundleOutputSize = (aspect: number): { width: number; height: number } =>
  outputSize(aspect, BUNDLE_LONG_EDGE);
