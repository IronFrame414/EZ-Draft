// EZD-1106 (vault/build/assumptions/EZD-1106.md Settled "HEIC display copy": "a background job re-encodes it with
// sharp to at most 2048 px long edge"): the site photo's display copy from the browser's JPEG. sharp keeps no metadata
// (no EXIF, GPS or XMP), turns the image upright, never enlarges it, and refuses an input larger than the browser ever
// sends (a 2048 x 2048 image), so a hand-made upload cannot make the job decode a huge image.
import sharp from 'sharp';
import { SITE_PHOTO_DISPLAY_EDGE } from './paths';

export const SITE_PHOTO_MAX_INPUT_PIXELS = SITE_PHOTO_DISPLAY_EDGE * SITE_PHOTO_DISPLAY_EDGE;
const QUALITY = 85;
const JPEG_SIGNATURE = [0xff, 0xd8, 0xff];

export type DisplayCopy = { bytes: Uint8Array; width: number; height: number };

/** The display copy, or null when the bytes are not a JPEG sharp can read within the pixel limit. */
export async function sitePhotoDisplayCopy(input: Uint8Array): Promise<DisplayCopy | null> {
  if (input.length < JPEG_SIGNATURE.length || !JPEG_SIGNATURE.every((b, i) => input[i] === b)) {
    return null;
  }
  try {
    const { data, info } = await sharp(input, { limitInputPixels: SITE_PHOTO_MAX_INPUT_PIXELS })
      .rotate()
      .resize({
        width: SITE_PHOTO_DISPLAY_EDGE,
        height: SITE_PHOTO_DISPLAY_EDGE,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .flatten({ background: '#ffffff' })
      .jpeg({ quality: QUALITY })
      .toBuffer({ resolveWithObject: true });
    return { bytes: new Uint8Array(data), width: info.width, height: info.height };
  } catch {
    return null;
  }
}
