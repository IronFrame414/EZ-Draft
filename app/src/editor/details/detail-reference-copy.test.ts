// EZD-912 (AC-EZD-912-1, AC-EZD-912-2; Q-0786; vault/build/assumptions/EZD-912.md Settled "What 'from reference'
// means", "The gray copy of the architect's linework (Q-0786)": a locked layer "Architect reference" that prints at
// the lightest pen (0.13 mm) in gray #b4bac3 under the model cut, and the Layers tab can hide it): the plan side's
// copy and its hand-off, the detail it makes, and the detail's print list with the layer shown and hidden.
import {
  DETAIL_SHAPES_MAX,
  SHEET_PEN_IN,
  detailDataSchema,
  sheetSvg,
  type DetailData,
  type ReferenceSnapIndex,
} from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { detailPrintList } from '../../lib/sheets/detail-sheet';
import { unplaceReferencePoint } from '../plan/scene';
import { createDetail } from './detail-model';
import { calloutHref, calloutRequestOf } from './detail-rail';
import {
  isReferenceCopyKey,
  referenceCopyFor,
  referenceCopyKeyOf,
  referenceCopyLayer,
  stashReferenceCopy,
  takeReferenceCopy,
  withReferenceCopyKey,
} from './detail-reference-copy';

const PROJECT = '00000000-0000-4000-8000-000000000001';
const LEVEL = '00000000-0000-4000-8000-000000000002';
const KEY = '00000000-0000-4000-8000-0000000000aa';
const REF_LAYER = '00000000-0000-4000-8000-0000000000bb';
const LAYER = '00000000-0000-4000-8000-0000000000cc';

// A stand-in reference: a wall's two faces along y = 0 and y = 6 from x = 0 to 240 (fixture lines 100 and 104 run
// the same way), and a far line along y = 180 (line 102). A point is "on" it within the tolerance of a face.
const WALL = [0, 0, 240, 0, 0, 6, 240, 6, 0, 180, 240, 180];
function fakeIndex(lines: readonly number[] = WALL): ReferenceSnapIndex {
  // The lines as the index holds them: xyz, two vertices per line.
  const xyz: number[] = [];
  for (let i = 0; i < lines.length; i += 4)
    xyz.push(lines[i]!, lines[i + 1]!, 0, lines[i + 2]!, lines[i + 3]!, 0);
  return {
    setOrigin: () => undefined,
    addLayer: () => undefined,
    setLayerSnap: () => undefined,
    setLayerShown: () => undefined,
    clear: () => undefined,
    layerCount: () => 1,
    candidates: () => ({ endpoint: null, midpoint: null, nearest: null }),
    hit: (p, tol) => (Math.abs(p.y) <= tol || Math.abs(p.y - 6) <= tol) && p.x >= 0 && p.x <= 240,
    entityAt: () => null,
    // One layer: the lines, a note 'NOTE' 4" high whose pen starts at (50, 10), and a far note at (50, 100). DM Mono
    // advances 0.6 em, so each is 4 × 0.6 × 4 = 9.6" wide.
    shownLayers: () => ({
      origin: { x: 0, y: 0 },
      layers: [
        {
          shown: true,
          layer: {
            lines: Float32Array.from(xyz),
            segments: lines.length / 4,
            straight: new Uint8Array(lines.length / 4),
            segmentGrid: {
              grid: { originX: 0, originY: 0, cellSize: 1, cols: 0, rows: 0 },
              cells: new Uint32Array(1),
              items: new Uint32Array(0),
            },
            points: new Float32Array(0),
            pointGrid: { originX: 0, originY: 0, cellSize: 1, cols: 0, rows: 0 },
            pointCells: new Uint32Array(1),
            texts: [
              { x: 50, y: 10, em: 4, rot: 0, width: 9.6, text: 'NOTE' },
              { x: 50, y: 100, em: 4, rot: 0, width: 9.6, text: 'FAR' },
            ],
          },
        },
        // A hidden layer gives nothing.
        {
          shown: false,
          layer: {
            lines: Float32Array.from([60, 20, 0, 60, 30, 0]),
            segments: 1,
            straight: new Uint8Array(1),
            segmentGrid: {
              grid: { originX: 0, originY: 0, cellSize: 1, cols: 0, rows: 0 },
              cells: new Uint32Array(1),
              items: new Uint32Array(0),
            },
            points: new Float32Array(0),
            pointGrid: { originX: 0, originY: 0, cellSize: 1, cols: 0, rows: 0 },
            pointCells: new Uint32Array(1),
            texts: [{ x: 58, y: 10, em: 4, rot: 0, width: 2.4, text: 'X' }],
          },
        },
      ],
    }),
  };
}

