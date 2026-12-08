// EZD-1019 (vault/spikes/EZD-1018.md Decision "Viewing (EZD-1019): go" items 1-3 and 5; vault/build/assumptions/
// EZD-1019.md Settled "Parts that do not wait on the spike"): the link View in AR opens is the USDZ URL with
// #allowsContentScaling=0; the entry shows only where relList.supports('ar') is true; the stored USDZ of the current
// version is used, else one built in the browser and opened locally; a signed link lasts 900 s.
import { describe, expect, it, vi } from 'vitest';
import type { Objects } from '../../editor/model/patches';
import {
  AR_FIXED_SCALE,
  SIGNED_URL_FRESH_MS,
  USDZ_TYPE,
  arHref,
  arSupported,
  prepareArSource,
  sourceFresh,
  storedUsdzUrl,
} from './ar-link';

const P = '11111111-1111-4111-8111-111111111111';
const SIGNED = 'https://st.example/storage/v1/object/sign/exports/t/p/model/v/model.usdz?token=abc';

const docWith = (supports: ((t: string) => boolean) | undefined) =>
  ({ createElement: () => ({ relList: supports === undefined ? undefined : { supports } }) }) as unknown as Document;

describe('EZD-1019 the AR link', () => {
  it('asks AR Quick Look for true scale with #allowsContentScaling=0', () => {
    expect(AR_FIXED_SCALE).toBe('allowsContentScaling=0');
    const href = arHref(SIGNED);
    expect(href).toBe(`${SIGNED}#allowsContentScaling=0`);
    const u = new URL(href);
    expect(u.pathname.endsWith('.usdz')).toBe(true);
    expect(u.hash).toBe('#allowsContentScaling=0');
    // No download name: Storage would serve the file as an attachment.
    expect(u.searchParams.has('download')).toBe(false);
  });

  it('joins a fragment already there with &', () => {
    expect(arHref('https://x/model.usdz#callToAction=Go')).toBe(
      'https://x/model.usdz#callToAction=Go&allowsContentScaling=0',
    );
    expect(arHref('blob:https://x/1#')).toBe('blob:https://x/1#allowsContentScaling=0');
  });

  it('is offered only where <a>.relList.supports("ar") is true (no user-agent test)', () => {
    expect(arSupported(docWith((t) => t === 'ar'))).toBe(true);
    expect(arSupported(docWith(() => false))).toBe(false);
    expect(arSupported(docWith(undefined))).toBe(false);
    expect(
      arSupported(docWith(() => {
        throw new TypeError('unknown token');
      })),
    ).toBe(false);
    expect(arSupported(undefined)).toBe(false);
  });

  it('reads the stored link from GET /api/projects/[id]/exports/model', async () => {
    const fetchImpl = vi.fn(async () => Response.json({ url: SIGNED }));
    expect(await storedUsdzUrl(P, fetchImpl as unknown as typeof fetch)).toBe(SIGNED);
    expect(fetchImpl).toHaveBeenCalledWith(`/api/projects/${P}/exports/model`, expect.anything());
    const none = vi.fn(async () => Response.json({ url: null }));
    expect(await storedUsdzUrl(P, none as unknown as typeof fetch)).toBeNull();
    const refused = vi.fn(async () => Response.json({ error: {} }, { status: 403 }));
    expect(await storedUsdzUrl(P, refused as unknown as typeof fetch)).toBeNull();
  });
});

describe('EZD-1019 preparing the link', () => {
  const objects: Objects = new Map();

  it('uses the stored USDZ of the current version and builds nothing', async () => {
    const build = vi.fn();
    const s = await prepareArSource(P, () => objects, { stored: async () => SIGNED, build, now: () => 5 });
    expect(s).toEqual({ url: SIGNED, local: false, at: 5 });
    expect(build).not.toHaveBeenCalled();
  });

  it('builds the USDZ in the browser and opens it locally when none is stored (no Export needed)', async () => {
    const blob = new Blob([new Uint8Array([0x50, 0x4b])], { type: USDZ_TYPE });
    const build = vi.fn(async () => blob);
    const objectUrl = vi.fn(() => 'blob:https://app/1');
    const s = await prepareArSource(P, () => objects, { stored: async () => null, build, objectUrl, now: () => 7 });
    expect(build).toHaveBeenCalledWith(objects);
    expect(objectUrl).toHaveBeenCalledWith(blob);
    expect(USDZ_TYPE).toBe('model/vnd.usdz+zip');
    expect(s).toEqual({ url: 'blob:https://app/1', local: true, at: 7 });
  });

  it('builds locally when the stored link cannot be read', async () => {
    const build = vi.fn(async () => new Blob([]));
    const s = await prepareArSource(P, () => objects, {
      stored: async () => {
        throw new TypeError('offline');
      },
      build,
      objectUrl: () => 'blob:x',
    });
    expect(s?.local).toBe(true);
  });

  it('the look-ahead asks only for the stored link and builds nothing', async () => {
    const objectsRead = vi.fn(() => objects);
    expect(await prepareArSource(P, objectsRead, { stored: async () => null, build: null })).toBeNull();
    expect(objectsRead).not.toHaveBeenCalled();
  });

  it('has nothing to open before the model is read', async () => {
    expect(await prepareArSource(P, () => null, { stored: async () => null })).toBeNull();
  });

  it('a signed link is opened again only while fresh (900 s links; asked again after 800 s)', () => {
    expect(SIGNED_URL_FRESH_MS).toBe(800_000);
    const signed = { url: SIGNED, local: false, at: 1_000 };
    expect(sourceFresh(signed, 1_000 + 799_999)).toBe(true);
    expect(sourceFresh(signed, 1_000 + 800_000)).toBe(false);
    expect(sourceFresh({ url: 'blob:x', local: true, at: 0 }, 10_000_000)).toBe(true);
    expect(sourceFresh(null, 0)).toBe(false);
  });
});

describe('EZD-1019 the USDZ built in the browser is at true scale', () => {
  // Spike Decision item 3: the USDZ is in metres with Y up, so Quick Look places it at 100%. Worked by hand: a 120"
  // wall is 120 × 0.0254 = 3.048 m; its 96" height is 2.4384 m.
  it('is a USDZ archive in metres, Y up, with the 120" wall 3.048 m long', async () => {
    const { buildUsdz } = await import('./ar-link');
    const { modelFixture } = await import('../exporters/model-export.fixture');
    const { unzipSync } = await import('three/addons/libs/fflate.module.js');
    const blob = await buildUsdz(modelFixture());
    expect(blob.type).toBe('model/vnd.usdz+zip');
    const files = unzipSync(new Uint8Array(await blob.arrayBuffer()));
    const names = Object.keys(files);
    const all = names.map((n) => new TextDecoder().decode(files[n])).join('\n');
    expect(all).toMatch(/metersPerUnit = 1\b/);
    expect(all).toMatch(/upAxis = "Y"/);
    const xs = [...all.matchAll(/point3f\[\] points = \[([^\]]*)\]/g)].flatMap((m) =>
      [...m[1]!.matchAll(/\(([^)]*)\)/g)].map((p) => Number(p[1]!.split(',')[0])),
    );
    expect(Math.max(...xs)).toBeCloseTo(3.048, 4);
    const ys = [...all.matchAll(/point3f\[\] points = \[([^\]]*)\]/g)].flatMap((m) =>
      [...m[1]!.matchAll(/\(([^)]*)\)/g)].map((p) => Number(p[1]!.split(',')[1])),
    );
    expect(Math.max(...ys)).toBeCloseTo(2.4384, 4);
  });
});
