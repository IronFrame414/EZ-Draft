// EZD-813 (vault/build/assumptions/EZD-813.md Settled "The 3D viewer": "a scene in the editor's shared renderer (no new
// WebGL context)"): the detail page's one renderer, offered to the 3D viewer card. The detail canvas's renderer
// (detail-render.ts) puts its offscreen draw here while it lives; the card draws its scene through it and shows the
// pixels on a 2D canvas. No three at run time here, so the inspector can import it without three joining the page's
// first download (CLAUDE.md rule 11).
import type { Camera, Object3D } from 'three';

export type OffscreenPixels = { width: number; height: number; pixels: Uint8Array };
export type OffscreenDraw = (
  object: Object3D,
  camera: Camera,
  width: number,
  height: number,
) => OffscreenPixels | null;

let current: OffscreenDraw | null = null;
const listeners = new Set<() => void>();

/** The detail renderer's offscreen draw; null while no detail canvas has a renderer. */
export const detailOffscreen = (): OffscreenDraw | null => current;

/** Puts (or, with null, takes back) the offscreen draw; listeners hear each change. */
export function setDetailOffscreen(draw: OffscreenDraw | null): void {
  current = draw;
  for (const l of [...listeners]) l();
}

export function subscribeDetailOffscreen(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// Linear 0..255 to sRGB 0..255 (the render target holds linear colour; the screen shows sRGB).
const TO_SRGB = Uint8ClampedArray.from({ length: 256 }, (_, i) => {
  const c = i / 255;
  const s = c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
  return Math.round(s * 255);
});

/** The read pixels as image rows top first, in sRGB (what a 2D canvas's putImageData takes). */
export function toImageRows(p: OffscreenPixels): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(p.width * p.height * 4);
  const row = p.width * 4;
  for (let y = 0; y < p.height; y++) {
    const from = (p.height - 1 - y) * row;
    const to = y * row;
    for (let i = 0; i < row; i += 4) {
      out[to + i] = TO_SRGB[p.pixels[from + i]!]!;
      out[to + i + 1] = TO_SRGB[p.pixels[from + i + 1]!]!;
      out[to + i + 2] = TO_SRGB[p.pixels[from + i + 2]!]!;
      out[to + i + 3] = 255;
    }
  }
  return out;
}
