// EZD-1101 (phase-11 EZD-1101 "on completion a job writes the 400 px thumbnail and the 1600 px preview";
// vault/build/assumptions/EZD-1101.md Settled "Thumbnail and preview": sharp writes 400 px and 1600 px (long edge)
// JPEG copies beside the full output; originals are never changed). A smaller output is never enlarged (Open row).
import sharp from 'sharp';

export const PREVIEW_LONG_EDGE = 1600;
export const THUMB_LONG_EDGE = 400;
const QUALITY = 85;

export type RenderCopy = { bytes: Uint8Array; width: number; height: number };

async function copyAt(input: Uint8Array, longEdge: number): Promise<RenderCopy> {
  const { data, info } = await sharp(input)
    .rotate()
    .resize({ width: longEdge, height: longEdge, fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#ffffff' })
    .jpeg({ quality: QUALITY })
    .toBuffer({ resolveWithObject: true });
  return { bytes: new Uint8Array(data), width: info.width, height: info.height };
}

export async function renderCopies(
  full: Uint8Array,
): Promise<{ preview: RenderCopy; thumb: RenderCopy }> {
  const [preview, thumb] = await Promise.all([
    copyAt(full, PREVIEW_LONG_EDGE),
    copyAt(full, THUMB_LONG_EDGE),
  ]);
  return { preview, thumb };
}
