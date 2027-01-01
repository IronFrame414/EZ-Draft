// EZD-3087 AC-EZD-3087-1 to -3 (spec additions 2026-12-19-model-2-5d-build-spec.md "Every sheet carries" "Legend on
// discipline sheets: each symbol used on the sheet, its name and count"; ticket "the number of items drawn on that
// sheet with that symbol, counted from the sheet's own drawing ... A stacked symbol counts once. Other sheets' keys are
// not changed"). Each E-1 / P-1 key is worked out from the object ids of the sheet's real drawing
// (lazy/electrical-sheet, lazy/plumbing-sheet), as the preview's sheet job and the PDF give them. Expected counts are
// the numbers of items the fixtures place (AC-EZD-3087-1: 5 receptacles, 2 GFCI receptacles, 3 switches, 4 recessed
// lights); labels are the system library's (packages/geometry drawing/symbol-key.ts).
import { CURRENT_SCHEMA_VERSION, type StoredObject } from '@ezdraft/geometry';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { createModelStore } from '../../editor/model/model-store';
import type { Objects } from '../../editor/model/patches';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { MessagesProvider } from '../../lib/messages';
import { defaultSheetSet, type SheetSetSummary } from '../../lib/sheets/sheet-set';
import { catalogFor } from '../../server/messages/catalog';
import { electricalViewportDrawingList } from '../electrical-sheet';
import { plumbingViewportDrawingList } from '../plumbing-sheet';
import type { SheetRenderer } from '../sheets';
import { SheetsCanvas } from './SheetsCanvas';
import { sheetSymbolKey } from './sheet-key';
import { createSheetsScreen } from './sheets-screen-store';

const PROJECT = '00000000-0000-4000-8000-000000000001';
const F1 = '11111111-1111-4111-8111-111111111111';
const F2 = '22222222-2222-4222-8222-222222222222';
const EVERY_SHEET = { kind: 'permit' as const, keyPlacement: 'every_sheet' as const };

const id = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const floor = (name: string, order: number): ObjectValue => ({
  type: 'floor',
  schemaVersion: CURRENT_SCHEMA_VERSION,
  data: { name, order },
});
const device = (kind: string, level: string, x: number, y = 0): ObjectValue => ({
  type: 'device',
  schemaVersion: CURRENT_SCHEMA_VERSION,
  data: { geometry: { point: { x, y } }, status: 'new', level, attributes: { kind } },
});
const fixture = (kind: string, level: string, x: number): ObjectValue => ({
  type: 'fixture',
  schemaVersion: CURRENT_SCHEMA_VERSION,
  data: {
    geometry: { center: { x, y: 120 }, axis: { x: 1, y: 0 } },
    status: 'new',
    level,
    attributes: { kind, width: 30, depth: 24 },
  },
});

// AC-EZD-3087-1's E-1: 5 duplex receptacles, 2 GFCI receptacles, 3 switches and 4 recessed lights, 24" apart.
function kitchen(): Map<string, ObjectValue> {
  const m = new Map<string, ObjectValue>([[F1, floor('Floor 1', 1)]]);
  let n = 1;
  const add = (kind: string, count: number) => {
    for (let i = 0; i < count; i++, n++) m.set(id(n), device(kind, F1, n * 24));
  };
  add('receptacle_duplex', 5);
  add('receptacle_gfci', 2);
  add('switch_single', 3);
  add('recessed_light', 4);
  return m;
}

const stored = (objects: Objects): StoredObject[] =>
  [...objects].map(([oid, v]) => ({ id: oid, type: v.type, schema_version: v.schemaVersion, data: v.data as never }));

// The object ids the sheet's own drawing holds, as the sheet job's SheetSvg.shown lists them.
const drawnIds = (objects: Objects, sheet: 'E' | 'P', level: string) => {
  const list =
    sheet === 'E'
      ? electricalViewportDrawingList(stored(objects), level, 'proposed')
      : plumbingViewportDrawingList(stored(objects), level, 'proposed');
  return [...new Set(list.items.map((i) => i.objectId))];
};

const keyOf = (objects: Objects, sheet: string, level: string) =>
  sheetSymbolKey(EVERY_SHEET, sheet, objects, { drawn: drawnIds(objects, sheet.startsWith('P') ? 'P' : 'E', level) });

// Each row's label and count.
const legend = (objects: Objects, sheet: string, level: string) => {
  const key = keyOf(objects, sheet, level);
  return Object.fromEntries((key?.symbols ?? []).map((s) => [s.label, key?.counts?.[s.id]]));
};

