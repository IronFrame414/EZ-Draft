// EZD-3078 (spec additions 2026-12-19-model-2-5d-build-spec.md "Sheets and export" row E1 "Electrical and lighting
// plan: walls, openings, all cabinets, electrical, lighting; printed dark: electrical, lighting"; "Lighting placement"
// "lights and fans appear on the electrical and lighting sheet"; behavior test 7 "On E1 and P1, walls, doors and
// windows print gray"; EZD-3074 layer table electrical row; AC-EZD-3078-1 to -4): E-1 on the sample kitchen
// (geometry fixtures/sample-kitchen.ts: five walls, a door, a window, base, wall and tall cabinets, receptacles,
// switches and recessed lights), with a wall sconce, a ceiling fan, a sink, the water and drain points a dishwasher
// creates, an ice maker box, Panel A and circuit 14 on the recessed lights added.
import { describe, expect, it } from 'vitest';
import {
  planSymbol,
  sampleKitchenModel,
  sheetInk,
  CURRENT_SCHEMA_VERSION,
  SHEET_GRAY_INK,
  type DrawingItem,
  type DrawingList,
  type StoredObject,
  type SymbolId,
} from '@ezdraft/geometry';
import { devicePlanPoint } from '@ezdraft/geometry/electrical';
import { SHEET_LABEL_PT, runSheetJob, sheetJob, viewportDrawingList } from '../../workers/sheet-job';
import { sheetJobInputs, type SheetRenderRequest } from '../../lazy/sheets/renderer';
import { buildSetPages } from '../../server/jobs/pdf-export/set-pages';
import { electricalSheetJob, electricalViewportDrawingList } from '../../lazy/electrical-sheet';
import { ELECTRICAL_PLAN_TITLE, defaultSheetSet } from './sheet-set';
import { defaultViewports } from './viewport';

const E1 = 'E-1';
const base = sampleKitchenModel();
const LEVEL = base.find((o) => o.type === 'floor')!.id;
const lower = (s: string) => s.toLowerCase();
type Data = { status?: string; attributes: Record<string, unknown> };
const attrs = (o: StoredObject) => (o.data as Data).attributes;
const itemsOf = (list: DrawingList, id: string) => list.items.filter((i) => lower(i.objectId) === lower(id));
const shape = (items: readonly DrawingItem[]) =>
  items.map((i) => {
    const rest: Record<string, unknown> = { ...i };
    for (const k of ['objectId', 'layer', 'pen']) delete rest[k];
    return rest;
  });
const textsOf = (list: DrawingList, id: string) =>
  itemsOf(list, id).flatMap((i) => (i.kind === 'text' ? [i.text] : []));

const WALLS = base.filter((o) => o.type === 'wall');
// The south wall's west 90" is Demo: on the demo layer, which E-1 does not show (it prints the Proposed view).
const KEPT_WALLS = WALLS.filter((w) => (w.data as Data).status !== 'demo');
const OPENINGS = base.filter((o) => o.type === 'opening');
const BOXES = base.filter((o) => o.type === 'cabinet_box');
const box = (code: string) => BOXES.find((b) => attrs(b).code === code)!;
const devices = (kind: string) => base.filter((o) => o.type === 'device' && attrs(o).kind === kind);

