// EZD-3082 (spec additions 2026-12-19-model-2-5d-build-spec.md "Sheets and export" row X1 "Custom: the current layer
// combination; printed dark: all visible layers"; "Generated views > Layers" "one custom sheet that uses the current
// combination"; "Flattened plan sheets" no height notes on plans; AC-EZD-3082-1 to -4): X-1 Custom on the sample
// kitchen (geometry fixtures/sample-kitchen.ts: walls, one of them Demo, a door, a window, base, wall and tall
// cabinets, receptacles, switches and recessed lights) with a sink added. The database is a stub that answers every
// read with no rows (CLAUDE.md rule 5).
import { describe, expect, it } from 'vitest';
import {
  CURRENT_SCHEMA_VERSION,
  MODEL_LAYERS,
  STACKED_SYMBOLS_NOTE,
  type DrawingList,
  type ModelLayer,
  type ModelObject,
  type SheetSetData,
  type StoredObject,
} from '@ezdraft/geometry';
import { sampleKitchenModel } from '@ezdraft/geometry/fixtures';
import { runSheetJob } from '../../workers/sheet-job';
import { sheetJobInputs, type SheetRenderRequest } from '../sheets/renderer';
import { buildSetPages } from '../../server/jobs/pdf-export/set-pages';
import { defaultViewports } from '../../lib/sheets/viewport';
import { existingDetailItems } from '../../editor/ceiling/detail-marks';
import { electricalViewportDrawingList } from '../electrical-sheet';
import { customSheetJob, customViewportDrawingList } from './index';

const X1 = 'X-1';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const KITCHEN = sampleKitchenModel();
const LEVEL = KITCHEN.find((o) => o.type === 'floor')!.id;
const SINK: StoredObject = {
  id: id(3082),
  type: 'fixture',
  schema_version: CURRENT_SCHEMA_VERSION,
  data: {
    geometry: { center: { x: 60, y: 40 }, axis: { x: 1, y: 0 } },
    status: 'new',
    level: LEVEL,
    attributes: { kind: 'sink', width: 33, depth: 22 },
  },
};
const MODEL = [...KITCHEN, SINK];
const THREE: ModelLayer[] = ['walls', 'doors_windows', 'electrical'];

type Data = { status?: string; attributes: Record<string, unknown> };
const lower = (s: string) => s.toLowerCase();
const of = (type: string) => MODEL.filter((o) => o.type === type);
const WALLS = of('wall').filter((w) => (w.data as Data).status !== 'demo');
const DEMO_WALLS = of('wall').filter((w) => (w.data as Data).status === 'demo');
const OPENINGS = of('opening');
const DEVICES = of('device');
const LIGHTS = DEVICES.filter((d) => (d.data as Data).attributes.kind === 'recessed_light');
const ELECTRICAL = DEVICES.filter((d) => (d.data as Data).attributes.kind !== 'recessed_light');
const CABINETS = MODEL.filter((o) => o.type === 'cabinet_box' || o.type === 'cabinet_run');
const itemsOf = (list: DrawingList, objects: readonly StoredObject[]) => {
  const ids = new Set(objects.map((o) => lower(o.id)));
  return list.items.filter((i) => ids.has(lower(i.objectId)));
};

describe('EZD-3082 AC-EZD-3082-1: X-1 with Walls, Doors and windows and Electrical on', () => {
  const list = customViewportDrawingList(MODEL, LEVEL, THREE);

  it('draws the walls, the openings and the electrical symbols, every one in the dark pen', () => {
    for (const group of [WALLS, OPENINGS, ELECTRICAL]) {
      const items = itemsOf(list, group);
      expect(items.length).toBeGreaterThan(0);
      for (const i of items) expect(i.pen).toBeUndefined();
    }
    // Each of them, not only some.
    for (const o of [...WALLS, ...OPENINGS, ...ELECTRICAL]) expect(itemsOf(list, [o]).length, o.id).toBeGreaterThan(0);
  });

  it('draws no cabinet, no plumbing item, no light and no demo wall (their layers are off)', () => {
    expect(itemsOf(list, CABINETS)).toEqual([]);
    expect(itemsOf(list, [SINK])).toEqual([]);
    expect(itemsOf(list, LIGHTS)).toEqual([]);
    expect(itemsOf(list, DEMO_WALLS)).toEqual([]);
  });

  it('nothing on X-1 is in the gray pen', () => {
    expect(list.items.filter((i) => i.pen === 'gray')).toEqual([]);
  });
});

