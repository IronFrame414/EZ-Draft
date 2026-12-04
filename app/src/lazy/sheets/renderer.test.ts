// EZD-720 (AC-EZD-720-1; vault/build/assumptions/EZD-720.md Settled: A8.0 draws the pieces and the TOP SCHEDULE, A9.0
// a section of each edge profile; Permit plan viewports draw no countertop seams, piece labels, edge tags or the
// schedule). The renderer sends a countertop job only for A8.0 and A9.0 with pieces in the model, and the sheet worker
// draws it. The pieces are EZD-418's board tops (editor/countertops/test-fixture.ts boardPiecesModel).
import { describe, expect, it } from 'vitest';
import { boardPiecesModel, CT_FLOOR } from '../../editor/countertops/test-fixture';
import { sheetJob } from '../../workers/sheet-job';
import {
  createSheetRenderer,
  sheetCountertopsJobInput,
  sheetDetailsJobInput,
  sheetJobInputs,
  type SheetRenderRequest,
} from './renderer';
import { CURRENT_SCHEMA_VERSION, newDetailData } from '@ezdraft/geometry';

const HALF_BULLNOSE = 'b0000000-0000-4000-8000-000000000001';
const NAMES = { materials: [], profiles: [{ id: HALF_BULLNOSE, key: 'half_bullnose', name: 'Half bullnose' }], open: [] };

const req = (sheet: string, over: Partial<SheetRenderRequest> = {}): SheetRenderRequest => ({
  objects: boardPiecesModel(),
  size: '11x17',
  viewports: [],
  sheet,
  names: NAMES,
  ...over,
});

describe('EZD-720 countertop sheet jobs', () => {
  it('A8.0 and A9.0 send one countertop job with the pieces; other sheets and a model without tops send none', () => {
    const a8 = sheetCountertopsJobInput(req('A8.0'));
    expect(a8?.countertops.sheet).toBe('A8.0');
    expect(a8?.countertops.pieces.map((p) => p.type)).toEqual(['countertop_piece', 'countertop_piece', 'countertop_piece']);
    expect(sheetCountertopsJobInput(req('A9.0'))?.countertops.sheet).toBe('A9.0');
    for (const sheet of ['A0.0', 'A3.0', 'A4.0', 'R1.0']) expect(sheetCountertopsJobInput(req(sheet))).toBeNull();
    const floorOnly = new Map([...boardPiecesModel()].filter(([id]) => id === CT_FLOOR));
    expect(sheetCountertopsJobInput(req('A8.0', { objects: floorOnly }))).toBeNull();
  });

  it('the worker draws A8.0: piece labels, the dashed seam and the TOP SCHEDULE with the board values', () => {
    const svg = sheetJob(sheetCountertopsJobInput(req('A8.0'))!);
    expect(svg.markup).toContain('TOP SCHEDULE');
    for (const cell of ['A - Back wall', 'B - Left return', 'C - Island', '25.1', '11.2', '19.9', '19.0'])
      expect(svg.markup).toContain(cell);
    expect(svg.markup).toContain('data-role="hidden"');
  });

  it('the worker refuses a countertop job with bad names', () => {
    const input = sheetCountertopsJobInput(req('A8.0'))!;
    expect(() => sheetJob({ countertops: { ...input.countertops, names: { materials: 1 } } })).toThrow('sheet_input');
  });

  it('a permit plan viewport on A3.0 draws no countertop label, seam or schedule', () => {
    const inputs = sheetJobInputs(req('A3.0', { viewports: [{ kind: 'plan', level: CT_FLOOR, view: 'proposed', scale: '1/4' }] }));
    expect(inputs).toHaveLength(1);
    const markup = sheetJob(inputs[0]!).markup;
    expect(markup).not.toContain('TOP SCHEDULE');
    expect(markup).not.toContain('Back wall');
    expect(markup).not.toContain('A9.0');
    expect(markup).not.toContain('data-role="hidden"');
  });

  it('the renderer joins the countertop job into the sheet', async () => {
    const asked: unknown[] = [];
    const r = createSheetRenderer(async (input) => {
      asked.push(input);
      return { markup: '<g/>', shown: [] };
    });
    expect(await r.render(req('A8.0'))).toEqual({ markup: '<g/>', shown: [] });
    expect(asked).toHaveLength(1);
    expect(await r.render(req('R1.0'))).toBeNull();
  });
});

// EZD-810 (AC-EZD-810-1 "The detail appears on A5.0 with its callout after preview."; vault/build/assumptions/EZD-810.md
// Settled "Placement; Sheet select", "Creates the callout"): a details sheet sends one details job with the details
// placed on it, and the worker draws each with its title bubble. Expected: the bubble reads "3" over "A5.0", the title
// in capitals and `SCALE: 3" = 1'-0"`; the 12" × 6" profile at 3" is 3" × 1 1/2" on paper at its stored spot (0.5, 0.5).
describe('EZD-810 details sheet job', () => {
  const D = 'd0000000-0000-4000-8000-000000000003';
  const L = 'd0000000-0000-4000-8000-0000000000aa';
  const S = 'd0000000-0000-4000-8000-0000000000bb';
  const detail = (placement: { sheet: string; position: { x: number; y: number } } | null) => ({
    type: 'detail',
    data: {
      ...newDetailData({ number: 3, title: 'Floating shelf at range wall', scale: '3', start: 'blank', layerId: L, layerName: 'Layer 1' }),
      shapes: [{ id: S, kind: 'rectangle', role: 'cut', layer: L, a: { x: 0, y: 0 }, b: { x: 12, y: 6 } }],
      placement,
    },
  });
  const model = (placement: Parameters<typeof detail>[0]) =>
    new Map([...boardPiecesModel(), [D, { ...detail(placement), schemaVersion: CURRENT_SCHEMA_VERSION }]]);

  it('only the sheet a detail is placed on sends the job', () => {
    const on = model({ sheet: 'A5.0', position: { x: 0.5, y: 0.5 } });
    expect(sheetDetailsJobInput(req('A5.0', { objects: on, size: '24x36' }))?.details.details.map((o) => o.id)).toEqual([D]);
    expect(sheetDetailsJobInput(req('A4.0', { objects: on, size: '24x36' }))).toBeNull();
    expect(sheetDetailsJobInput(req('A5.0', { objects: model(null), size: '24x36' }))).toBeNull();
  });

  it('the worker draws the detail at its spot with its title bubble', () => {
    const on = model({ sheet: 'A5.0', position: { x: 0.5, y: 0.5 } });
    const svg = sheetJob(sheetDetailsJobInput(req('A5.0', { objects: on, size: '24x36' }))!);
    expect(svg.shown).toEqual([D]);
    expect(svg.markup).toContain(`data-detail-id="${D}"`);
    const texts = [...svg.markup.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]);
    expect(texts).toEqual(expect.arrayContaining(['3', 'A5.0', 'FLOATING SHELF AT RANGE WALL', 'SCALE: 3&quot; = 1&#39;-0&quot;']));
    expect(svg.markup).toMatch(/x1="(0\.5|3\.5)" y1="0\.5" x2="(3\.5|0\.5)" y2="0\.5"[^>]*data-object-id="d0000000-0000-4000-8000-0000000000bb"/);
  });

  it('the renderer joins the details job into A5.0 even with no viewport there', async () => {
    const on = model({ sheet: 'A5.0', position: { x: 0.5, y: 0.5 } });
    const svg = await createSheetRenderer(async (input) => sheetJob(input)).render(req('A5.0', { objects: on, size: '24x36' }));
    expect(svg?.markup).toContain(`data-detail-id="${D}"`);
  });
});
