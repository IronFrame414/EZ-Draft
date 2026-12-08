// EZD-1106 (vault/build/assumptions/EZD-1106.md Settled "HEIC display copy": "re-encodes it with sharp to at most
// 2048 px long edge"): the display copy keeps the photo's shape, is at most 2048 px on its long side, is never enlarged,
// and refuses what is not a JPEG or is larger than the browser ever sends.
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { sitePhotoDisplayCopy } from './display-copy';

async function jpeg(width: number, height: number): Promise<Uint8Array> {
  const out = await sharp({ create: { width, height, channels: 3, background: '#888' } })
    .jpeg()
    .toBuffer();
  return new Uint8Array(out);
}

describe('EZD-1106 site photo display copy', () => {
  it('a 2100 x 1000 JPEG becomes 2048 x 975 (2048 / 2100 x 1000 = 975.2)', async () => {
    const copy = await sitePhotoDisplayCopy(await jpeg(2100, 1000));
    expect(copy && [copy.width, copy.height]).toEqual([2048, 975]);
    expect((await sharp(copy!.bytes).metadata()).format).toBe('jpeg');
  });

  it('a 1536 x 2048 portrait JPEG keeps its size, and a small one is not enlarged', async () => {
    const tall = await sitePhotoDisplayCopy(await jpeg(1536, 2048));
    expect(tall && [tall.width, tall.height]).toEqual([1536, 2048]);
    const small = await sitePhotoDisplayCopy(await jpeg(640, 480));
    expect(small && [small.width, small.height]).toEqual([640, 480]);
  });

  it('refuses a PNG and a JPEG over 2048 x 2048 pixels', async () => {
    const png = new Uint8Array(
      await sharp({ create: { width: 10, height: 10, channels: 3, background: '#888' } })
        .png()
        .toBuffer(),
    );
    expect(await sitePhotoDisplayCopy(png)).toBeNull();
    expect(await sitePhotoDisplayCopy(await jpeg(2100, 2100))).toBeNull();
  });
});
