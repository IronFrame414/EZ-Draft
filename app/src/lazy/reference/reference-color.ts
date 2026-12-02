// EZD-904 (05-screens.md Q-0784 "original colors ... Colours too close to the canvas background are drawn at the nearest
// readable shade"; vault/build/assumptions/EZD-904.md Settled "Default colour and recolor"): the colour a reference
// layer draws in. The file colour (AutoCAD colour 7 as ink, load-reference.ts layerColor) or a recolour token; when
// its contrast with the canvas background is below 3:1 (WCAG 2 contrast ratio), the nearest shade of it that reaches
// 3:1: the same colour scaled toward black on a light canvas (toward white on a dark one), so its hue is kept.
import { tokenRgb, type Rgb } from '../../editor/plan/color';
import { layerColor } from './load-reference';

/** The readable contrast (S11 Q-0784 "readable"; WCAG 2 non-text contrast 3:1). */
export const REFERENCE_MIN_CONTRAST = 3;

/**
 * The recolour choices (board S11 layer swatches; existing palette tokens only): ink, slate, cobalt, red, amber,
 * green. Each draws at its readable shade like a file colour.
 */
export const RECOLOR_TOKENS = [
  '--ez-ink',
  '--ez-slate-500',
  '--ez-cobalt',
  '--ez-red',
  '--ez-amber',
  '--ez-green',
] as const;
export type RecolorToken = (typeof RECOLOR_TOKENS)[number];

const linear = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

/** WCAG 2 relative luminance of an sRGB colour (channels 0..1). */
export function luminance(c: Rgb): number {
  return 0.2126 * linear(c.r) + 0.7152 * linear(c.g) + 0.0722 * linear(c.b);
}

/** WCAG 2 contrast ratio of two colours (1 to 21). */
export function contrast(a: Rgb, b: Rgb): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** The colour itself when it reaches 3:1 on `background`; else the nearest shade of it that does. */
export function readableShade(c: Rgb, background: Rgb = tokenRgb('--ez-canvas')): Rgb {
  if (contrast(c, background) >= REFERENCE_MIN_CONTRAST) return c;
  // A light background takes a darker shade (scaled toward black), a dark one a lighter (toward white).
  const darken = luminance(background) > 0.18;
  const at = (t: number): Rgb =>
    darken
      ? { r: c.r * (1 - t), g: c.g * (1 - t), b: c.b * (1 - t) }
      : { r: c.r + (1 - c.r) * t, g: c.g + (1 - c.g) * t, b: c.b + (1 - c.b) * t };
  // The smallest step that reaches 3:1 (contrast grows with t); 30 halvings are far below one 8-bit step.
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    if (contrast(at(mid), background) >= REFERENCE_MIN_CONTRAST) hi = mid;
    else lo = mid;
  }
  return at(hi);
}

/** What a layer draws in: its recolour token, else its file colour; at its readable shade. */
export function drawnLayerColor(fileColor: string, recolor: RecolorToken | null): Rgb {
  return readableShade(recolor === null ? layerColor(fileColor) : tokenRgb(recolor));
}

/** A colour as a CSS hex (the swatch shows the drawn colour). */
export function rgbHex(c: Rgb): string {
  const h = (v: number) =>
    Math.round(Math.min(1, Math.max(0, v)) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${h(c.r)}${h(c.g)}${h(c.b)}`;
}
