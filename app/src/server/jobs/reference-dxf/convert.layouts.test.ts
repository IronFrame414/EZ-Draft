// AC-EZD-905-1: "The selector lists Model and each paper-space layout of the fixture DXF, and each layout's entity
// count equals the parser's." (vault/build/assumptions/EZD-905.md Settled "AC numbers": per layout, the parser's
// count is the parsed entities whose owner (group 330) is that layout's block record; names and counts come from
// the fixture's hand-written expected JSON, counted from scripts/fixtures/generate-architect.mjs declarations.)
// The selector's options are the manifest's `layouts` after Model; the selector itself is tested in
// lazy/reference/layout-select.test.tsx and app/e2e/reference-plan.spec.ts.
//
// Viewports (Settled "As drawn layouts and viewports"): a hand-written DXF whose sheet numbers are worked by hand.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { clipSegment, convertReferenceDxf } from './convert';
import { decodeLayerBuffer } from './format';
import { createDxfParser } from './parser';

const repo = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  '..',
  '..',
  '..',
);
const synthetic = path.join(repo, 'fixtures/synthetic');

type Expected = {
  layouts: Array<{ block: string; name: string; tabOrder: number; entities: number }>;
};
const read = (file: string) => ({
  bytes: readFileSync(path.join(synthetic, file)),
  expected: JSON.parse(
    readFileSync(path.join(synthetic, `${file}.expected.json`), 'utf8'),
  ) as Expected,
});

type ParsedEntity = { type: string; ownerHandle?: string };
type Parsed = {
  entities: ParsedEntity[];
  blocks: Record<string, { ownerHandle?: string; entities?: ParsedEntity[] }>;
};

// A fresh run of the app's one parser: entities (top level and inside every block) grouped by the block whose
// block record owns them.
function parserCountByBlock(bytes: Buffer): Record<string, number> {
  const parsed = createDxfParser().parseSync(bytes.toString('latin1')) as Parsed;
  const blockOfRecord = new Map<string, string>();
  for (const [name, b] of Object.entries(parsed.blocks)) {
    if (b.ownerHandle) blockOfRecord.set(b.ownerHandle, name);
  }
  const out: Record<string, number> = {};
  const add = (list: ParsedEntity[] | undefined) => {
    for (const e of list ?? []) {
      const block = e.ownerHandle ? blockOfRecord.get(e.ownerHandle) : undefined;
      if (block) out[block] = (out[block] ?? 0) + 1;
    }
  };
  add(parsed.entities);
  for (const b of Object.values(parsed.blocks)) add(b.entities);
  return out;
}

describe('EZD-905 paper-space layouts', () => {
  it('AC-EZD-905-1 lists Model, then each layout of the fixture by name in tab order', async () => {
    const { bytes, expected } = read('architect-plan.dxf');
    const { manifest } = await convertReferenceDxf(bytes);
    expect(manifest.spaces[0]).toMatchObject({ kind: 'model', name: 'Model' });
    expect(manifest.layouts.map((l) => l.name)).toEqual(['A1.0 Floor plan', 'A2.0 Notes']);
    expect(manifest.layouts.map((l) => l.name)).toEqual(expected.layouts.map((l) => l.name));
    expect(manifest.layouts.map((l) => l.tabOrder)).toEqual(
      expected.layouts.map((l) => l.tabOrder),
    );
    expect(manifest.layouts.map((l) => manifest.spaces[l.space].block)).toEqual(
      expected.layouts.map((l) => l.block),
    );
  });

  it("AC-EZD-905-1 each layout's entity count equals the parser's count and the declared count", async () => {
    const { bytes, expected } = read('architect-plan.dxf');
    const { manifest } = await convertReferenceDxf(bytes);
    const parser = parserCountByBlock(bytes);
    for (const [i, l] of manifest.layouts.entries()) {
      const block = expected.layouts[i].block;
      expect(l.count, block).toBe(parser[block]);
      expect(l.count, block).toBe(expected.layouts[i].entities);
      // The same entities are the layout's in the layer buffers (every one is drawable).
      expect(
        manifest.layers.reduce((n, layer) => n + layer.bySpace[l.space], 0),
        block,
      ).toBe(l.count);
    }
    // The fixture's numbers by hand: border (4 lines) and two texts on A1.0; border and one text on A2.0.
    expect(manifest.layouts.map((l) => l.count)).toEqual([6, 5]);
  });

  it('reads the paper limits of each layout (the 36 x 24 sheet)', async () => {
    const { bytes } = read('architect-plan.dxf');
    const { manifest } = await convertReferenceDxf(bytes);
    for (const l of manifest.layouts)
      expect(l.limits).toEqual({ min: { x: 0, y: 0 }, max: { x: 36, y: 24 } });
  });

  it('the copy with every handle stripped still names its layouts, matched to the paper blocks in tab order', async () => {
    const { bytes, expected } = read('architect-plan-rev-nohandles.dxf');
    const { manifest } = await convertReferenceDxf(bytes);
    expect(manifest.layouts.map((l) => ({ name: l.name, count: l.count }))).toEqual(
      expected.layouts.map((l) => ({ name: l.name, count: l.entities })),
    );
  });

  it('a file with paper space and no LAYOUT objects keeps AutoCAD default names', async () => {
    const text = [
      ...['0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', '1', '0', 'ENDSEC'],
      ...['0', 'SECTION', '2', 'ENTITIES'],
      ...[
        '0',
        'LINE',
        '67',
        '1',
        '8',
        'T',
        '10',
        '0',
        '20',
        '0',
        '30',
        '0',
        '11',
        '1',
        '21',
        '0',
        '31',
        '0',
      ],
      ...['0', 'ENDSEC', '0', 'EOF', ''],
    ].join('\n');
    const { manifest } = await convertReferenceDxf(new TextEncoder().encode(text));
    expect(manifest.layouts.map((l) => ({ name: l.name, count: l.count }))).toEqual([
      { name: 'Layout1', count: 1 },
    ]);
  });
});

