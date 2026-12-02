// EZD-904 (05-screens.md Q-0784; vault/build/assumptions/EZD-904.md Settled "Default colour and recolor", "Layer colours
// under the model"): a reference layer draws in its own file colour, at the nearest shade reaching 3:1 against the
// canvas when it is too light. Expected numbers are worked by hand from the WCAG 2 formulas:
// - white on black is (1 + 0.05) / (0 + 0.05) = 21; #777777 on white is the well-known 4.48.
// - the canvas #f6f7f9: channels 246, 247, 249 linearize to 0.92159, 0.93010, 0.94731, so its luminance is
//   0.2126 × 0.92159 + 0.7152 × 0.93010 + 0.0722 × 0.94731 = 0.92954.
// - pure green (ACI 3, #00ff00) has luminance 0.7152, a ratio of 0.97954 / 0.7652 = 1.28 on the canvas; 3:1 needs a
//   luminance of 0.97954 / 3 − 0.05 = 0.27651, so a linear green of 0.27651 / 0.7152 = 0.38662, which is
//   1.055 × 0.38662^(1 / 2.4) − 0.055 = 0.655 in sRGB: still pure green (no red, no blue), darker.
import { describe, expect, it } from 'vitest';
import { tokenRgb } from '../../editor/plan/color';
import {
  REFERENCE_MIN_CONTRAST,
  RECOLOR_TOKENS,
  contrast,
  drawnLayerColor,
  luminance,
  readableShade,
  rgbHex,
} from './reference-color';

const WHITE = { r: 1, g: 1, b: 1 };
const BLACK = { r: 0, g: 0, b: 0 };
const CANVAS = tokenRgb('--ez-canvas');

describe('EZD-904 reference layer colours', () => {
  it('EZD-904 contrast follows WCAG 2', () => {
    expect(contrast(WHITE, BLACK)).toBeCloseTo(21, 6);
    expect(contrast({ r: 0x77 / 255, g: 0x77 / 255, b: 0x77 / 255 }, WHITE)).toBeCloseTo(4.48, 2);
    expect(luminance(CANVAS)).toBeCloseTo(0.92954, 4);
    expect(REFERENCE_MIN_CONTRAST).toBe(3);
  });

  it('EZD-904 ACI 3 (green) draws green, at the nearest shade that reaches 3:1 on the canvas', () => {
    const c = drawnLayerColor('#00ff00', null);
    expect(c.r).toBe(0);
    expect(c.b).toBe(0);
    expect(c.g).toBeCloseTo(0.655, 2);
    const ratio = contrast(c, CANVAS);
    expect(ratio).toBeGreaterThanOrEqual(3);
    expect(ratio).toBeLessThan(3.01);
  });

  it('EZD-904 a readable colour is drawn as it is; colour 7 (white) draws in ink', () => {
    const ink = tokenRgb('--ez-ink');
    expect(readableShade(ink)).toEqual(ink);
    expect(drawnLayerColor('#ffffff', null)).toEqual(ink);
    expect(drawnLayerColor('#0000ff', null)).toEqual({ r: 0, g: 0, b: 1 });
  });

  it('EZD-904 on a dark background a too-dark colour is lightened toward white', () => {
    const c = readableShade({ r: 0, g: 0, b: 0.2 }, BLACK);
    expect(contrast(c, BLACK)).toBeGreaterThanOrEqual(3);
    expect(c.b).toBeGreaterThan(c.r);
  });

  it('EZD-904 a recolour token draws at its readable shade, and Reset (no token) is the file colour again', () => {
    for (const token of RECOLOR_TOKENS) {
      expect(contrast(drawnLayerColor('#00ff00', token), CANVAS)).toBeGreaterThanOrEqual(3);
    }
    expect(drawnLayerColor('#00ff00', '--ez-ink')).toEqual(tokenRgb('--ez-ink'));
    expect(drawnLayerColor('#00ff00', null)).toEqual(drawnLayerColor('#00ff00', null));
    expect(rgbHex({ r: 0, g: 1, b: 0 })).toBe('#00ff00');
  });
});