const id = (n: number) => `30780000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const o = (n: number, type: string, data: unknown): StoredObject => ({
  id: id(n),
  type,
  schema_version: CURRENT_SCHEMA_VERSION,
  data,
});

const PANEL = o(1, 'panel', {
  geometry: { point: { x: 5, y: 5 } },
  status: 'existing',
  level: LEVEL,
  attributes: { name: 'Panel A', parentPanel: null, serviceSize: 200, mainBreaker: 200, spaces: 40 },
});
const RECESSED = devices('recessed_light');
const C14 = o(2, 'circuit', {
  status: 'new',
  level: LEVEL,
  attributes: {
    panel: PANEL.id,
    space: 14,
    poles: 1,
    name: 'Kitchen lighting',
    breaker: 15,
    protection: null,
    dedicated: false,
    load: 0,
    order: RECESSED.map((r) => r.id),
  },
});
const onCircuit = (d: StoredObject): StoredObject => ({
  ...d,
  data: { ...(d.data as object), attributes: { ...attrs(d), circuit: C14.id } },
});
// A wall sconce on the west wall where its switch is, and a ceiling fan, both on circuit 14.
const SWITCH = devices('switch_single')[0]!;
const SCONCE: StoredObject = {
  ...SWITCH,
  id: id(3),
  data: { ...(SWITCH.data as object), attributes: { kind: 'wall_sconce', circuit: C14.id } },
};
const FAN = o(4, 'device', {
  geometry: { point: { x: 60, y: 60 }, host: { kind: 'ceiling' } },
  status: 'new',
  level: LEVEL,
  attributes: { kind: 'ceiling_fan', circuit: C14.id },
});
const SINK = o(5, 'fixture', {
  geometry: { center: { x: 60, y: 40 }, axis: { x: 1, y: 0 } },
  status: 'new',
  level: LEVEL,
  attributes: { kind: 'sink', width: 33, depth: 22 },
});
const DW = box('DW24');
const utility = (n: number, kind: 'water' | 'drain') =>
  o(n, 'utility_point', {
    geometry: { point: { x: 20, y: 20 } },
    status: 'new',
    level: LEVEL,
    attributes: { kind, volts: null, amps: null, servesObjectId: null, sourceCabinetId: DW.id },
  });
const WATER = utility(6, 'water');
const DRAIN = utility(7, 'drain');
const RECEPTACLE = devices('receptacle_duplex')[0]!;
const ICE_MAKER: StoredObject = {
  ...RECEPTACLE,
  id: id(8),
  data: { ...(RECEPTACLE.data as object), attributes: { kind: 'ice_maker_box' } },
};

const MODEL: StoredObject[] = [
  ...base.map((x) => (RECESSED.includes(x) ? onCircuit(x) : x)),
  PANEL,
  C14,
  SCONCE,
  FAN,
  SINK,
  WATER,
  DRAIN,
  ICE_MAKER,
];
const LIGHTS = [...RECESSED.map((r) => r.id), SCONCE.id, FAN.id];

const e1 = (objects: readonly StoredObject[] = MODEL) => electricalViewportDrawingList(objects, LEVEL, 'proposed');

function expectGray(list: DrawingList, x: StoredObject) {
  const items = itemsOf(list, x.id);
  expect(items.length, x.type).toBeGreaterThan(0);
  for (const i of items) {
    expect(i.pen).toBe('gray');
    expect(sheetInk(i)).toBe(SHEET_GRAY_INK);
  }
}

function expectDark(list: DrawingList, x: StoredObject | string) {
  const items = itemsOf(list, typeof x === 'string' ? x : x.id);
  expect(items.length).toBeGreaterThan(0);
  for (const i of items) {
    expect(i.pen).toBeUndefined();
    expect(sheetInk(i)).toBe('#000000');
  }
}

function request(objects: readonly StoredObject[]): SheetRenderRequest {
  return {
    objects: new Map(objects.map((x) => [x.id, { type: x.type, schemaVersion: x.schema_version, data: x.data }])) as never,
    size: '24x36',
    viewports: defaultViewports(E1).map(({ kind, level, view, scale }) => ({ kind, level, view, scale })),
    sheet: E1,
  };
}
const jobInput = (objects: readonly StoredObject[]) => sheetJobInputs(request(objects))[0]!;

describe('EZD-3078 AC-EZD-3078-1: walls, the door and the window gray on E-1, dark on A-2 (behavior test 7)', () => {
  it('the sample kitchen has five walls (one Demo), a door and a window', () => {
    expect(WALLS).toHaveLength(5);
    expect(KEPT_WALLS).toHaveLength(4);
    expect(OPENINGS.map((x) => attrs(x).kind).sort()).toEqual(['door', 'window']);
  });

  for (const [name, objects] of [
    ['sample kitchen', base],
    ['with the lights, fan and plumbing added', MODEL],
  ] as const) {
    it(`${name}: on E-1 every wall, the door and the window are in the gray pen`, () => {
      const list = e1(objects);
      for (const x of [...KEPT_WALLS, ...OPENINGS]) expectGray(list, x);
      for (const w of WALLS.filter((x) => !KEPT_WALLS.includes(x))) expect(itemsOf(list, w.id)).toEqual([]);
    });

    it(`${name}: on A-2 the same walls, door and window are in the dark pen`, () => {
      const list = viewportDrawingList(objects, LEVEL, 'proposed', 'floor_plan');
      for (const x of [...KEPT_WALLS, ...OPENINGS]) expectDark(list, x);
    });
  }

  it('the E-1 sheet SVG prints the gray ink', () => {
    expect(electricalSheetJob(jobInput(MODEL)).markup).toContain(SHEET_GRAY_INK);
  });
});

// EZD-3085 (spec "Stacked symbols on flattened sheets" rules 1 and 2; EZD-3084 ties by id): the sconce copies the
// switch's west wall spot, offset 79 3/4" on the wall along x 0 running south to north, where the receptacle also is;
// E-1 shows all three, so they draw 10" apart up the wall in id order. The ice maker box is not on E-1 and does not
// take part.
const WEST_SPOT = [SWITCH, SCONCE, ...devices('receptacle_duplex')].filter((d) => {
  const h = (d.data as { geometry: { host?: { kind: string; wallId?: string; offset?: number } } }).geometry.host;
  const sh = (SWITCH.data as { geometry: { host: { wallId: string } } }).geometry.host;
  return h?.kind === 'wall' && h.wallId === sh.wallId && h.offset === 79.75;
});
function stackedAt(x: StoredObject): { x: number; y: number } | null {
  const i = WEST_SPOT.map((d) => d.id).sort().indexOf(x.id);
  return i === -1 ? null : { x: 0, y: 79.75 + 10 * i };
}

describe('EZD-3078 AC-EZD-3078-2: devices and lights draw their seeded symbols dark; plumbing does not draw', () => {
  const list = e1();
  it('EZD-3085: the three devices at the west wall spot are the ones E-1 moves', () => {
    expect(WEST_SPOT).toHaveLength(3);
    expect(new Set((list.stackedSymbols ?? []).map((s) => s.id))).toEqual(
      new Set(WEST_SPOT.map((d) => d.id).sort().slice(1)),
    );
  });
  for (const [name, x, symbol] of [
    ['a receptacle', RECEPTACLE, 'receptacle'],
    ['a switch', SWITCH, 'switch'],
    ['a recessed ceiling light', RECESSED[0]!, 'recessed_light'],
    ['a wall sconce', SCONCE, 'wall_sconce'],
    ['a ceiling fan', FAN, 'ceiling_fan'],
  ] as [string, StoredObject, SymbolId][]) {
    it(`${name} draws the ${symbol} symbol in the dark pen`, () => {
      expectDark(list, x);
      const at = stackedAt(x) ?? devicePlanPoint(x as never, MODEL as never);
      expect(at).not.toBeNull();
      const mark = shape(planSymbol(symbol, at!, 0, { textPt: SHEET_LABEL_PT }));
      const drawn = shape(itemsOf(list, x.id));
      for (const m of mark) expect(drawn).toContainEqual(m);
    });
  }

  it('a sink, a supply and drain tag and an ice maker box do not draw', () => {
    for (const x of [SINK, WATER, DRAIN, ICE_MAKER]) expect(itemsOf(list, x.id), x.type).toEqual([]);
    expect(list.items.some((i) => i.kind === 'text' && i.text === 'IM')).toBe(false);
  });
});

describe('EZD-3078 AC-EZD-3078-3: cabinets gray; circuit tags and home runs dark; each light carries its tag', () => {
  const list = e1();

  it('every cabinet, base, wall and tall, draws gray', () => {
    for (const code of ['B24', 'SB36', 'DW24', 'DB24', 'W1830', 'W2430', 'W3615', 'T2484', 'REF36', 'RNG30'])
      expectGray(list, box(code));
  });

  it('each ceiling light, the sconce and the fan carries its circuit tag 14, dark', () => {
    expect(RECESSED.length).toBeGreaterThan(1);
    for (const l of LIGHTS) {
      expect(textsOf(list, l)).toContain('14');
      expectDark(list, l);
    }
  });

  it('the home run A-14 prints dark from the first light on the circuit', () => {
    const first = RECESSED[0]!.id;
    expect(textsOf(list, first)).toContain('A-14');
    const run = itemsOf(list, first).filter((i) => i.kind === 'text' && i.text === 'A-14');
    expect(run).toHaveLength(1);
    expect(sheetInk(run[0]!)).toBe('#000000');
    // The circuit line joins the lights, dark.
    expect(itemsOf(list, first).some((i) => i.kind === 'line')).toBe(true);
  });
});

describe('EZD-3078 AC-EZD-3078-4: the E-1 preview and PDF page come from the same drawing list', () => {
  it('E-1 is titled Electrical and lighting plan', () => {
    expect(ELECTRICAL_PLAN_TITLE).toBe('Electrical and lighting plan');
    expect(defaultSheetSet([]).find((s) => s.number === E1)?.title).toBe('Electrical and lighting plan');
  });

  it('the job the Sheets screen sends is an electrical job and draws the list the PDF prints', async () => {
    const input = jobInput(MODEL);
    expect(input.electrical).toBe(true);
    const set = await buildSetPages(stubDb(), {
      tenantId: '30780000-0000-4000-8000-0000000000f0',
      projectId: '30780000-0000-4000-8000-0000000000f1',
      objects: [...MODEL],
      scopeTrades: [],
      kind: 'permit',
    });
    const page = set.pages.get(E1)!;
    // The plan viewport first; the EC verification note and the like follow it as their own one-item lists.
    expect(page.viewports.length).toBeGreaterThan(0);
    const preview = electricalViewportDrawingList(input.objects, input.level, input.view);
    expect(page.viewports[0]!.list).toEqual(preview);
    expect(preview).toEqual(e1());
    const shown = [...new Set(preview.items.map((i) => lower(i.objectId)))].sort();
    const svg = await runSheetJob(input);
    expect(svg.shown.map(lower).sort()).toEqual(shown);
    expect(() => sheetJob(input)).toThrow('sheet_electrical_lazy');
  });
});

// A stub that answers every read with no rows (no company Defaults, no catalog), as floor-sheet-d1.test.ts.
function stubDb() {
  return {
    from() {
      const q: Record<string, unknown> = {};
      for (const m of ['select', 'is', 'order', 'limit', 'eq', 'in']) q[m] = () => q;
      q.then = (resolve: (v: unknown) => unknown) => resolve({ data: [], error: null });
      return q;
    },
  } as never;
}