describe('EZD-3087 legend with the count of each symbol', () => {
  it('AC-EZD-3087-1: E-1 lists the four symbols with their names and the counts 5, 2, 3 and 4', () => {
    expect(legend(kitchen(), 'E-1', F1)).toEqual({
      'Duplex receptacle': 5,
      'GFCI receptacle': 2,
      Switch: 3,
      'Recessed light': 4,
    });
  });

  it('AC-EZD-3087-2: a symbol with no item on the sheet has no row; deleting one receptacle makes its count 4', () => {
    const objects = kitchen();
    // A toilet on the floor is not drawn on E-1, so E-1 has no toilet row.
    objects.set(id(100), fixture('toilet', F1, 300));
    const key = keyOf(objects, 'E-1', F1);
    expect(key?.symbols.map((s) => s.id)).not.toContain('fixture.toilet');
    expect(key?.symbols).toHaveLength(4);
    expect(Object.keys(key?.counts ?? {}).sort()).toEqual(key?.symbols.map((s) => s.id).sort());

    objects.delete(id(1));
    expect(legend(objects, 'E-1', F1)['Duplex receptacle']).toBe(4);
  });

  it('AC-EZD-3087-3: two symbols stacked at the same spot each count once', () => {
    const objects = new Map<string, ObjectValue>([
      [F1, floor('Floor 1', 1)],
      [id(1), device('receptacle_duplex', F1, 48, 48)],
      [id(2), device('switch_single', F1, 48, 48)],
    ]);
    expect(legend(objects, 'E-1', F1)).toEqual({ 'Duplex receptacle': 1, Switch: 1 });
    // Two receptacles at one spot are two items: each counts once, 2 in all.
    objects.set(id(3), device('receptacle_duplex', F1, 48, 48));
    expect(legend(objects, 'E-1', F1)).toEqual({ 'Duplex receptacle': 2, Switch: 1 });
  });

  it("AC-EZD-3087-3: the second floor's sheet (E-2) counts only that floor's items", () => {
    const objects = kitchen();
    objects.set(F2, floor('Floor 2', 2));
    objects.set(id(200), device('receptacle_duplex', F2, 24));
    objects.set(id(201), device('receptacle_duplex', F2, 48));
    objects.set(id(202), device('ceiling_fan', F2, 96));
    expect(legend(objects, 'E-2', F2)).toEqual({ 'Duplex receptacle': 2, 'Ceiling fan': 1 });
    expect(legend(objects, 'E-1', F1)['Duplex receptacle']).toBe(5);
  });

  it('P-1 lists its plumbing items with their counts, and no electrical item', () => {
    const objects = kitchen();
    objects.set(id(100), fixture('toilet', F1, 300));
    objects.set(id(101), fixture('toilet', F1, 360));
    objects.set(id(102), fixture('lavatory', F1, 420));
    const p1 = legend(objects, 'P-1', F1);
    expect(p1).toEqual({ Toilet: 2, Lavatory: 1 });
  });

  it("other sheets' keys are not changed: A-2 lists its symbols with no counts", () => {
    const objects = kitchen();
    const key = sheetSymbolKey(EVERY_SHEET, 'A-2', objects, { drawn: [] });
    expect(key?.symbols.map((s) => s.id).sort()).toEqual([
      'device.receptacle_duplex',
      'device.receptacle_gfci',
      'device.recessed_light',
      'device.switch_single',
    ]);
    expect(key?.counts).toBeUndefined();
  });
});

// The Sheets preview: the key reads the ids the sheet job's drawing holds (SheetSvg.shown) and prints each count.
describe('EZD-3087 the preview prints the counts', () => {
  const sets: SheetSetSummary[] = [
    { id: null, kind: 'permit', size: '24x36', keyPlacement: 'every_sheet', lastIssuedVersionId: null, sheets: defaultSheetSet([]) },
  ];
  const flush = () => new Promise((r) => setTimeout(r, 0));
  const html = (screen: ReturnType<typeof createSheetsScreen>) =>
    renderToStaticMarkup(
      <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
        <SheetsCanvas screen={screen} />
      </MessagesProvider>,
    );
  const counts = (markup: string) =>
    Object.fromEntries([...markup.matchAll(/data-symbol="([^"]+)" data-count="(\d+)"/g)].map((m) => [m[1], Number(m[2])]));

  it('E-1 shows 5, 2, 3 and 4 beside its rows; a deleted receptacle shows 4 on the next draw; A-2 shows none', async () => {
    const store = createModelStore({ objects: kitchen() });
    // The stub draws E-1 as the sheet job does and lists the ids its drawing holds.
    const renderer: SheetRenderer = {
      render: vi.fn(async (r: { objects: Objects }) => ({ markup: '', shown: drawnIds(r.objects, 'E', F1) })),
      dispose: vi.fn(),
    };
    const fetchSets = async () => new Response(JSON.stringify({ sets }), { status: 200 });
    const screen = createSheetsScreen(PROJECT, fetchSets, { loadRenderer: async () => renderer });
    await screen.load();
    screen.setModel(store);
    screen.open('E-1');
    screen.setShown(true);
    await flush();
    let page = html(screen);
    expect(counts(page)).toEqual({
      'device.receptacle_duplex': 5,
      'device.switch_single': 3,
      'device.receptacle_gfci': 2,
      'device.recessed_light': 4,
    });
    expect(page).toContain('data-testid="symbol-key-count"');

    store.applyEdit([{ id: id(1), value: null }]);
    await flush();
    page = html(screen);
    expect(counts(page)['device.receptacle_duplex']).toBe(4);

    screen.open('A-2');
    await flush();
    page = html(screen);
    expect(page).toContain('data-symbol="device.receptacle_duplex"');
    expect(page).not.toContain('data-count=');
  });
});
