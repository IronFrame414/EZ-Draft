// EZD-913 (AC-EZD-913-1 "An exported DXF re-parsed by the app's parser contains the model's walls and sheet linework";
// vault/build/assumptions/EZD-913.md Settled "What is written", "Sheets", "Test numbers"): the DXF is read back with
// the EZD-901a reader (reference-dxf parseReferenceDxf, the one parser of the app).
//
// Fixture: the 12' x 10' synthetic room (fixtures/synthetic/room-12x10): four existing walls 4.5" thick on one floor,
// no openings, rooms or dimensions. Expected counts are hand-derived from the drawing list's documented item shapes
// (packages/geometry drawing/build.ts): a wall with no openings is one piece, drawn as one closed outline (a `fill`)
// and its two faces (`line`s), with no end caps. So the model holds 4 LWPOLYLINEs and 8 LINEs on EZ-EXIST, and a sheet
// that draws the plan holds the same plus its border (one closed LWPOLYLINE on EZ-SHEET). At 1/4" = 1'-0" (09h plan
// scale) the 144" wall is 3" long on paper and the block is inserted at 48x, so it is 144" again in model space.
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { StoredObject } from '@ezdraft/geometry';
import { parseReferenceDxf } from '../reference-dxf/convert';
import { viewportDrawingList } from '../../../workers/sheet-job';
import { cadDxf, cadFileName, cadLevel } from './run';
import { SHEET_GAP_IN, sheetBlockName, writeDxf } from './write-dxf';

// EZD-701: the default permit set of a project with no Reflected ceiling plan box (as the EZD-715 export test).
const DEFAULT_PERMIT_SHEETS = ['A0.0', 'A1.0', 'A2.0', 'A3.0', 'A4.0', 'A5.0', 'E1.0', 'E2.0', 'R1.0'];

const FLOOR = '0f000000-0000-4000-8000-000000000001';
const FLOOR_2 = '0f000000-0000-4000-8000-000000000002';

const wall = (start: { x: number; y: number }, end: { x: number; y: number }, level = FLOOR): StoredObject => ({
  id: randomUUID(),
  type: 'wall',
  schema_version: 1,
  data: {
    geometry: { start, end },
    status: 'existing',
    level,
    attributes: { thickness: 4.5, thicknessSide: 'right', height: 96, topCutToCeiling: false, bearing: false },
  },
});

const floor = (id: string, name: string, order: number): StoredObject => ({
  id,
  type: 'floor',
  schema_version: 1,
  data: { name, order },
});

// The 12' x 10' room: 144" x 120", corners at the origin.
const ROOM: StoredObject[] = [
  floor(FLOOR, 'First floor', 1),
  wall({ x: 0, y: 0 }, { x: 144, y: 0 }),
  wall({ x: 144, y: 0 }, { x: 144, y: 120 }),
  wall({ x: 144, y: 120 }, { x: 0, y: 120 }),
  wall({ x: 0, y: 120 }, { x: 0, y: 0 }),
];

type Ent = {
  type: string;
  layer?: string;
  name?: string;
  shape?: boolean;
  xScale?: number;
  yScale?: number;
  position?: { x: number; y: number };
  vertices?: { x: number; y: number }[];
};
type Parsed = {
  header?: Record<string, unknown>;
  entities?: Ent[];
  blocks?: Record<string, { entities?: Ent[] }>;
};

const read = (text: string) => parseReferenceDxf(text) as unknown as Parsed;
const count = (list: Ent[] | undefined, type: string, layer: string) =>
  (list ?? []).filter((e) => e.type === type && e.layer === layer).length;

