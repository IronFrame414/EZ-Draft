// EZD-2177 AC-EZD-2177-1, AC-EZD-2177-2 (09h Key "each set shows only the symbols and abbreviations used"; audit
// 2026-12-17 N4 "a second-floor plan sheet with a ceiling fan only on floor 2 lists the fan; the first-floor sheet does
// not"): on a two-floor project each plan sheet's key lists the symbols its own viewports draw (each viewport's floor
// and view), in the Sheets preview and in the PDF. Symbol ids are the system library's (packages/geometry
// drawing/symbol-key.ts SYSTEM_SYMBOLS: `device.<kind>`, `wall.<status>`).
import { CURRENT_SCHEMA_VERSION, type StoredObject } from '@ezdraft/geometry';
import { describe, expect, it, vi } from 'vitest';
import { createModelStore } from '../../editor/model/model-store';
import type { Objects } from '../../editor/model/patches';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { defaultSheetSet, defaultSheetSetData, type SheetSetSummary } from '../../lib/sheets/sheet-set';
import { withCoverSheet } from '../../server/jobs/pdf-export/cover-print';
import type { PdfSheet } from '../../server/jobs/pdf-export/write-pdf';
import type { SheetRenderer } from '../sheets';
import { sheetSymbolKey } from './sheet-key';
import { createSheetsScreen } from './sheets-screen-store';

const PROJECT = '00000000-0000-4000-8000-000000000001';
const F1 = '11111111-1111-4111-8111-111111111111';
const F2 = '22222222-2222-4222-8222-222222222222';
const OUTLET = '00000000-0000-4000-8000-0000000000a1';
const FAN = '00000000-0000-4000-8000-0000000000a2';
const DEMO_WALL = '00000000-0000-4000-8000-0000000000b1';
const SET_ID = '00000000-0000-4000-8000-0000000000d1';

const FAN_ID = 'device.ceiling_fan';
const OUTLET_ID = 'device.receptacle_duplex';

const floor = (name: string, order: number): ObjectValue => ({
  type: 'floor',
  schemaVersion: CURRENT_SCHEMA_VERSION,
  data: { name, order },
});
const device = (kind: string, level: string, x: number): ObjectValue => ({
  type: 'device',
  schemaVersion: CURRENT_SCHEMA_VERSION,
  data: { geometry: { point: { x, y: 0 } }, status: 'new', level, attributes: { kind } },
});
const wall = (status: 'existing' | 'demo' | 'new', level: string): ObjectValue => ({
  type: 'wall',
  schemaVersion: CURRENT_SCHEMA_VERSION,
  data: {
    geometry: { start: { x: 0, y: 0 }, end: { x: 144, y: 0 } },
    status,
    level,
    attributes: {
      thickness: 4.5,
      thicknessSide: 'right',
      height: 96,
      topCutToCeiling: false,
      bearing: false,
      layers: [
        { material: 'drywall', thickness: 0.5 },
        { material: 'stud', thickness: 3.5 },
        { material: 'drywall', thickness: 0.5 },
      ],
    },
  },
});

// Floor 1 has an outlet (new); floor 2 has a ceiling fan (new) and a wall marked Demo.
const house = (): Objects =>
  new Map<string, ObjectValue>([
    [F1, floor('Floor 1', 1)],
    [F2, floor('Floor 2', 2)],
    [OUTLET, device('receptacle_duplex', F1, 0)],
    [FAN, device('ceiling_fan', F2, 48)],
    [DEMO_WALL, wall('demo', F2)],
  ]);

const EVERY_SHEET = { kind: 'permit' as const, keyPlacement: 'every_sheet' as const };
const ids = (objects: Objects, sheet: string, set: Parameters<typeof sheetSymbolKey>[0] = EVERY_SHEET) =>
  (sheetSymbolKey(set, sheet, objects)?.symbols ?? []).map((s) => s.id);

