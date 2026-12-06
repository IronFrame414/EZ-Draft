// EZD-738 (AC-EZD-738-1, -2; Q-0763; Q-0780; P-126, P-174 via EZD-730): what the trade sheets draw. Expected values
// come from the spec: d.f.u. from P-126 (toilet 3, sink 2), trap sizes from P-174 (sink 1-1/2") and P-140 (toilet 3"),
// the total counts New fixtures only (P-126 "added load"); the equipment schedule lists the air handler and the
// condenser with their status, floor and plan size and nothing about load or sizing (Q-0780).
import { describe, expect, it } from 'vitest';
import { viewportDrawingList } from '../../workers/sheet-job';
import { mechanicalViewportDrawingList } from '../../lazy/mechanical-sheet';
import { plumbingViewportDrawingList } from '../../lazy/plumbing-sheet';
import { tileWallDrawings } from '../../lazy/tile-sheet';
import { sheetDrawingArea, type SheetFloor } from './sheet-set';
import {
  EQUIPMENT_TABLE_HEADERS,
  RISER_TABLE_OBJECT_ID,
  equipmentRows,
  equipmentSheetFor,
  riserSheetFor,
  riserTableRows,
  tileSheetLevel,
  tileSheetPlan,
} from './trade-tables';
import {
  AIR_HANDLER_ID,
  CONDENSER_ID,
  DUCT_ID,
  FLOOR_ID,
  FLOOR_TILE_ID,
  RETURN_ID,
  SINK_ID,
  SUPPLY_ID,
  WALL_TILE_ID,
  allTrades,
  base,
  sink,
  toilet,
} from './trade-fixtures';

const floors: SheetFloor[] = [{ id: FLOOR_ID, name: 'Floor 1' }];
const ids = (items: readonly { objectId: string }[]) => new Set(items.map((i) => i.objectId));
const texts = (items: readonly { kind: string }[]) =>
  items.flatMap((i) => (i.kind === 'text' ? [(i as unknown as { text: string }).text] : []));

describe('EZD-738 P2.0 riser diagram + fixture units', () => {
  it('lists each fixture on the riser with its floor, d.f.u. and trap, then the New total (P-126, P-174, P-140)', () => {
    expect(riserTableRows(allTrades(), floors)).toEqual([
      ['Sink', 'New', 'Floor 1', '2', '1-1/2"'],
      ['Toilet', 'New', 'Floor 1', '3', '3"'],
      ['TOTAL DFU ADDED (NEW)', '', '', '5', ''],
    ]);
  });

  it('an Existing fixture is listed but not added to the total', () => {
    expect(riserTableRows([...base, sink('existing'), toilet()], floors).at(-1)).toEqual([
      'TOTAL DFU ADDED (NEW)',
      '',
      '',
      '3',
      '',
    ]);
  });

  it('prints on the riser sheet only: the diagram above the table, inside the drawing area', () => {
    const drawn = riserSheetFor('P2.0', '24x36', allTrades(), floors);
    expect(drawn).toHaveLength(2);
    const [diagram, table] = drawn;
    expect(ids(diagram!.list.items).has(SINK_ID)).toBe(true);
    expect(ids(table!.list.items)).toEqual(new Set([RISER_TABLE_OBJECT_ID]));
    expect(diagram!.area.y + diagram!.area.height).toBeLessThan(table!.area.y);
    const area = sheetDrawingArea('24x36');
    expect(table!.area.y + table!.area.height).toBeCloseTo(area.y + area.height, 9);
    expect(diagram!.scale).toBeLessThanOrEqual(1);
    expect(riserSheetFor('P1.0', '24x36', allTrades(), floors)).toEqual([]);
    expect(riserSheetFor('P2.0', '24x36', base, floors)).toEqual([]);
  });
});

