// EZD-2244 AC-EZD-2244-1 to -3 (spec readiness audit 2027-01-02 R5; build spec "Every sheet carries" "Legend on
// discipline sheets: each symbol used on the sheet, its name and count"; "Flattened plan sheets" "A dishwasher is a
// cabinet box on the floor plan, a dedicated-circuit symbol on the electrical sheet, and a supply-and-drain tag on the
// plumbing sheet"). The sample kitchen's walls and cabinets with its own devices, fixtures and points taken out, then
// one device of every kind, the plumbing fixtures, a water and drain pair at one spot, a lone drain point, and a
// dishwasher placed from the catalog with the circuit, dedicated receptacle, water and drain its placing creates
// (EZD-3034). E-1 and P-1 are drawn by their real sheet code (lazy/electrical-sheet, lazy/plumbing-sheet), and the key
// is worked out from the ids the drawing holds, as the preview's sheet job and the PDF give them. Expected counts are
// the numbers of items this fixture places; labels are the library's (drawing/symbol-key.ts, drawing/symbols.ts).
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  cabinetPlanFootprint,
  CURRENT_SCHEMA_VERSION,
  DEVICE_KINDS,
  deviceMark,
  DEVICE_PLAN_SYMBOL,
  P1_FIXTURE_SYMBOLS,
  parseStoredObject,
  planSymbol,
  sampleKitchenModel,
  SYMBOL_NAMES,
  type DrawingItem,
  type DrawingList,
  type ModelObject,
  type StoredObject,
} from '@ezdraft/geometry';
import { createdItems } from '@ezdraft/geometry/appliance-items';
import { DEVICE_SYMBOL } from '../../editor/ceiling/detail-marks';
import type { Objects } from '../../editor/model/patches';
import type { SheetPlanSymbols } from '../../lib/sheets/catalog-symbols';
import { defaultSheetSetData, type Sheet } from '../../lib/sheets/sheet-set';
import { withCoverSheet } from '../../server/jobs/pdf-export/cover-print';
import { writePdf, type PdfSheet } from '../../server/jobs/pdf-export/write-pdf';
import { SHEET_LABEL_PT } from '../../workers/sheet-job';
import { electricalViewportDrawingList } from '../electrical-sheet';
import { plumbingViewportDrawingList } from '../plumbing-sheet';
import { sheetSymbolKey, type SheetKey } from './sheet-key';
import { SymbolKey } from './SymbolKey';

const lower = (s: string) => s.toLowerCase();
const EVERY_SHEET = { kind: 'permit' as const, keyPlacement: 'every_sheet' as const };
const parsed = (objects: readonly StoredObject[]): ModelObject[] =>
  objects.flatMap((o) => {
    const r = parseStoredObject(o);
    return r.ok ? [r.object] : [];
  });
const stored = (o: ModelObject): StoredObject => ({
  id: o.id,
  type: o.type,
  schema_version: CURRENT_SCHEMA_VERSION,
  data: o.data,
});

// The kitchen's walls, openings, rooms and cabinets; its own devices, fixtures, points and circuits left out.
const KEEP_OUT = new Set(['device', 'fixture', 'utility_point', 'circuit', 'panel']);
const base = sampleKitchenModel().filter((o) => !KEEP_OUT.has(o.type));
const LEVEL = base.find((o) => o.type === 'floor')!.id;

