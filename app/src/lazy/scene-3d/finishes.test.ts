// EZD-1001c (vault/build/assumptions/EZD-1001c.md Settled "Texture source": "catalog_item.texture_path, else
// thumb_path, else the generic material at the item's size; images scaled to at most 1024 px on a coarse-pointer
// device"; S07 States "Loading: ... textures after"). The catalog and the pictures are stubs (CLAUDE.md rule 5).
import { describe, expect, it, vi } from 'vitest';
import { COARSE_POINTER_QUERY } from '../../lib/device/device-layout';
import { catalogFinishes, COARSE_TEXTURE_MAX_PX, FINISH_COARSE_QUERY, fitWithin } from './finishes';

const ITEM = 'c0000000-0000-4000-8000-000000000001';
const answer = (status: number, item: unknown) =>
  vi.fn(async () => new Response(JSON.stringify({ item }), { status })) as unknown as typeof fetch;
const picture = (width: number, height: number) => ({ width, height });

describe('EZD-1001c catalog finishes', () => {
  it('reads the item once from GET /api/catalog/[id] and loads its texture', async () => {
    const fetchImpl = answer(200, { height: 34.5, textureUrl: 'https://media.test/texture.webp', thumbUrl: 'https://media.test/thumb.webp' });
    const image = picture(2048, 1024);
    const loadImage = vi.fn(async () => image);
    const finish = await catalogFinishes({ fetchImpl, loadImage, coarse: () => false })(ITEM);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl).toHaveBeenCalledWith(`/api/catalog/${ITEM}`);
    expect(loadImage).toHaveBeenCalledWith('https://media.test/texture.webp');
    // A fine pointer: the picture as it came.
    expect(finish).toEqual({ image, height: 34.5 });
    expect(finish!.image).toBe(image);
  });

  it('falls back to the thumbnail when the item has no texture', async () => {
    const loadImage = vi.fn(async () => picture(256, 256));
    const finish = await catalogFinishes({
      fetchImpl: answer(200, { height: null, textureUrl: null, thumbUrl: 'https://media.test/thumb.webp' }),
      loadImage,
      coarse: () => false,
    })(ITEM);
    expect(loadImage).toHaveBeenCalledWith('https://media.test/thumb.webp');
    expect(finish?.height).toBeNull();
    expect(finish?.image).not.toBeNull();
  });

  it('an item with neither picture has no image and keeps its height', async () => {
    const loadImage = vi.fn();
    const finish = await catalogFinishes({
      fetchImpl: answer(200, { height: 40, textureUrl: null, thumbUrl: null }),
      loadImage,
      coarse: () => false,
    })(ITEM);
    expect(finish).toEqual({ image: null, height: 40 });
    expect(loadImage).not.toHaveBeenCalled();
  });

  it('on a coarse-pointer device a larger picture is drawn with its longest side at 1024 px', async () => {
    const image = picture(4096, 2048);
    const scaled = { scaled: true };
    const scale = vi.fn(() => scaled);
    const finish = await catalogFinishes({
      fetchImpl: answer(200, { height: null, textureUrl: 'https://media.test/texture.webp', thumbUrl: null }),
      loadImage: async () => image,
      coarse: () => true,
      scale,
    })(ITEM);
    expect(COARSE_TEXTURE_MAX_PX).toBe(1024);
    expect(scale).toHaveBeenCalledWith(image, 1024, 512);
    expect(finish!.image).toBe(scaled);
    // A picture already within 1024 px is not redrawn.
    const small = picture(512, 256);
    const again = await catalogFinishes({
      fetchImpl: answer(200, { height: null, textureUrl: 'https://media.test/texture.webp', thumbUrl: null }),
      loadImage: async () => small,
      coarse: () => true,
      scale,
    })(ITEM);
    expect(again!.image).toBe(small);
    expect(scale).toHaveBeenCalledTimes(1);
  });

  it('asks the same question as the editor\'s tablet test', () => {
    expect(FINISH_COARSE_QUERY).toBe(COARSE_POINTER_QUERY);
  });

  it('fitWithin keeps the shape', () => {
    expect(fitWithin({ width: 3000, height: 1000 }, 1024)).toEqual({ width: 1024, height: 341 });
    expect(fitWithin({ width: 1000, height: 3000 }, 1024)).toEqual({ width: 341, height: 1024 });
    expect(fitWithin({ width: 1024, height: 1024 }, 1024)).toEqual({ width: 1024, height: 1024 });
  });

  it('answers null when the catalog cannot be read, and no image when the picture cannot', async () => {
    const none = { loadImage: vi.fn(), coarse: () => false };
    expect(await catalogFinishes({ ...none, fetchImpl: answer(404, null) })(ITEM)).toBeNull();
    expect(await catalogFinishes({ ...none, fetchImpl: answer(200, null) })(ITEM)).toBeNull();
    const offline = vi.fn(async () => {
      throw new TypeError('offline');
    }) as unknown as typeof fetch;
    expect(await catalogFinishes({ ...none, fetchImpl: offline })(ITEM)).toBeNull();
    const broken = await catalogFinishes({
      fetchImpl: answer(200, { height: 30, textureUrl: 'https://media.test/texture.webp', thumbUrl: null }),
      loadImage: async () => {
        throw new Error('finish_image');
      },
      coarse: () => false,
    })(ITEM);
    expect(broken).toEqual({ image: null, height: 30 });
  });
});