describe('M2.0 equipment schedule (AC-EZD-738-2)', () => {
  it('lists the air handler and the condenser, not the registers', () => {
    expect(equipmentRows(allTrades(), floors)).toEqual([
      ['Air handler', 'New', 'Floor 1', '24" x 24"'],
      ['Condenser', 'Existing', 'Floor 1', '30" x 30"'],
    ]);
  });

  it('has no load or sizing column (Q-0780)', () => {
    const drawn = equipmentSheetFor('M2.0', '24x36', allTrades(), floors);
    expect(drawn).toHaveLength(1);
    const words = texts(drawn[0]!.list.items).join(' ').toUpperCase();
    expect(words).toContain('EQUIPMENT SCHEDULE');
    for (const h of EQUIPMENT_TABLE_HEADERS) expect(words).toContain(h.toUpperCase());
    for (const w of ['BTU', 'TON', 'LOAD', 'CFM', 'SEER', 'CAPACITY', 'MANUAL J']) expect(words).not.toContain(w);
    expect(equipmentSheetFor('M1.0', '24x36', allTrades(), floors)).toEqual([]);
  });
});

describe('M1.0 mechanical layout (AC-EZD-738-2)', () => {
  it('draws the equipment, the registers and the duct run', () => {
    const list = mechanicalViewportDrawingList(allTrades(), FLOOR_ID, 'proposed');
    const drawn = ids(list.items);
    for (const id of [AIR_HANDLER_ID, CONDENSER_ID, SUPPLY_ID, RETURN_ID, DUCT_ID]) expect(drawn.has(id), id).toBe(true);
    expect(texts(list.items)).toEqual(expect.arrayContaining(['AH', 'CU', '8"Ø']));
  });

  it('the plain plan draws none of them', () => {
    const drawn = ids(viewportDrawingList(allTrades(), FLOOR_ID, 'proposed').items);
    for (const id of [AIR_HANDLER_ID, SUPPLY_ID, DUCT_ID]) expect(drawn.has(id)).toBe(false);
  });
});

describe('P1.0 plumbing layout', () => {
  it('adds the sink\'s supply and drain locations to the plan', () => {
    const count = (items: readonly { objectId: string }[]) => items.filter((i) => i.objectId === SINK_ID).length;
    const plain = count(viewportDrawingList(allTrades(), FLOOR_ID, 'proposed').items);
    const plumbing = count(plumbingViewportDrawingList(allTrades(), FLOOR_ID, 'proposed').items);
    // Hot, drain and cold: three diamonds of four sides each (EZD-729).
    expect(plumbing - plain).toBe(12);
  });
});

describe('A7.0 tile layout', () => {
  it('the plan viewport draws the floor tile cuts', () => {
    expect(ids(viewportDrawingList(allTrades(), FLOOR_ID, 'proposed').items).has(FLOOR_TILE_ID)).toBe(true);
  });

  it('draws the tiled wall as its elevation with the tile over it, under the plan', () => {
    expect(tileSheetLevel('A7.0', floors)).toBe(FLOOR_ID);
    const walls = tileWallDrawings(allTrades(), FLOOR_ID, '24x36');
    expect(walls).toHaveLength(1);
    const w = walls[0]!;
    expect(ids(w.list.items).has(WALL_TILE_ID)).toBe(true);
    expect(texts(w.list.items)).toContain('ELEVATION A');
    // 09h elevations at 1/2" = 1'-0", or smaller to fit.
    expect(w.scale).toBeLessThanOrEqual(0.5 / 12);
    const plan = tileSheetPlan('24x36', 1);
    expect(plan.walls).not.toBeNull();
    expect(w.area.y).toBeGreaterThanOrEqual(plan.walls!.y);
    expect(plan.drawing.y + plan.drawing.height).toBeLessThan(plan.walls!.y);
    expect(tileSheetPlan('24x36', 0)).toEqual({ drawing: sheetDrawingArea('24x36'), walls: null });
  });

  it('a floor with no wall tile has no elevations', () => {
    expect(tileWallDrawings([...base], FLOOR_ID, '24x36')).toEqual([]);
  });
});