function memoryStore() {
  const m = new Map<string, string>();
  return {
    m,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
}

describe('EZD-912 referenceCopyFor', () => {
  it('copies nothing when no reference is shown', () => {
    expect(
      referenceCopyFor({ kind: 'section', a: { x: 60, y: 0 }, b: { x: 60, y: 40 } }, null, 1, 12),
    ).toBeNull();
  });

  it('copies nothing for a section not started on reference linework', () => {
    const ask = { kind: 'section' as const, a: { x: 60, y: 50 }, b: { x: 60, y: -20 } };
    expect(referenceCopyFor(ask, fakeIndex(), 1, 12)).toBeNull();
  });

  // AC-EZD-912-2: across the wall, from its face at (60, 6) north to (60, 46): the faces at 6" and 0" from the start
  // are kept across the 48" band (x 36 to 84 is 24" each side of the cut), the line at y = 180 is not.
  it('keeps the reference lines within 24 in. of a section started on the reference, and none farther', () => {
    const ask = { kind: 'section' as const, a: { x: 60, y: 6 }, b: { x: 60, y: 46 } };
    const whole = referenceCopyFor(ask, fakeIndex(), 1, 12)!;
    const copy = whole.lines;
    // The note's middle is half its width along and 0.35 em up from its pen: (54.8, 11.4). Along the cut 11.4 − 6 =
    // 5.4; 5.2" to its left (west), so y = 5.2 − 24 = −18.8; turned by the cut's 90°: −90°. The far note (94" along
    // a 40" cut) is not kept.
    expect(whole.texts).toHaveLength(1);
    expect(whole.texts[0]).toMatchObject({ text: 'NOTE', height: 4 });
    expect(whole.texts[0]!.x).toBeCloseTo(5.4, 6);
    expect(whole.texts[0]!.y).toBeCloseTo(-18.8, 6);
    expect(whole.texts[0]!.rotationDeg).toBeCloseTo(-90, 6);
    // Cut runs north; left of it is west (−x). Face y = 0: along the cut −6 (outside 0..40), so dropped; face y = 6:
    // along 0, offset from +24 (x = 36) to −24 (x = 84): detail (0, 0) to (0, −48).
    expect(copy).toHaveLength(4);
    expect(copy[0]).toBeCloseTo(0, 9);
    expect(copy[1]).toBeCloseTo(0, 9);
    expect(copy[2]).toBeCloseTo(0, 9);
    expect(copy[3]).toBeCloseTo(-48, 9);
  });

  it('keeps a bubble on the reference: the lines inside its circle, about its centre', () => {
    const whole = referenceCopyFor({ kind: 'bubble', at: { x: 100, y: 6 } }, fakeIndex(), 1, 12)!;
    const copy = whole.lines;
    expect(whole.texts).toEqual([]);
    // Face y = 6 through the centre: −12 to 12. Face y = 0, 6" below: half-chord √(144 − 36) = √108.
    const h = Math.sqrt(108);
    const want = [
      [-h, -6, h, -6],
      [-12, 0, 12, 0],
    ];
    const got = [copy.slice(0, 4), copy.slice(4, 8)].sort((p, q) => p[1]! - q[1]!);
    expect(copy).toHaveLength(8);
    got.forEach((g, i) => g.forEach((v, j) => expect(v).toBeCloseTo(want[i]![j]!, 9)));
  });
});

describe('EZD-912 the copy rides to the detail page', () => {
  it('is kept under a key and taken back once', () => {
    const store = memoryStore();
    const copy = {
      lines: [0, -24, 228, -24],
      texts: [{ x: 5.4, y: -18.8, rotationDeg: -90, height: 4, text: 'NOTE "A"' }],
    };
    const key = stashReferenceCopy(copy, () => KEY, store);
    expect(key).toBe(KEY);
    expect(takeReferenceCopy(KEY, store)).toEqual(copy);
    expect(takeReferenceCopy(KEY, store)).toBeNull();
  });

  it('refuses a stored copy that does not read right', () => {
    const store = memoryStore();
    store.setItem(`ezdraft.detail.reference-copy.${KEY}`, '[1,2,3]');
    expect(takeReferenceCopy(KEY, store)).toBeNull();
    expect(takeReferenceCopy('not-a-key', store)).toBeNull();
    expect(isReferenceCopyKey(KEY)).toBe(true);
  });

  it('names its key on the New detail address, and the detail page reads it', () => {
    const href = withReferenceCopyKey(
      calloutHref(PROJECT, {
        kind: 'section',
        points: [
          { x: 6, y: 6 },
          { x: 234, y: 6 },
        ],
        level: LEVEL,
      }),
      KEY,
    );
    const search = href.slice(href.indexOf('?'));
    expect(referenceCopyKeyOf(search)).toBe(KEY);
    // The callout itself still reads as EZD-811 wrote it.
    expect(calloutRequestOf(search)).toMatchObject({ kind: 'section', level: LEVEL });
    expect(referenceCopyKeyOf(`?callout=bubble&at=1,2&level=${LEVEL}&ref=bad`)).toBeNull();
    expect(withReferenceCopyKey('/x?a=1', null)).toBe('/x?a=1');
  });

  // EZD-903: with the reference turned 90° about (30, 0), a file point (x, y) sits at (30 − y, x). The wall face
  // y = 6 then runs up x = 24; a section from (24, 60) west... the cut is taken into the file's inches, so a section
  // from plan (24, 60) to (−16, 60) is the file's (60, 6) to (60, 46): the same copy as the unaligned test above.
  it("clips in the file's inches when the reference is aligned", () => {
    const index = fakeIndex();
    const placed: ReferenceSnapIndex = {
      ...index,
      hit: (p, tol) => index.hit({ x: p.y, y: 30 - p.x }, tol),
      shownLayers: () => ({ ...index.shownLayers!(), placement: { x: 30, y: 0, rotationDeg: 90 } }),
    };
    const ask = { kind: 'section' as const, a: { x: 24, y: 60 }, b: { x: -16, y: 60 } };
    const whole = referenceCopyFor(ask, placed, 1, 12, unplaceReferencePoint)!;
    const copy = whole.lines;
    expect(whole.texts).toHaveLength(1);
    expect(whole.texts[0]!.x).toBeCloseTo(5.4, 6);
    expect(whole.texts[0]!.y).toBeCloseTo(-18.8, 6);
    expect(whole.texts[0]!.rotationDeg).toBeCloseTo(-90, 6);
    expect(copy).toHaveLength(4);
    [0, 0, 0, -48].forEach((v, n) => expect(copy[n]).toBeCloseTo(v, 9));
  });

  // The same alignment (a file point (x, y) sits at plan (30 − y, x)): the wall faces y = 6 and y = 0 run up the plan
  // at x = 24 and x = 30. A bubble at plan (24, 60), radius 12, keeps the plan's axes: the face through its centre
  // is the upright line (0, −12)-(0, 12); the other face is 6" to its east, x = 6, y = ±√(144 − 36). The note's middle,
  // file (54.8, 11.4), sits at plan (18.6, 54.8): (−5.4, −5.2) from the centre, and reads up the page (0° + 90°).
  it("keeps the plan's axes for a bubble on an aligned, turned reference", () => {
    const index = fakeIndex();
    const placed: ReferenceSnapIndex = {
      ...index,
      hit: (p, tol) => index.hit({ x: p.y, y: 30 - p.x }, tol),
      shownLayers: () => ({ ...index.shownLayers!(), placement: { x: 30, y: 0, rotationDeg: 90 } }),
    };
    const whole = referenceCopyFor(
      { kind: 'bubble', at: { x: 24, y: 60 } },
      placed,
      1,
      12,
      unplaceReferencePoint,
    )!;
    expect(whole.lines).toHaveLength(8);
    // Each line with its lower end first, the lines west to east.
    const got = [whole.lines.slice(0, 4), whole.lines.slice(4, 8)]
      .map((l) => (l[1]! <= l[3]! ? l : [l[2]!, l[3]!, l[0]!, l[1]!]))
      .sort((p, q) => p[0]! - q[0]!);
    const h = Math.sqrt(108);
    const want = [
      [0, -12, 0, 12],
      [6, -h, 6, h],
    ];
    got.forEach((g, i) => g.forEach((v, j) => expect(v).toBeCloseTo(want[i]![j]!, 6)));
    expect(whole.texts).toHaveLength(1);
    expect(whole.texts[0]).toMatchObject({ text: 'NOTE', height: 4 });
    expect(whole.texts[0]!.x).toBeCloseTo(-5.4, 6);
    expect(whole.texts[0]!.y).toBeCloseTo(-5.2, 6);
    expect(whole.texts[0]!.rotationDeg).toBeCloseTo(90, 6);
  });
});

describe('EZD-912 the detail it makes', () => {
  const made = (): DetailData => {
    const ref = referenceCopyLayer(
      {
        lines: [0, -30, 228, -30, 0, -24, 228, -24],
        texts: [{ x: 5.4, y: -18.8, rotationDeg: -90, height: 4, text: 'NOTE' }],
      },
      {
        layerId: REF_LAYER,
        name: 'Architect reference',
        newId: () => crypto.randomUUID(),
        taken: 3,
      },
    );
    const change = createDetail({
      id: crypto.randomUUID(),
      number: 1,
      title: 'Section',
      scale: '1-1/2',
      start: 'cut',
      layerId: LAYER,
      layerName: 'Layer 1',
      shapes: [
        {
          id: crypto.randomUUID(),
          kind: 'rectangle',
          role: 'cut',
          layer: LAYER,
          a: { x: 114, y: 0 },
          b: { x: 114.5, y: 96 },
        },
      ],
      reference: ref,
    })!;
    return detailDataSchema.parse(change.value!.data);
  };

  it('has a locked "Architect reference" layer holding the copy, drawn before the cut', () => {
    const d = made();
    expect(d.layers).toEqual([
      { id: LAYER, name: 'Layer 1', visible: true, locked: false },
      { id: REF_LAYER, name: 'Architect reference', visible: true, locked: true, reference: true },
    ]);
    expect(d.shapes.map((s) => [s.layer, s.kind, s.role])).toEqual([
      [REF_LAYER, 'line', 'beyond'],
      [REF_LAYER, 'line', 'beyond'],
      [LAYER, 'rectangle', 'cut'],
    ]);
  });

  it('keeps no more lines than the shape cap leaves', () => {
    const segs = Array.from({ length: 12 }, (_, i) => i);
    const r = referenceCopyLayer(
      { lines: segs, texts: [] },
      {
        layerId: REF_LAYER,
        name: 'A',
        newId: () => crypto.randomUUID(),
        taken: DETAIL_SHAPES_MAX - 2,
      },
    );
    expect(r.shapes).toHaveLength(2);
  });

  // AC-EZD-912-2: hiding the layer removes the copy from the detail's print.
  it('prints the copy first, gray at the lightest pen, and nothing of it once the layer is hidden', () => {
    const d = made();
    const shown = detailPrintList(d).items;
    const refIds = new Set(d.shapes.filter((s) => s.layer === REF_LAYER).map((s) => s.id));
    const copy = shown.filter((i) => refIds.has(i.objectId));
    expect(copy).toHaveLength(2);
    expect(shown.slice(0, 2)).toEqual(copy);
    for (const i of copy)
      expect(i).toMatchObject({ kind: 'line', layer: 'reference', role: 'dimension' });
    expect(shown.some((i) => i.layer === 'new' && i.kind === 'line' && i.role === 'cut')).toBe(
      true,
    );

    const hidden = detailPrintList({
      ...d,
      layers: d.layers.map((l) => (l.id === REF_LAYER ? { ...l, visible: false } : l)),
    }).items;
    expect(hidden.filter((i) => refIds.has(i.objectId))).toEqual([]);
    expect(hidden.some((i) => i.layer === 'reference')).toBe(false);
    // The two lines and the one text of the copy are gone; everything else stays.
    expect(hidden.length).toBe(shown.length - 3);
  });

  it('prints the copy in gray #b4bac3 at 0.13 mm on the sheet', () => {
    const d = made();
    const { markup } = sheetSvg(detailPrintList(d), {
      scale: 1.5 / 12,
      area: { x: 0, y: 0, width: 20, height: 20 },
    });
    const refLines = markup.split('\n').filter((l) => l.includes('data-layer="reference"'));
    expect(refLines.length).toBeGreaterThan(0);
    // 0.13 mm in paper inches, as the sheet writes it (5 places).
    const width = String(Math.round((0.13 / 25.4) * 1e5) / 1e5);
    expect(SHEET_PEN_IN.dimension).toBeCloseTo(0.13 / 25.4, 12);
    for (const l of refLines) {
      expect(l).toContain('stroke="#b4bac3"');
      expect(l).toContain(`stroke-width="${width}"`);
    }
  });

  // Settled "Text and hatches are kept as lines and text": the architect's text is detail text on the locked layer,
  // at its own size and turn.
  it('keeps the architect text on the Architect reference layer', () => {
    const d = made();
    expect(d.texts).toHaveLength(1);
    expect(d.texts[0]).toMatchObject({
      text: 'NOTE',
      layer: REF_LAYER,
      position: { x: 5.4, y: -18.8 },
      rotationDeg: -90,
      heightIn: 4,
    });
  });

  it('leaves out text with nothing to show, and cleans control characters', () => {
    const r = referenceCopyLayer(
      {
        lines: [],
        texts: [
          { x: 0, y: 0, rotationDeg: 0, height: 4, text: '   ' },
          { x: 0, y: 0, rotationDeg: 0, height: 0, text: 'A' },
          { x: 1, y: 2, rotationDeg: 0, height: 4, text: 'A\tB' },
        ],
      },
      { layerId: REF_LAYER, name: 'A', newId: () => crypto.randomUUID(), taken: 0 },
    );
    expect(r.texts.map((t) => t.text)).toEqual(['A B']);
  });

  // The text prints with the layer: gray, at its own size (4" at 1 1/2" = 1'-0" is 0.5" = 36 pt) and turn, on the
  // `reference` drawing layer, never as an annotation; hiding the layer removes it.
  it('prints the text gray at its size and turn, and not at all once the layer is hidden', () => {
    const d = made();
    const list = detailPrintList(d);
    const text = list.items.filter((i) => i.kind === 'text');
    expect(text).toHaveLength(1);
    expect(text[0]).toMatchObject({
      layer: 'reference',
      text: 'NOTE',
      font: 'dm-mono-400',
      at: { x: 5.4, y: -18.8 },
      rotationDeg: -90,
    });
    const item = text[0]!;
    if (item.kind !== 'text') throw new Error('not text');
    expect(item.sizePt).toBeCloseTo(36, 6);
    // Four characters at 0.6 em.
    expect(item.widthPt).toBeCloseTo(4 * 0.6 * 36, 6);
    const { markup } = sheetSvg(list, {
      scale: 1.5 / 12,
      area: { x: 0, y: 0, width: 20, height: 20 },
    });
    const line = markup.split('\n').find((l) => l.includes('>NOTE</text>'))!;
    expect(line).toContain('fill="#b4bac3"');
    expect(line).toContain('data-layer="reference"');

    const hidden = detailPrintList({
      ...d,
      layers: d.layers.map((l) => (l.id === REF_LAYER ? { ...l, visible: false } : l)),
    }).items;
    expect(hidden.some((i) => i.kind === 'text')).toBe(false);
  });
});