// A model line on A-WALL from (0, 0) to (100, 0) and one on A-FURN from (50, -5) to (50, 5), inches. One layout,
// "Sheet", whose ENTITIES hold: the sheet's own viewport (ID 1, skipped), a viewport centred at (10, 5) on the sheet,
// 8 wide and 4 high, looking at model (50, 0) with a view height of 40 (scale 4 / 40 = 0.1), with A-FURN frozen (its
// LAYER handle 21), and a second, clipped viewport (clip boundary 2F) at (30, 5), 4 x 4, view (50, 0), height 40.
function viewportDxf(): string {
  const g = (...pairs: Array<string | number>) => pairs.map(String);
  const layer = (handle: string, name: string) =>
    g(
      0,
      'LAYER',
      5,
      handle,
      100,
      'AcDbSymbolTableRecord',
      100,
      'AcDbLayerTableRecord',
      2,
      name,
      70,
      0,
      62,
      7,
    );
  const viewport = (o: {
    id: number;
    c: [number, number];
    w: number;
    h: number;
    frozen?: string;
    clip?: string;
  }) =>
    g(
      0,
      'VIEWPORT',
      100,
      'AcDbEntity',
      67,
      1,
      8,
      'VP',
      100,
      'AcDbViewport',
      10,
      o.c[0],
      20,
      o.c[1],
      30,
      0,
      40,
      o.w,
      41,
      o.h,
      68,
      1,
      69,
      o.id,
      12,
      50,
      22,
      0,
      45,
      40,
      51,
      0,
      ...(o.frozen ? g(341, o.frozen) : []),
      ...(o.clip ? g(340, o.clip) : []),
      90,
      o.clip ? 65536 : 0,
    );
  return [
    ...g(0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1015', 9, '$INSUNITS', 70, 1, 0, 'ENDSEC'),
    ...g(0, 'SECTION', 2, 'TABLES', 0, 'TABLE', 2, 'LAYER', 70, 3),
    ...layer('20', 'A-WALL'),
    ...layer('21', 'A-FURN'),
    ...layer('22', 'VP'),
    ...g(0, 'ENDTAB', 0, 'ENDSEC'),
    ...g(0, 'SECTION', 2, 'ENTITIES'),
    ...g(0, 'LINE', 8, 'A-WALL', 10, 0, 20, 0, 30, 0, 11, 100, 21, 0, 31, 0),
    ...g(0, 'LINE', 8, 'A-FURN', 10, 50, 20, -5, 30, 0, 11, 50, 21, 5, 31, 0),
    ...viewport({ id: 1, c: [18, 12], w: 36, h: 24 }),
    ...viewport({ id: 2, c: [10, 5], w: 8, h: 4, frozen: '21' }),
    ...viewport({ id: 3, c: [30, 5], w: 4, h: 4, clip: '2F' }),
    ...g(0, 'ENDSEC'),
    ...g(0, 'SECTION', 2, 'OBJECTS'),
    ...g(
      0,
      'LAYOUT',
      100,
      'AcDbPlotSettings',
      1,
      'Setup',
      70,
      0,
      100,
      'AcDbLayout',
      1,
      'Model',
      70,
      1,
      71,
      0,
    ),
    ...g(
      0,
      'LAYOUT',
      100,
      'AcDbPlotSettings',
      1,
      'Setup',
      70,
      0,
      100,
      'AcDbLayout',
      1,
      'Sheet',
      70,
      0,
      71,
      1,
    ),
    ...g(0, 'ENDSEC', 0, 'EOF', ''),
  ].join('\n');
}

function segmentsOf(bytes: Uint8Array | undefined): number[][] {
  if (!bytes) return [];
  const b = decodeLayerBuffer(bytes);
  const out: number[][] = [];
  for (let i = 0; i < b.segments.length; i += 4) out.push([...b.segments.slice(i, i + 4)]);
  return out;
}

describe('EZD-905 viewports drawn as drawn', () => {
  it("draws the model through each viewport, scaled, moved and clipped to the viewport's rectangle", async () => {
    const { manifest, files } = await convertReferenceDxf(new TextEncoder().encode(viewportDxf()));
    expect(manifest.layouts).toEqual([
      // The three VIEWPORT entities are the layout's (its owner is the sheet); none is drawn as an entity.
      { space: 1, name: 'Sheet', tabOrder: 1, count: 3, limits: null },
    ]);
    const wall = manifest.layers.find((l) => l.name === 'A-WALL')!;
    const view = wall.files.find((f) => f.space === 1 && f.view);
    expect(view).toBeDefined();
    // Not the layout's own entities: its counts stay with model space.
    expect(wall.bySpace).toEqual([1, 0]);
    expect(manifest.spaces[1].origin).toEqual({ x: 0, y: 0 });
    // Viewport 2: sheet = (10, 5) + 0.1 (m - (50, 0)): (0, 0) -> (5, 5), (100, 0) -> (15, 5); clipped to
    // x 6..14, y 3..7: (6, 5) - (14, 5). Viewport 3: (30, 5) + 0.1 (m - (50, 0)): (25, 5) - (35, 5); clipped to
    // x 28..32: (28, 5) - (32, 5).
    expect(segmentsOf(files.get(view!.file))).toEqual([
      [6, 5, 14, 5],
      [28, 5, 32, 5],
    ]);
  });

  it('leaves out a layer frozen in the viewport, and skips the sheet viewport (ID 1)', async () => {
    const { manifest, files } = await convertReferenceDxf(new TextEncoder().encode(viewportDxf()));
    const furn = manifest.layers.find((l) => l.name === 'A-FURN')!;
    const view = furn.files.find((f) => f.space === 1 && f.view)!;
    // Frozen in viewport 2; seen only in viewport 3: (30, 5) + 0.1 ((50, -5..5) - (50, 0)) = (30, 4.5) - (30, 5.5).
    // The sheet viewport (ID 1, scale 24 / 40) would have put it at (18, 9) - (18, 15): absent.
    expect(segmentsOf(files.get(view.file))).toEqual([[30, 4.5, 30, 5.5]]);
  });

  it('a clipped (non-rectangular) viewport is drawn to its rectangle and counted as "VIEWPORT clip"', async () => {
    const { manifest } = await convertReferenceDxf(new TextEncoder().encode(viewportDxf()));
    expect(manifest.notRead).toEqual({ 'VIEWPORT clip': 1 });
  });

  it('clips a segment to a rectangle (Liang-Barsky)', () => {
    const r = { x0: 0, y0: 0, x1: 10, y1: 10 };
    expect(clipSegment({ x: -5, y: 5 }, { x: 15, y: 5 }, r)).toEqual([
      { x: 0, y: 5 },
      { x: 10, y: 5 },
    ]);
    expect(clipSegment({ x: -5, y: -5 }, { x: 15, y: 15 }, r)).toEqual([
      { x: 0, y: 0 },
      { x: 10, y: 10 },
    ]);
    expect(clipSegment({ x: 11, y: 0 }, { x: 20, y: 10 }, r)).toBeNull();
    expect(clipSegment({ x: 2, y: 2 }, { x: 3, y: 3 }, r)).toEqual([
      { x: 2, y: 2 },
      { x: 3, y: 3 },
    ]);
  });
});