// The Sheets screen's preview (R7): the renderer's jobs for each trade sheet, drawn by the sheet worker.
describe('sheet preview', () => {
  const objects = new Map(
    allTrades().map((o) => [o.id, { type: o.type, schemaVersion: o.schema_version, data: o.data as Record<string, unknown> }]),
  );
  const plan = { kind: 'plan' as const, level: null, view: 'proposed' as const, scale: '1/4' as const };
  const draw = async (sheet: string, viewports: (typeof plan)[]) => {
    const { sheetJobInputs, sheetTradeJobInputs } = await import('../../lazy/sheets/renderer');
    const { runSheetJob } = await import('../../workers/sheet-job');
    const request = { objects, size: '24x36' as const, sheet, viewports };
    const inputs = [...sheetJobInputs(request), ...sheetTradeJobInputs(request)];
    const svgs = await Promise.all(inputs.map((i) => runSheetJob(i)));
    return { inputs, markup: svgs.map((s) => s.markup).join('') };
  };

  it('M1.0 draws the mechanical layout through its lazy module', async () => {
    const { inputs, markup } = await draw('M1.0', [plan]);
    expect(inputs).toEqual([expect.objectContaining({ mechanical: true })]);
    for (const id of [AIR_HANDLER_ID, SUPPLY_ID, DUCT_ID]) expect(markup).toContain(`data-object-id="${id}"`);
  });

  it('P1.0 draws the plumbing layout; P2.0 the riser and its table; M2.0 the schedule', async () => {
    expect((await draw('P1.0', [plan])).inputs).toEqual([expect.objectContaining({ plumbing: true })]);
    const p2 = await draw('P2.0', []);
    expect(p2.markup).toContain(`data-object-id="${RISER_TABLE_OBJECT_ID}"`);
    expect(p2.markup).toContain('TOTAL DFU ADDED (NEW)');
    const m2 = await draw('M2.0', []);
    expect(m2.markup).toContain('EQUIPMENT SCHEDULE');
    expect(m2.markup).toContain('Air handler');
  });

  it('A7.0 draws its plan above the tiled wall elevation', async () => {
    const { inputs, markup } = await draw('A7.0', [plan]);
    expect(inputs).toHaveLength(2);
    expect(markup).toContain(`data-object-id="${FLOOR_TILE_ID}"`);
    expect(markup).toContain(`data-object-id="${WALL_TILE_ID}"`);
    const planInput = inputs[0] as { area: { y: number; height: number } };
    const walls = tileSheetPlan('24x36', 1).walls!;
    expect(planInput.area.y + planInput.area.height).toBeLessThan(walls.y);
  });
});

// EZD-661 AC-EZD-661-3 (Settled "Floor drain in the plumbing diagram": listed with a 2 in. trap (P-174 "floor drain
// 2 in."); its d.f.u. is not in the catalog, so the d.f.u. cell is blank and not added to totals): a New sink (2) and a
// New floor drain total 2.
describe('EZD-661 floor drain in the riser table', () => {
  it('is a row with no d.f.u. and its 2" trap, not added to the total', () => {
    const drain = {
      ...sink(),
      id: '5a1b2c3d-0661-4e00-8a00-000000000661',
      data: {
        geometry: { center: { x: 60, y: 50 }, axis: { x: 1, y: 0 } },
        status: 'new',
        level: FLOOR_ID,
        attributes: { kind: 'floor_drain', width: 6, depth: 6 },
      },
    };
    expect(riserTableRows([...base, sink(), drain], floors)).toEqual([
      ['Sink', 'New', 'Floor 1', '2', '1-1/2"'],
      ['Floor drain', 'New', 'Floor 1', '—', '2"'],
      ['TOTAL DFU ADDED (NEW)', '', '', '2', ''],
    ]);
  });
});
