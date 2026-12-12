// EZD-2139 (Josh Q-0924, audit A20): WCAG 2 contrast ratios worked out from the token values. Reads #hex and
// oklch(L C H) — the two forms tokens.css uses — and converts oklch to sRGB with the published OKLab matrices
// (Björn Ottosson, "A perceptual color space for image processing", 2020), clipped to the sRGB gamut.

export type Rgb = readonly [number, number, number];

function hexToRgb(hex: string): Rgb {
  let h = hex.slice(1);
  if (h.length === 3) h = [...h].map((c) => c + c).join('');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as unknown as Rgb;
}

const gammaEncode = (x: number) => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055);

function oklchToRgb(l: number, c: number, hDeg: number): Rgb {
  const h = (hDeg * Math.PI) / 180;
  const a = c * Math.cos(h);
  const b = c * Math.sin(h);
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const lin = [
    4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_,
  ];
  return lin.map((x) => Math.min(1, Math.max(0, gammaEncode(x)))) as unknown as Rgb;
}

/** sRGB channels 0..1 of a token value; throws on a form it does not read. */
export function parseColor(value: string): Rgb {
  const v = value.trim();
  if (/^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(v)) return hexToRgb(v);
  const m = /^oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*\)$/.exec(v);
  if (m) return oklchToRgb(Number(m[1]), Number(m[2]), Number(m[3]));
  throw new Error(`contrast: cannot read colour ${value}`);
}

const linear = (x: number) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);

/** WCAG 2 relative luminance. */
export function luminance(value: string): number {
  const [r, g, b] = parseColor(value).map(linear) as unknown as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2 contrast ratio of two colour values, 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** WCAG 2 thresholds: 4.5:1 for reading text, 3:1 for a control's outline or track (1.4.3, 1.4.11). */
export const TEXT_MIN = 4.5;
export const CONTROL_MIN = 3;