describe('EZD-3082 AC-EZD-3082-3: no saved combination draws all ten layers, all dark', () => {
  const input = (customLayers?: ModelLayer[]) => ({
    objects: MODEL,
    level: LEVEL,
    scale: 0.25 / 12,
    area: { x: 1, y: 1, width: 14, height: 9 },
    custom: true,
    ...(customLayers === undefined ? {} : { customLayers }),
  });

  it('the cabinets, the sink, the lights and the demo wall are drawn dark too', () => {
    const list = customViewportDrawingList(MODEL, LEVEL, [...MODEL_LAYERS]);
    for (const group of [WALLS, OPENINGS, DEVICES, CABINETS, [SINK], DEMO_WALLS]) {
      const items = itemsOf(list, group);
      expect(items.length).toBeGreaterThan(0);
      for (const i of items) expect(i.pen).toBeUndefined();
    }
  });

  it('the sheet job with no customLayers draws what all ten layers draw; with three, what those three draw', async () => {
    const all = await runSheetJob(input());
    expect(all.markup).toBe(customSheetJob(input([...MODEL_LAYERS])).markup);
    const three = await runSheetJob(input(THREE));
    expect(three.markup).not.toBe(all.markup);
    expect(three.shown).not.toEqual(expect.arrayContaining(CABINETS.map((c) => c.id)));
  });

  it('a job naming an unknown layer is refused', () => {
    expect(() => customSheetJob({ ...input(), customLayers: ['walls', 'roof'] })).toThrow('sheet_input');
  });

  it('X-1 has one plan viewport, and the preview sends its saved layers with it', () => {
    const viewports = defaultViewports(X1);
    expect(viewports.map((v) => v.kind)).toEqual(['plan']);
    const objects: SheetRenderRequest['objects'] = new Map(
      MODEL.map((o) => [o.id, { type: o.type, schemaVersion: o.schema_version, data: o.data as Record<string, unknown> }]),
    );
    const request: SheetRenderRequest = { objects, size: '11x17', viewports, sheet: X1, customLayers: THREE };
    const [job] = sheetJobInputs(request);
    expect(job?.custom).toBe(true);
    expect(job?.customLayers).toEqual(THREE);
    const [none] = sheetJobInputs({ ...request, customLayers: undefined });
    expect(none?.custom).toBe(true);
    expect(none?.customLayers).toBeUndefined();
  });
});