let n = 0;
const newId = () => `22440000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const raw = (type: string, data: unknown): StoredObject => ({ id: newId(), type, schema_version: CURRENT_SCHEMA_VERSION, data: data as never });

// One device of every kind, 30" apart along y = 60 (no two stacked).
const DEVICES = DEVICE_KINDS.map((kind, i) =>
  raw('device', { geometry: { point: { x: 30 + i * 30, y: 60 } }, status: 'new', level: LEVEL, attributes: { kind } }),
);
// The plumbing fixtures P-1 draws with their library symbol, and a lavatory (its outline).
const FIXTURES = ['sink', 'toilet', 'tub', 'shower_prefab', 'lavatory'].map((kind, i) =>
  raw('fixture', {
    geometry: { center: { x: 60 + i * 80, y: 200 }, axis: { x: 1, y: 0 } },
    status: 'new',
    level: LEVEL,
    attributes: { kind, width: 30, depth: 30 },
  }),
);
const point = (kind: string, x: number, y: number) =>
  raw('utility_point', {
    geometry: { point: { x, y } },
    status: 'new',
    level: LEVEL,
    attributes: { kind, volts: null, amps: null, servesObjectId: null },
  });
// A water and a drain point at one spot (one tag), and a drain point of its own (a second tag).
const POINTS = [point('water', 500, 300), point('drain', 500, 300), point('drain', 560, 300)];

// The dishwasher placed from the catalog on the DW24 space (as lib/sheets/catalog-symbols.test.ts places it), with the
// seed's plan symbols for it (20261222090000_standard_appliances.sql).
const DW_ITEM = '22440000-0000-4000-8000-0000000000d1';
const SYMBOLS: SheetPlanSymbols = {
  [DW_ITEM]: { floor_plan: 'cabinet_box', electrical: 'dedicated_circuit', plumbing: 'supply_drain_tag' },
};
const DW24 = parsed(base).find((o) => o.type === 'cabinet_box' && o.data.attributes.code === 'DW24')!;
// Placed at the DW24 space's centre.
const [fa, fb, fc, fd] = cabinetPlanFootprint(DW24 as never, parsed(base))!;
const DISHWASHER = parsed([
  raw('fixture', {
    geometry: { center: { x: (fa.x + fb.x + fc.x + fd.x) / 4, y: (fa.y + fb.y + fc.y + fd.y) / 4 }, axis: { x: 1, y: 0 } },
    status: 'new',
    level: LEVEL,
    attributes: { kind: 'dishwasher', width: 24, depth: 24, catalogItemId: DW_ITEM },
  }),
])[0] as Extract<ModelObject, { type: 'fixture' }>;
const CREATED = createdItems({
  appliance: DISHWASHER,
  creates: [{ kind: 'circuit' }, { kind: 'water_supply' }, { kind: 'drain' }],
  electrical: { va: 1200, volts: 120, dedicated: true },
  objects: parsed(base),
  circuitName: 'Dishwasher',
  newId,
  status: 'new',
});

const MODEL: StoredObject[] = [
  ...base,
  ...DEVICES,
  ...FIXTURES,
  ...POINTS,
  stored(DISHWASHER),
  ...CREATED.map(stored),
];
const objectsMap = (list: readonly StoredObject[]): Objects =>
  new Map(list.map((o) => [o.id, { type: o.type, schemaVersion: o.schema_version, data: o.data as Record<string, unknown> }]));

const e1 = (): DrawingList => electricalViewportDrawingList(MODEL, LEVEL, 'proposed', SYMBOLS);
const p1 = (): DrawingList => plumbingViewportDrawingList(MODEL, LEVEL, 'proposed', SYMBOLS);
const idsOf = (list: DrawingList) => [...new Set(list.items.map((i) => i.objectId))];
// The key as the preview works it out: the ids the drawing holds and the plan symbols it was drawn with.
const keyOf = (
  sheet: 'E-1' | 'P-1',
  list: DrawingList,
  symbols: SheetPlanSymbols | null = SYMBOLS,
  model: readonly StoredObject[] = MODEL,
) => sheetSymbolKey(EVERY_SHEET, sheet, objectsMap(model), { drawn: idsOf(list), ...(symbols ? { planSymbols: symbols } : {}) })!;
// The rows this ticket is about (walls, doors and cabinets rows are left as they were).
const counted = (key: SheetKey) =>
  Object.fromEntries(
    key.symbols
      .filter((s) => /^(device|fixture|utility_point|symbol)\./.test(s.id))
      .map((s) => [s.id, key.counts?.[s.id]]),
  );
const rowOf = (key: SheetKey, id: string) => key.symbols.find((s) => s.id === id);

// An item as drawn, less what the sheet sets (its object, layer and pen).
const shape = (items: readonly DrawingItem[]) =>
  items.map((i) => {
    const rest: Record<string, unknown> = { ...i };
    for (const k of ['objectId', 'layer', 'pen']) delete rest[k];
    return rest;
  });
const itemsOf = (list: DrawingList, id: string) => list.items.filter((i) => lower(i.objectId) === lower(id));
const at = (o: StoredObject) => (o.data as { geometry: { point?: { x: number; y: number }; center?: { x: number; y: number } } }).geometry;

const DEDICATED_RECEPTACLES = CREATED.filter((o) => o.type === 'device').length;

describe('EZD-2244 the plan draws each device with the symbol its key row draws', () => {
  it('AC-EZD-2244-1: the plan and the key read one map of device kind to library symbol', () => {
    expect(DEVICE_SYMBOL).toBe(DEVICE_PLAN_SYMBOL);
  });

  it('AC-EZD-2244-1: on E-1 every library device kind is drawn with planSymbol of its key row symbol', () => {
    const list = e1();
    const key = keyOf('E-1', list);
    for (const o of DEVICES) {
      const kind = (o.data as { attributes: { kind: string } }).attributes.kind;
      if (!Object.hasOwn(DEVICE_PLAN_SYMBOL, kind) || kind === 'ice_maker_box') continue;
      const glyph = rowOf(key, `device.${kind}`)?.glyph;
      expect(glyph, kind).toEqual({ kind: 'symbol', id: DEVICE_PLAN_SYMBOL[kind as keyof typeof DEVICE_PLAN_SYMBOL] });
      if (glyph?.kind !== 'symbol') continue;
      const mark = planSymbol(glyph.id, at(o).point!, 0, { textPt: SHEET_LABEL_PT });
      expect(shape(itemsOf(list, o.id)), kind).toEqual(expect.arrayContaining(shape(mark)));
    }
  });

  it('AC-EZD-2244-1: on E-1 every other device kind is drawn with deviceMark, the function its key row draws with', () => {
    const list = e1();
    const key = keyOf('E-1', list);
    for (const o of DEVICES) {
      const kind = (o.data as { attributes: { kind: (typeof DEVICE_KINDS)[number] } }).attributes.kind;
      if (Object.hasOwn(DEVICE_PLAN_SYMBOL, kind)) continue;
      expect(rowOf(key, `device.${kind}`)?.glyph, kind).toEqual({ kind: 'device', device: kind });
      const mark = deviceMark(kind, at(o).point!, { layer: 'new', objectId: o.id, textPt: SHEET_LABEL_PT });
      expect(mark.length, kind).toBeGreaterThan(0);
      expect(shape(itemsOf(list, o.id)), kind).toEqual(expect.arrayContaining(shape(mark)));
    }
  });
});

describe('EZD-2244 E-1 and P-1 key every symbol they draw, with its drawing and count', () => {
  it('AC-EZD-2244-3: E-1 has one row per device kind it shows, the dishwasher and its dedicated circuit', () => {
    const expected: Record<string, number> = {};
    // E-1 shows the electrical and lighting layers: every device kind but the ice maker box (plumbing).
    for (const kind of DEVICE_KINDS) if (kind !== 'ice_maker_box') expected[`device.${kind}`] = 1;
    expected['device.receptacle_dedicated'] = 1 + DEDICATED_RECEPTACLES;
    expected['fixture.dishwasher'] = 1;
    expected['symbol.dedicated_circuit'] = 1;
    expect(counted(keyOf('E-1', e1()))).toEqual(expected);
  });

  it('AC-EZD-2244-2: the dedicated circuit row draws the library mark the dishwasher prints on E-1', () => {
    const list = e1();
    const row = rowOf(keyOf('E-1', list), 'symbol.dedicated_circuit');
    expect(row).toMatchObject({ label: SYMBOL_NAMES.dedicated_circuit, glyph: { kind: 'symbol', id: 'dedicated_circuit' } });
    const mark = planSymbol('dedicated_circuit', DISHWASHER.data.geometry.center, 0, { textPt: SHEET_LABEL_PT });
    expect(shape(itemsOf(list, DISHWASHER.id))).toEqual(expect.arrayContaining(shape(mark)));
  });

  it('AC-EZD-2244-3: P-1 keys its fixtures by their library symbols, the ice maker box, and the supply and drain tags', () => {
    const key = keyOf('P-1', p1());
    expect(counted(key)).toEqual({
      'fixture.sink': 1,
      'fixture.toilet': 1,
      'fixture.tub': 1,
      'fixture.shower_prefab': 1,
      'fixture.lavatory': 1,
      'fixture.dishwasher': 1,
      'device.ice_maker_box': 1,
      // One tag at the water and drain pair's spot, one at the lone drain, one for the dishwasher's created pair.
      'symbol.supply_drain_tag': 3,
    });
    for (const [kind, id] of Object.entries(P1_FIXTURE_SYMBOLS))
      expect(rowOf(key, `fixture.${kind}`)?.glyph, kind).toEqual({ kind: 'symbol', id });
    // The lavatory has no library symbol on P-1: its outline, as before.
    expect(rowOf(key, 'fixture.lavatory')?.glyph).toEqual({ kind: 'outline' });
    expect(rowOf(key, 'device.ice_maker_box')?.glyph).toEqual({ kind: 'symbol', id: 'ice_maker_box' });
    // Water and drain points print the tag on P-1, not their W and D circles.
    expect(rowOf(key, 'utility_point.water')).toBeUndefined();
    expect(rowOf(key, 'utility_point.drain')).toBeUndefined();
  });

  it('AC-EZD-2244-3: each P-1 row symbol is the one the sheet draws for its items', () => {
    const list = p1();
    for (const o of FIXTURES.slice(0, 4)) {
      const kind = (o.data as { attributes: { kind: keyof typeof P1_FIXTURE_SYMBOLS } }).attributes.kind;
      const mark = planSymbol(P1_FIXTURE_SYMBOLS[kind], at(o).center!, 0, { textPt: SHEET_LABEL_PT });
      expect(shape(itemsOf(list, o.id)), kind).toEqual(expect.arrayContaining(shape(mark)));
    }
    const tag = planSymbol('supply_drain_tag', { x: 500, y: 300 }, 0, { textPt: SHEET_LABEL_PT });
    expect(shape(itemsOf(list, POINTS[0]!.id))).toEqual(shape(tag));
    const dw = planSymbol('supply_drain_tag', DISHWASHER.data.geometry.center, 0, { textPt: SHEET_LABEL_PT });
    expect(shape(itemsOf(list, DISHWASHER.id))).toEqual(expect.arrayContaining(shape(dw)));
  });

  it('with its catalog item giving P-1 no tag, the dishwasher is not in the tag row and its points tag themselves', () => {
    const symbols: SheetPlanSymbols = { [DW_ITEM]: { floor_plan: 'cabinet_box' } };
    const list = plumbingViewportDrawingList(MODEL, LEVEL, 'proposed', symbols);
    const key = keyOf('P-1', list, symbols);
    // The dishwasher's created points print their own tags, one per spot, beside the pair's and the lone drain's.
    const spots = new Set(
      CREATED.filter((o) => o.type === 'utility_point').map((o) => {
        const p = (o.data as { geometry: { point: { x: number; y: number } } }).geometry.point;
        return `${p.x},${p.y}`;
      }),
    );
    expect(key.counts?.['symbol.supply_drain_tag']).toBe(2 + spots.size);
  });

  it('before the first drawing the key reads the model: one tag per spot, the dishwasher once for its pair', () => {
    const key = sheetSymbolKey(EVERY_SHEET, 'P-1', objectsMap(MODEL), { planSymbols: SYMBOLS })!;
    expect(key.counts?.['symbol.supply_drain_tag']).toBe(3);
  });
});

describe('EZD-2244 the preview and the PDF draw the same legend', () => {
  it('AC-EZD-2244-3: the preview key draws each library row from the symbol library', () => {
    const key = keyOf('E-1', e1());
    const html = renderToStaticMarkup(
      <svg>
        <SymbolKey sheetKey={key} x={0} y={0} width={3} />
      </svg>,
    );
    expect(html).toContain('data-symbol="symbol.dedicated_circuit" data-count="1"');
    for (const s of key.symbols) {
      if (s.glyph.kind === 'symbol') expect(html, s.id).toContain(`data-glyph-symbol="${s.glyph.id}"`);
      if (s.glyph.kind === 'device') expect(html, s.id).toContain(`data-glyph-device="${s.glyph.device}"`);
    }
    // The GFCI receptacle's row carries the plan's GFCI tag.
    expect(html).toMatch(/data-glyph-symbol="receptacle_gfci">(?:(?!<\/g>).)*>GFCI<\/text>/);
  });

  // The PDF page of `sheet` with its printed drawing, as the export keys it (cover-print.ts withCoverSheet), and the
  // legend read back from the PDF's text: each row's label and the count on its line (legend-counts-pdf.test.ts).
  async function printed(
    sheet: 'E-1' | 'P-1',
    list: DrawingList,
    symbols: SheetPlanSymbols | undefined = SYMBOLS,
    model: readonly StoredObject[] = MODEL,
  ) {
    // As set-pages.ts builds the page: its drawings and the plan symbols they were drawn with.
    const page: PdfSheet = {
      number: sheet,
      title: 'Plan',
      scaleLabel: 'AS NOTED',
      stampAreas: true,
      viewports: [{ list, scale: 0.25 / 12, area: { x: 1, y: 1, width: 20, height: 14 } }],
      ...(symbols ? { planSymbols: symbols } : {}),
    };
    const pages = new Map<string, PdfSheet>([[sheet, page]]);
    const group = sheet === 'E-1' ? 'electrical' : 'plumbing';
    const sheets = [{ number: sheet, title: 'Plan', group, viewports: [] }] as unknown as Sheet[];
    await withCoverSheet(pages, {
      data: { ...defaultSheetSetData('permit'), keyPlacement: 'every_sheet' },
      sheets,
      objects: model,
      titleBlock: null,
      notes: null,
    });
    const done = pages.get(sheet)!;
    const bytes = await writePdf({ size: '24x36', title: 'set', bookmarks: true, sheets: [done] });
    const pdf = await getDocument({ data: new Uint8Array(bytes), disableFontFace: true, useSystemFonts: false }).promise;
    const content = await (await pdf.getPage(1)).getTextContent({ includeMarkedContent: true });
    type Item = { type?: string; tag?: string; str?: string; transform?: number[] };
    const stack: string[] = [];
    const t = new Map<string, { str: string; x: number; y: number }[]>();
    for (const item of content.items as Item[]) {
      if (item.type === 'beginMarkedContent' || item.type === 'beginMarkedContentProps') stack.push(item.tag ?? '');
      else if (item.type === 'endMarkedContent') stack.pop();
      else if (typeof item.str === 'string' && item.str.trim() !== '') {
        const tag = stack[stack.length - 1] ?? '';
        const [, , , , x = 0, y = 0] = item.transform ?? [];
        t.set(tag, [...(t.get(tag) ?? []), { str: item.str, x, y: Math.round(y) }]);
      }
    }
    const rows = t.get('EZ_symbol_key_row') ?? [];
    const counts = t.get('EZ_symbol_key_count') ?? [];
    // The labels start at one x; the letters inside a mark sit left of it and are left out.
    const lineStart = new Map<number, number>();
    for (const r of rows) lineStart.set(r.y, Math.min(lineStart.get(r.y) ?? Infinity, r.x));
    const labelX = Math.max(...lineStart.values());
    const byLine = new Map<number, string>();
    for (const r of rows.filter((w) => w.x >= labelX - 0.5))
      byLine.set(r.y, byLine.has(r.y) ? `${byLine.get(r.y)} ${r.str}` : r.str);
    return { key: done.symbolKey?.key, legend: Object.fromEntries(counts.map((c) => [byLine.get(c.y), c.str])) };
  }

  it('AC-EZD-2244-3: the E-1 PDF keys the rows and counts of the preview and prints Dedicated circuit 1', async () => {
    const list = e1();
    const { key, legend } = await printed('E-1', list);
    expect(key).toEqual(keyOf('E-1', list));
    expect(legend['Dedicated circuit']).toBe('1');
    expect(legend['GFCI receptacle']).toBe('1');
    expect(legend['Dedicated receptacle']).toBe(String(1 + DEDICATED_RECEPTACLES));
  });

  it('AC-EZD-2244-3: the P-1 PDF keys the rows and counts of the preview and prints Supply and drain 3', async () => {
    const list = p1();
    const { key, legend } = await printed('P-1', list);
    expect(key).toEqual(keyOf('P-1', list));
    expect(legend['Supply and drain']).toBe('3');
    expect(legend.Sink).toBe('1');
    expect(legend['Ice maker box']).toBe('1');
  });

  // A range linked to a company's own catalog item that gives E-1 the dedicated-circuit symbol and P-1 the supply and
  // drain tag but creates nothing (the catalog API sets plan symbols apart from the creates list).
  const RANGE_ITEM = '22440000-0000-4000-8000-0000000000e1';
  const RANGE = raw('fixture', {
    geometry: { center: { x: 300, y: 150 }, axis: { x: 1, y: 0 } },
    status: 'new',
    level: LEVEL,
    attributes: { kind: 'range', width: 30, depth: 26, catalogItemId: RANGE_ITEM },
  });
  const WITH_RANGE = [...MODEL, RANGE];
  const RANGE_SYMBOLS: SheetPlanSymbols = {
    ...SYMBOLS,
    [RANGE_ITEM]: { electrical: 'dedicated_circuit', plumbing: 'supply_drain_tag' },
  };

  it('AC-EZD-2244-2: an item that prints the symbol without creating anything has its row and count, preview and PDF', async () => {
    const e = electricalViewportDrawingList(WITH_RANGE, LEVEL, 'proposed', RANGE_SYMBOLS);
    const p = plumbingViewportDrawingList(WITH_RANGE, LEVEL, 'proposed', RANGE_SYMBOLS);
    // The range prints each symbol at its place.
    const mark = planSymbol('dedicated_circuit', { x: 300, y: 150 }, 0, { textPt: SHEET_LABEL_PT });
    expect(shape(itemsOf(e, RANGE.id))).toEqual(expect.arrayContaining(shape(mark)));
    // The dishwasher's and the range's marks.
    expect(keyOf('E-1', e, RANGE_SYMBOLS, WITH_RANGE).counts?.['symbol.dedicated_circuit']).toBe(2);
    // The pair's, the lone drain's, the dishwasher's and the range's tags.
    expect(keyOf('P-1', p, RANGE_SYMBOLS, WITH_RANGE).counts?.['symbol.supply_drain_tag']).toBe(4);
    expect((await printed('E-1', e, RANGE_SYMBOLS, WITH_RANGE)).legend['Dedicated circuit']).toBe('2');
    expect((await printed('P-1', p, RANGE_SYMBOLS, WITH_RANGE)).legend['Supply and drain']).toBe('4');
  });

  it('AC-EZD-2244-3: an appliance that creates a circuit but whose item gives E-1 no symbol has no Dedicated circuit row', async () => {
    const none: SheetPlanSymbols = { [DW_ITEM]: { floor_plan: 'cabinet_box' } };
    const e = electricalViewportDrawingList(MODEL, LEVEL, 'proposed', none);
    expect(keyOf('E-1', e, none).symbols.map((s) => s.id)).not.toContain('symbol.dedicated_circuit');
    expect((await printed('E-1', e, none)).legend['Dedicated circuit']).toBeUndefined();
    // The preview before the catalog's plan symbols load: the drawing prints no mark, and the key has no row.
    const before = electricalViewportDrawingList(MODEL, LEVEL, 'proposed');
    expect(keyOf('E-1', before, null).symbols.map((s) => s.id)).not.toContain('symbol.dedicated_circuit');
  });
});
