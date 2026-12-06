// EZD-1001c (S07 Data shown "finishes as textures"; States "Loading: progressive load; geometry first, textures
// after"; vault/build/assumptions/EZD-1001c.md Settled "Texture source": "catalog_item.texture_path, else thumb_path,
// else the generic material at the item's size; images scaled to at most 1024 px on a coarse-pointer device"): the
// 3D scene's catalog finishes. One read of GET /api/catalog/[id] per catalog item a 3D object names, after the
// geometry is up; the image is the item's texture, else its thumbnail. Any failure (offline, no access, a broken
// image) answers null and the object keeps the generic material. Part of the lazy scene-3d chunk (11 rule 7).
import type { ItemDetail } from '../../lib/catalog/catalog';
import type { Finish3d, FinishSource } from './scene';

// "Tablet" (Q-0633): lib/device/device-layout.ts COARSE_POINTER_QUERY, repeated here so this lazy chunk keeps that
// constant out of the editor's first download (11 Budgets); finishes.test.ts holds the two equal.
export const FINISH_COARSE_QUERY = '(any-pointer: coarse)';
// The longest side of a texture on a coarse-pointer device (Settled "Texture source").
export const COARSE_TEXTURE_MAX_PX = 1024;

type Sized = { width: number; height: number };

export type FinishDeps = {
  fetchImpl?: typeof fetch;
  // The picture at a link, decoded; rejects when it cannot be read.
  loadImage?: (url: string) => Promise<Sized>;
  coarse?: () => boolean;
  // A copy of `image` drawn at `width` x `height`.
  scale?: (image: Sized, width: number, height: number) => unknown;
};

function loadImageElement(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    // The storage link is another origin; without this the renderer may not read the pixels.
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('finish_image'));
    img.src = url;
  });
}

function scaleOnCanvas(image: Sized, width: number, height: number): unknown {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.getContext('2d')!.drawImage(image as HTMLImageElement, 0, 0, width, height);
  return canvas;
}

/** The size an image is drawn at: unchanged, or its longest side brought down to `max`. */
export function fitWithin(size: Sized, max: number): Sized {
  const longest = Math.max(size.width, size.height);
  if (!(longest > max)) return { width: size.width, height: size.height };
  const k = max / longest;
  return {
    width: Math.max(1, Math.round(size.width * k)),
    height: Math.max(1, Math.round(size.height * k)),
  };
}

export function catalogFinishes(deps: FinishDeps = {}): FinishSource {
  const fetchImpl = deps.fetchImpl ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const loadImage = deps.loadImage ?? loadImageElement;
  const coarse = deps.coarse ?? (() => window.matchMedia(FINISH_COARSE_QUERY).matches);
  const scale = deps.scale ?? scaleOnCanvas;
  return async (catalogItemId): Promise<Finish3d | null> => {
    try {
      const res = await fetchImpl(`/api/catalog/${encodeURIComponent(catalogItemId)}`);
      if (res.status !== 200) return null;
      const item = ((await res.json()) as { item?: Partial<ItemDetail> | null }).item;
      if (item == null) return null;
      const height = typeof item.height === 'number' && item.height > 0 ? item.height : null;
      const url = item.textureUrl ?? item.thumbUrl ?? null;
      if (url === null) return { image: null, height };
      let image: unknown = null;
      try {
        const loaded = await loadImage(url);
        const fit = coarse() ? fitWithin(loaded, COARSE_TEXTURE_MAX_PX) : loaded;
        image =
          fit.width === loaded.width && fit.height === loaded.height
            ? loaded
            : scale(loaded, fit.width, fit.height);
      } catch {
        // The item's height still stands without its picture.
        image = null;
      }
      return { image, height };
    } catch {
      return null;
    }
  };
}
