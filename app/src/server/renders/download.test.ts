// EZD-1116 (AC-EZD-1116-1 "The downloaded image carries the label"; vault/build/assumptions/EZD-1116.md Settled
// "Download": "label region pixels differ from the clean output, the rest identical"; S08b Data shown "pixel size
// (2400 x 1600), render code and name (K-01, 'Kitchen from family room')"; RenderView.module.css .label 14 px inset).
import { readFileSync } from 'node:fs';
import { create } from 'fontkit';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { burnLabel, downloadFileName, LABEL_TEXT, labelLayout } from './download';

const W = 2400;
const H = 1600;

/** A clean render: a colour gradient, so every pixel differs from the white pill. */
async function cleanImage(format: 'png' | 'jpeg' | 'webp', w = W, h = H): Promise<Uint8Array> {
  const raw = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 3;
      raw[i] = (x * 7) % 200;
      raw[i + 1] = (y * 5) % 180;
      raw[i + 2] = ((x + y) * 3) % 160;
    }
  let img = sharp(raw, { raw: { width: w, height: h, channels: 3 } });
  img = format === 'png' ? img.png() : format === 'jpeg' ? img.jpeg() : img.webp();
  return new Uint8Array(await img.toBuffer());
}

async function pixels(bytes: Uint8Array): Promise<{ data: Buffer; width: number; height: number; channels: number }> {
  const { data, info } = await sharp(bytes).raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height, channels: info.channels };
}

describe('EZD-1116 AC-EZD-1116-1 the downloaded image carries the label', () => {
  it('a PNG keeps every pixel outside the label and changes the label region', async () => {
    const clean = await cleanImage('png');
    const out = await burnLabel(clean);
    expect(out.format).toBe('png');
    expect(out.ext).toBe('png');
    expect(out.contentType).toBe('image/png');
    const a = await pixels(clean);
    const b = await pixels(out.bytes);
    expect([b.width, b.height]).toEqual([W, H]);
    expect(b.channels).toBe(a.channels);
    const { x, y, width, height } = out.box;
    let inside = 0;
    let insideChanged = 0;
    let outsideChanged = 0;
    for (let py = 0; py < H; py++)
      for (let px = 0; px < W; px++) {
        const i = (py * W + px) * a.channels;
        let same = true;
        for (let c = 0; c < a.channels; c++) if (a.data[i + c] !== b.data[i + c]) same = false;
        const inBox = px >= x && px < x + width && py >= y && py < y + height;
        if (inBox) {
          inside++;
          if (!same) insideChanged++;
        } else if (!same) outsideChanged++;
      }
    expect(outsideChanged).toBe(0);
    // The pill fills its box but for the rounded corners.
    expect(insideChanged / inside).toBeGreaterThan(0.9);
  });

  it('the label sits in the bottom-left corner, 14 CSS px in, at 1 CSS px per 1000th of the width', async () => {
    // 2400 px wide: 2.4 image px per CSS px; 14 x 2.4 = 33.6, so 34 px from the left and bottom edges.
    const { box } = labelLayout(W, H);
    expect(box.x).toBe(34);
    expect(box.y + box.height).toBe(H - 34);
    // 12 CSS px text with 7 px padding above and below: taller than 26 CSS px.
    expect(box.height).toBeGreaterThan(26 * 2.4);
    // A small image keeps the on-screen size (scale never below 1).
    const small = labelLayout(800, 600).box;
    expect(small.x).toBe(14);
    expect(small.y + small.height).toBe(600 - 14);
  });

  it('JPEG and WebP outputs keep their format and size and carry the label', async () => {
    for (const format of ['jpeg', 'webp'] as const) {
      const clean = await cleanImage(format, 1200, 800);
      const out = await burnLabel(clean);
      expect(out.format).toBe(format);
      expect(out.ext).toBe(format === 'jpeg' ? 'jpg' : 'webp');
      const meta = await sharp(out.bytes).metadata();
      expect(meta.format).toBe(format);
      expect([meta.width, meta.height]).toEqual([1200, 800]);
      // The pill's middle is near white where the clean image is not.
      const a = await pixels(clean);
      const b = await pixels(out.bytes);
      // A point in the pill's left padding, at mid height (clear of the rounded corners and the text).
      const { x, y, height } = out.box;
      const px = x + 3;
      const py = y + Math.floor(height / 2);
      expect(b.data[(py * 1200 + px) * b.channels]).toBeGreaterThan(230);
      expect(a.data[(py * 1200 + px) * a.channels]).toBeLessThan(210);
    }
  });

  it('the label text is the Render view label and every character has a glyph', () => {
    expect(LABEL_TEXT).toBe('AI rendering · For illustration; drawings govern');
    const font = create(
      readFileSync(new URL('../../styles/fonts/instrument-sans-latin-500-normal.woff2', import.meta.url)),
    );
    const ids = (font.layout(LABEL_TEXT).glyphs as unknown as { id: number }[]).map((g) => g.id);
    expect(ids).not.toContain(0);
  });
});

describe('EZD-1116 download file name "{code} {name}.{ext}"', () => {
  it('shows the code as K-01 with the render name', () => {
    expect(downloadFileName('K01', 'Kitchen from family room', 'png')).toBe('K-01 Kitchen from family room.png');
  });
  it('leaves out a missing part, and names an unnamed render "render"', () => {
    expect(downloadFileName('K01', null, 'jpg')).toBe('K-01.jpg');
    expect(downloadFileName(null, 'Kitchen', 'jpg')).toBe('Kitchen.jpg');
    expect(downloadFileName(null, null, 'webp')).toBe('render.webp');
  });
  it('strips the characters a file name may not hold', () => {
    expect(downloadFileName('B01', 'Bath: "main" / hall', 'png')).toBe('B-01 Bath main hall.png');
  });
});