describe('EZD-3082 AC-EZD-3082-4: X-1 prints no mounting height', () => {
  // Every device with its height note on: E-1 would print "+48"" and the like beside them.
  const noted = MODEL.map((o) =>
    o.type !== 'device'
      ? o
      : { ...o, data: { ...(o.data as Data), attributes: { ...(o.data as Data).attributes, heightNote: true } } },
  );
  const heights = (list: DrawingList) =>
    list.items.flatMap((i) => (i.kind === 'text' && /\+\d+"/.test(i.text) ? [i.text] : []));

  // EZD-3086: E-1 no longer prints them either; the working plan's details (Height notes on) still draw them.
  it('the height notes the devices carry are drawn on the working plan but not on X-1', () => {
    const working = existingDetailItems(
      noted.map((o) => ({ id: o.id, type: o.type, schemaVersion: o.schema_version, data: o.data }) as unknown as ModelObject),
      10.5,
    );
    expect(heights({ items: working } as unknown as DrawingList).length).toBeGreaterThan(0);
    expect(heights(electricalViewportDrawingList(noted, LEVEL, 'proposed'))).toEqual([]);
    expect(heights(customViewportDrawingList(noted, LEVEL, [...MODEL_LAYERS]))).toEqual([]);
    expect(heights(customViewportDrawingList(noted, LEVEL, THREE))).toEqual([]);
  });
});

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

const permitSet = (customLayers?: ModelLayer[]): StoredObject => {
  const data: SheetSetData = {
    kind: 'permit',
    sheetIds: [],
    size: '11x17',
    keyPlacement: 'every_sheet',
    submittalProfileId: null,
    lastIssuedVersionId: null,
    ...(customLayers === undefined ? {} : { customLayers }),
  };
  return { id: id(3083), type: 'sheet_set', schema_version: CURRENT_SCHEMA_VERSION, data };
};

const x1Page = async (objects: readonly StoredObject[]) => {
  const set = await buildSetPages(stubDb(), {
    tenantId: id(90),
    projectId: id(91),
    objects,
    scopeTrades: ['electrical'],
    kind: 'permit',
  });
  const page = set.pages.get(X1);
  expect(page).toBeDefined();
  return page!.viewports.map((v) => v.list);
};

describe('EZD-3082 AC-EZD-3082-2: the PDF X-1 page draws the saved combination', () => {
  it('with Walls, Doors and windows and Electrical saved, X-1 prints those, dark, and no cabinet, sink or light', async () => {
    // The export has no layer eyes to read: only the set's saved combination decides.
    const lists = await x1Page([...MODEL, permitSet(THREE)]);
    // The plan viewport first; the general notes block (the stacked-symbols note) after it.
    const list = lists[0]!;
    expect(list).toEqual(customViewportDrawingList([...MODEL, permitSet(THREE)], LEVEL, THREE));
    for (const group of [WALLS, OPENINGS, ELECTRICAL]) expect(itemsOf(list, group).length).toBeGreaterThan(0);
    expect(itemsOf(list, [...CABINETS, SINK, ...LIGHTS]).length).toBe(0);
    expect(list.items.filter((i) => i.pen === 'gray')).toEqual([]);
  });

  it('the west wall switch and receptacle at one spot are stacked, and X-1 prints the stacked-symbols note once', async () => {
    const set = await buildSetPages(stubDb(), {
      tenantId: id(90),
      projectId: id(91),
      objects: [...MODEL, permitSet(THREE)],
      scopeTrades: ['electrical'],
      kind: 'permit',
    });
    const page = set.pages.get(X1)!;
    expect(page.viewports.some((v) => (v.list.stackedSymbols?.length ?? 0) === 1)).toBe(true);
    const text = page.viewports.flatMap((v) => v.list.items.flatMap((i) => (i.kind === 'text' ? [i.text] : []))).join(' ');
    expect(text.split(STACKED_SYMBOLS_NOTE).length - 1).toBe(1);
    // With Electrical off nothing is stacked and no note prints.
    const walls = await buildSetPages(stubDb(), {
      tenantId: id(90),
      projectId: id(91),
      objects: [...MODEL, permitSet(['walls'])],
      scopeTrades: ['electrical'],
      kind: 'permit',
    });
    const bare = walls.pages.get(X1)!;
    expect(bare.viewports.some((v) => v.list.stackedSymbols !== undefined)).toBe(false);
    expect(JSON.stringify(bare.viewports.map((v) => v.list.items))).not.toContain(STACKED_SYMBOLS_NOTE);
  });

  it('a set with no saved combination prints all ten layers on X-1', async () => {
    const [list] = await x1Page([...MODEL, permitSet()]);
    expect(itemsOf(list!, CABINETS).length).toBeGreaterThan(0);
    expect(itemsOf(list!, [SINK]).length).toBeGreaterThan(0);
    expect(itemsOf(list!, LIGHTS).length).toBeGreaterThan(0);
  });
});
