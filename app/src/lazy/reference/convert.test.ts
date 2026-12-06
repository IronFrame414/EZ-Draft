// EZD-906 (S11 Convert layer, Convert all, Tool: Convert; vault/build/assumptions/EZD-906.md Settled "What a layer can
// convert to", "Convert all and Convert none", "Convert tool", "How a conversion starts"): the browser side of a
// conversion. Expected values are worked by hand from the Settled rows and EZD-306's role guesses (dxf-layers.ts).
import { describe, expect, it, vi } from 'vitest';
import {
  addPicks,
  ConvertFailed,
  convertAllLayers,
  importReviewPath,
  pickedCount,
  picksBody,
  referenceConvert,
  startConvert,
  toRanges,
  type ConvertPicks,
} from './convert';

const P = '11111111-1111-4111-8111-111111111111';
const R = '22222222-2222-4222-8222-222222222222';
const J = '33333333-3333-4333-8333-333333333333';

describe('EZD-906 reference conversion (browser side)', () => {
  it('picked record indexes travel as sorted inclusive ranges', () => {
    expect(toRanges([5, 0, 1, 2, 9, 7, 8, 2])).toEqual([
      [0, 2],
      [5, 5],
      [7, 9],
    ]);
    expect(toRanges([])).toEqual([]);
  });

  it('a click picks an entity and a second click drops it; a box adds every record in it; a hit without a record is skipped', () => {
    const line = { layer: 'A-WALL', record: 0, segments: [0, 0, 240, 0] };
    let picks: ConvertPicks = new Map();
    picks = addPicks(picks, [line], true);
    expect(pickedCount(picks)).toBe(1);
    picks = addPicks(picks, [line], true);
    expect(pickedCount(picks)).toBe(0);
    expect(picks.size).toBe(0);
    picks = addPicks(
      picks,
      [
        line,
        { layer: 'A-WALL', record: 1, segments: [240, 0, 240, 180] },
        { layer: 'A-DOOR', record: 0, segments: [124, 100, 124, 132] },
        { layer: 'A-PATT', segments: [0, 0, 1, 1] },
      ],
      false,
    );
    // A box never drops what is picked.
    picks = addPicks(picks, [line], false);
    expect(pickedCount(picks)).toBe(3);
    expect(picksBody(new Map([...picks].map(([l, m]) => [l, m])))).toEqual({
      layers: [],
      picks: [
        { layer: 'A-WALL', role: 'walls', ranges: [[0, 1]] },
        { layer: 'A-DOOR', role: 'doors', ranges: [[0, 0]] },
      ],
    });
  });

  it('a picked layer whose name suggests no role is read as walls (EZD-306 guessLayerRole)', () => {
    expect(picksBody(new Map([['A-FURN', new Map([[3, [0, 0, 1, 1]]])]])).picks).toEqual([
      { layer: 'A-FURN', role: 'walls', ranges: [[3, 3]] },
    ]);
  });

  it('Convert all takes every layer not converted yet whose name suggests a role, with that role', () => {
    expect(
      convertAllLayers([
        { name: 'A-WALL', converted: true },
        { name: 'A-DOOR', converted: false },
        { name: 'A-GLAZ', converted: false },
        { name: 'A-FURN', converted: false },
        { name: 'A-AREA', converted: false },
      ]),
    ).toEqual([
      { name: 'A-DOOR', role: 'doors' },
      { name: 'A-GLAZ', role: 'windows' },
      { name: 'A-AREA', role: 'rooms' },
    ]);
  });

  it('starts the conversion on the convert route and opens Import review for its job', async () => {
    const fetcher = vi.fn(async () => Response.json({ projectId: P, jobId: J }, { status: 202 }));
    const body = { layers: [{ name: 'A-WALL', role: 'walls' as const }], picks: [] };
    expect(await startConvert(P, R, body, fetcher as never)).toBe(J);
    expect(fetcher).toHaveBeenCalledWith(`/api/projects/${P}/references/${R}/convert`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify(body),
    });
    expect(importReviewPath(P, J)).toBe(`/projects/${P}/import/${J}`);
  });

  it('a refusal throws, and nothing opens', async () => {
    const refused = vi.fn(async () => Response.json({}, { status: 409 }));
    await expect(
      startConvert(P, R, { layers: [], picks: [] }, refused as never),
    ).rejects.toBeInstanceOf(ConvertFailed);
    const go = vi.fn();
    const noReference = referenceConvert(P, { get: () => ({ referenceId: null }) }, true, go);
    await expect(noReference.start({ layers: [], picks: [] })).rejects.toBeInstanceOf(
      ConvertFailed,
    );
    expect(go).not.toHaveBeenCalled();
  });

  it("the panel's start goes to Import review of the queued job", async () => {
    const real = globalThis.fetch;
    globalThis.fetch = vi.fn(async () =>
      Response.json({ projectId: P, jobId: J }, { status: 202 }),
    ) as never;
    try {
      const go = vi.fn();
      const c = referenceConvert(P, { get: () => ({ referenceId: R }) }, false, go);
      expect(c.may).toBe(false);
      await c.start({ layers: [{ name: 'A-WALL', role: 'walls' }], picks: [] });
      expect(go).toHaveBeenCalledWith(`/projects/${P}/import/${J}`);
    } finally {
      globalThis.fetch = real;
    }
  });
});