// AC-EZD-2177-3: these tests run in the gate's unit step.
describe('EZD-2177 each plan sheet keys its own viewports', () => {
  it('AC-EZD-2177-1, AC-EZD-2177-2: A3.1 (floor 2) lists the fan and not the outlet; A3.0 (floor 1) the outlet and not the fan', () => {
    const objects = house();
    expect(ids(objects, 'A3.0')).toEqual([OUTLET_ID]);
    expect(ids(objects, 'A3.1')).toContain(FAN_ID);
    expect(ids(objects, 'A3.1')).not.toContain(OUTLET_ID);
  });

  it("the further floor's electrical layout (E2.0) and RCP (A6.1) key floor 2", () => {
    const objects = house();
    expect(ids(objects, 'E1.0')).toEqual([OUTLET_ID]);
    expect(ids(objects, 'E2.0')).toContain(FAN_ID);
    expect(ids(objects, 'E2.0')).not.toContain(OUTLET_ID);
    expect(ids(objects, 'A6.1')).toEqual([FAN_ID]);
    expect(ids(objects, 'A6.0')).not.toContain(FAN_ID);
  });

  it("each view keys the statuses it draws: Existing draws the Demo wall as existing, Demo as demo, Proposed leaves it out", () => {
    const objects = house();
    // A1.1 Existing: no new fan; the Demo wall draws as an existing wall.
    expect(ids(objects, 'A1.1')).toEqual(['wall.existing']);
    // A2.1 Demo: the Demo wall is marked demo; the new fan is not drawn.
    expect(ids(objects, 'A2.1')).toEqual(['wall.demo']);
    // A3.1 Proposed: what stays and what is built, so the fan and no Demo wall.
    expect(ids(objects, 'A3.1')).toEqual([FAN_ID]);
  });

  it("a sheet whose stored viewport names floor 2 keys floor 2, from the set's data or the live sheet_set object", () => {
    const viewports = [{ id: '00000000-0000-4000-8000-0000000000e1', sheet: 'A3.0', kind: 'plan' as const, level: F2, view: 'proposed' as const, scale: '1/4' as const }];
    const objects = house();
    expect(ids(objects, 'A3.0', { ...EVERY_SHEET, viewports, viewportSheets: ['A3.0'] })).toEqual([FAN_ID]);

    const live = new Map(objects);
    live.set(SET_ID, {
      type: 'sheet_set',
      schemaVersion: CURRENT_SCHEMA_VERSION,
      data: { ...defaultSheetSetData('permit'), keyPlacement: 'every_sheet', viewports, viewportSheets: ['A3.0'] },
    });
    expect(ids(live, 'A3.0')).toEqual([FAN_ID]);
  });

  it('AC-EZD-2177-2: the PDF prints each plan page with its own floor\'s key', async () => {
    const stored: StoredObject[] = [...house()].map(([id, v]) => ({
      id,
      type: v.type,
      schema_version: v.schemaVersion,
      data: v.data as never,
    }));
    const pages = new Map<string, PdfSheet>([
      ['A3.0', {} as PdfSheet],
      ['A3.1', {} as PdfSheet],
    ]);
    await withCoverSheet(pages, {
      data: { ...defaultSheetSetData('permit'), keyPlacement: 'every_sheet' },
      sheets: [],
      objects: stored,
      titleBlock: null,
      notes: null,
    });
    const printed = (n: string) => (pages.get(n)?.symbolKey?.key.symbols ?? []).map((s) => s.id);
    expect(printed('A3.0')).toEqual([OUTLET_ID]);
    expect(printed('A3.1')).toEqual([FAN_ID]);
  });

  it("AC-EZD-2177-1: the Sheets preview keys the open sheet's floor", async () => {
    const sets: SheetSetSummary[] = [
      { id: null, kind: 'permit', size: '24x36', keyPlacement: 'every_sheet', lastIssuedVersionId: null, sheets: defaultSheetSet([]) },
    ];
    const renderer: SheetRenderer = { render: vi.fn(async () => ({ markup: '', shown: [] })), dispose: vi.fn() };
    const fetchSets = async () => new Response(JSON.stringify({ sets }), { status: 200 });
    const screen = createSheetsScreen(PROJECT, fetchSets, { loadRenderer: async () => renderer });
    await screen.load();
    screen.setModel(createModelStore({ objects: house() }));
    screen.setShown(true);
    const keyed = async (sheet: string) => {
      screen.open(sheet);
      await new Promise((r) => setTimeout(r, 0));
      return (screen.get().key?.key.symbols ?? []).map((s) => s.id);
    };
    expect(await keyed('A3.0')).toEqual([OUTLET_ID]);
    expect(await keyed('A3.1')).toEqual([FAN_ID]);
  });
});