describe('EZD-913 DXF writer', () => {
  const model = viewportDrawingList(ROOM, FLOOR);
  // One sheet, A1.0, drawing the plan at 1/4" = 1'-0" in a 20" x 12" area of a 24x36 sheet.
  const sheet = {
    number: 'A1.0',
    planScale: 1 / 48,
    viewports: [{ list: model, scale: 1 / 48, area: { x: 2, y: 2, width: 20, height: 12 } }],
  };
  const text = writeDxf({ size: '24x36', model, modelScale: 1 / 48, sheets: [sheet], statusOf: () => 'existing' });
  const parsed = read(text);

  it('AC-EZD-913-1 the model space holds the four walls: 4 closed outlines and 8 faces on EZ-EXIST', () => {
    const top = parsed.entities!.filter((e) => e.type !== 'INSERT');
    expect(count(top, 'LWPOLYLINE', 'EZ-EXIST')).toBe(4);
    expect(count(top, 'LINE', 'EZ-EXIST')).toBe(8);
    expect(top).toHaveLength(12);
    expect(top.filter((e) => e.type === 'LWPOLYLINE').every((e) => e.shape === true)).toBe(true);
  });

  it('AC-EZD-913-1 the sheet block holds its linework: the border, the 4 outlines and the 8 faces', () => {
    const block = parsed.blocks![sheetBlockName('A1.0')];
    expect(block).toBeDefined();
    expect(count(block!.entities, 'LWPOLYLINE', 'EZ-SHEET')).toBe(1);
    expect(count(block!.entities, 'LWPOLYLINE', 'EZ-EXIST')).toBe(4);
    expect(count(block!.entities, 'LINE', 'EZ-EXIST')).toBe(8);
    expect(block!.entities).toHaveLength(13);
  });

  it('the plan on the sheet is 1/4" = 1\'-0" and the insert scales it back 1:1 below the model', () => {
    const block = parsed.blocks![sheetBlockName('A1.0')]!;
    const walls = (list: Ent[] | undefined) =>
      (list ?? []).filter((e) => e.layer === 'EZ-EXIST' && e.type === 'LWPOLYLINE').flatMap((e) => e.vertices!);
    const box = (pts: { x: number; y: number }[]) => ({
      minX: Math.min(...pts.map((p) => p.x)),
      minY: Math.min(...pts.map((p) => p.y)),
      w: Math.max(...pts.map((p) => p.x)) - Math.min(...pts.map((p) => p.x)),
      h: Math.max(...pts.map((p) => p.y)) - Math.min(...pts.map((p) => p.y)),
    });
    const inModel = box(walls(parsed.entities));
    const onPaper = box(walls(block.entities));
    // The room is at least 144" x 120" (its inside faces) and the plan on paper is 1/48 of it, the same way up.
    expect(inModel.w).toBeGreaterThanOrEqual(144);
    expect(inModel.h).toBeGreaterThanOrEqual(120);
    expect(onPaper.w * 48).toBeCloseTo(inModel.w, 6);
    expect(onPaper.h * 48).toBeCloseTo(inModel.h, 6);
    const insert = parsed.entities!.find((e) => e.type === 'INSERT')!;
    expect(insert.name).toBe('SHEET A1.0');
    expect(insert.xScale).toBe(48);
    expect(insert.yScale).toBe(48);
    // Below the model's extents with a 24" gap: the 24" sheet height at 48x is 1152".
    expect(insert.position!.x).toBeCloseTo(inModel.minX, 6);
    expect(insert.position!.y).toBeCloseTo(inModel.minY - SHEET_GAP_IN - 24 * 48, 6);
  });

  it('writes AutoCAD 2007 text in inches ($ACADVER AC1021, $INSUNITS 1)', () => {
    expect(parsed.header!['$ACADVER']).toBe('AC1021');
    expect(parsed.header!['$INSUNITS']).toBe(1);
  });

  it('is the same text every time (safe to run twice)', () => {
    expect(writeDxf({ size: '24x36', model, modelScale: 1 / 48, sheets: [sheet], statusOf: () => 'existing' })).toBe(
      text,
    );
  });
});

// EZD-1119: buildSetPages reads R1.0's client-ready renders; a database that answers every read with no rows.
const noRows = (() => {
  const query: Record<string, unknown> = {};
  for (const m of ['select', 'eq', 'in', 'is', 'order', 'limit']) query[m] = () => query;
  query.then = (resolve: (v: unknown) => unknown) => resolve({ data: [], error: null });
  return { from: () => query } as never;
})();

describe('EZD-913 CAD run', () => {
  it('model space is the open floor; the permit set sheets are blocks inserted in order', async () => {
    const upper = [floor(FLOOR_2, 'Second floor', 2), wall({ x: 0, y: 0 }, { x: 60, y: 0 }, FLOOR_2)];
    const { text, sheets } = await cadDxf(noRows, {
      tenantId: randomUUID(),
      projectId: randomUUID(),
      objects: [...ROOM, ...upper],
      scopeTrades: [],
      level: FLOOR,
    });
    const parsed = read(text);
    // A second floor adds its own plan sheets (EZD-702b withFloorSheets) to the default set.
    expect(sheets).toEqual(expect.arrayContaining(DEFAULT_PERMIT_SHEETS));
    const top = parsed.entities!.filter((e) => e.type !== 'INSERT');
    expect(count(top, 'LWPOLYLINE', 'EZ-EXIST')).toBe(4);
    expect(count(top, 'LINE', 'EZ-EXIST')).toBe(8);
    expect(parsed.entities!.filter((e) => e.type === 'INSERT').map((e) => e.name)).toEqual(
      sheets.map((n) => `SHEET ${n}`),
    );
    for (const n of sheets) expect(parsed.blocks![`SHEET ${n}`]).toBeDefined();
    // A1.0, the existing plan, draws the first floor's room (EZD-715: A1.0 draws the existing wall).
    const a1 = parsed.blocks!['SHEET A1.0']!.entities;
    expect(count(a1, 'LWPOLYLINE', 'EZ-EXIST')).toBeGreaterThanOrEqual(4);
    expect(count(a1, 'LWPOLYLINE', 'EZ-SHEET')).toBe(1);
  });

  it('the open floor falls back to the lowest floor when none is chosen or it was deleted', () => {
    const objects = [floor(FLOOR_2, 'Second floor', 2), ...ROOM];
    expect(cadLevel(objects, null)).toBe(FLOOR);
    expect(cadLevel(objects, FLOOR_2)).toBe(FLOOR_2);
    expect(cadLevel(objects, randomUUID())).toBe(FLOOR);
    expect(cadLevel([], null)).toBeNull();
  });

  it('names the file "{address} CAD.dxf"', () => {
    expect(cadFileName(' 336 Golfview Rd ')).toBe('336 Golfview Rd CAD.dxf');
    expect(cadFileName('12/14 Main St')).toBe('12-14 Main St CAD.dxf');
  });
});
