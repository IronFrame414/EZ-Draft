// EZD-3052 (AC-EZD-3052-1 to -4; 2.5D build spec "Input and editing > Tools by view", Elevation "Cabinet";
// "Placement behavior" Cabinet "pick from the catalog, then click near a wall to add it to that wall's run";
// "Shortcuts: C cabinet"): the Elevation screen's Cabinet tool, as its placement, preview, keys, rail button and card
// (node environment). The click's page point to elevation x in the browser is e2e/elevation-view.spec.ts.
// Expected values: the AC rows; the EZD-3031 seed (B24: base, 24 x 24 x 34 1/2, counter; W1830: wall, 18 x 12 x 30;
// T2484: tall, 24 x 24 x 84); the height rules (EZD-3017: a base box stands 0 to the wall's base height, default
// 34 1/2"; a wall box hangs from the wall's wall-cabinet top, default 84"; a tall box stands 0 to its own height);
// EZD-3020's placement (the click is the box's centre; an edge within 8" of a neighbour's meets it; "No gap on this
// wall is wide enough for this cabinet"); the sample kitchen (fixtures/sample-kitchen.ts): the north wall's room face
// is not mirrored, its base row is full from 0 to 144 of 145 1/2" and its upper row is free from 18 to 48 over RNG30.
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createWallData,
  CURRENT_SCHEMA_VERSION,
  parseStoredObject,
  SAMPLE_KITCHEN_INSIDE_DEPTH,
  type ModelObject,
} from '@ezdraft/geometry';
import { cabinetPlanItems } from '@ezdraft/geometry/drawing';
import { elevationFaces, faceCabinets, type ElevationFace } from '@ezdraft/geometry/elevations';
import { sampleKitchenModel } from '@ezdraft/geometry/fixtures';
import { createModelLayerState } from '../../editor/layers/model-layer-state';
import { createModelStore, type ModelStore } from '../../editor/model/model-store';
import { createFeaturePage } from '../../editor/shared/feature-page';
import { ELEVATION_CABINET_RAIL_TOOL, elevationRail } from './elevation-rail';
import { DEFAULT_BINDINGS } from '../../lib/defaults/shortcuts';
import { createT, MessagesProvider } from '../../lib/messages';
import type { MessageParams } from '../../lib/messages/types';
import { catalogFor } from '../../server/messages/catalog';
import { en, type MessageKey } from '../../server/messages/catalogs/en';
import {
  cabinetPreviewAt,
  elevationCabinetChoices,
  loadElevationCabinets,
  placeCabinetInElevation,
} from './elevation-cabinet-tool';
import { CabinetCard, elevationToolKey } from './ElevationView';

const D = SAMPLE_KITCHEN_INSIDE_DEPTH;
const LEVEL = '34234c39-7f4e-4f09-8b77-92e9c457f84b';
const WALL = 'aaf876ba-3f51-4bdc-a79b-74af4fe95f45';
const CABINET = ELEVATION_CABINET_RAIL_TOOL.id;

// The seed rows (supabase/migrations/20261221153000_standard_cabinet_configurations.sql) as the catalog read gives them.
const CHOICES = elevationCabinetChoices([
  {
    id: 'c0000000-0000-4000-8000-000000000b24',
    name: 'Base cabinet',
    subcategory: 'base',
    model: 'B24',
    width: 24,
    depth: 24,
    height: 34.5,
    installSpecs: { group: 'base', counter: true },
  },
  {
    id: 'c0000000-0000-4000-8000-000000001830',
    name: 'Wall cabinet',
    subcategory: 'wall',
    model: 'W1830',
    width: 18,
    depth: 12,
    height: 30,
    installSpecs: { group: 'wall', counter: false },
  },
  {
    id: 'c0000000-0000-4000-8000-000000002484',
    name: 'Tall cabinet',
    subcategory: 'tall',
    model: 'T2484',
    width: 24,
    depth: 24,
    height: 84,
    installSpecs: { group: 'tall', counter: false },
  },
]);
const B24 = CHOICES[0]!;
const W1830 = CHOICES[1]!;
const T2484 = CHOICES[2]!;

function parsed(store: Pick<ModelStore, 'getState'>): ModelObject[] {
  const out: ModelObject[] = [];
  for (const [id, v] of store.getState().objects) {
    const r = parseStoredObject({ id, type: v.type, schema_version: v.schemaVersion, data: v.data });
    if (r.ok) out.push(r.object);
  }
  return out;
}

function harness(objects: readonly { id: string; type: string; schema_version: number; data: unknown }[]) {
  const store = createModelStore({
    objects: new Map(
      objects.map((o) => [
        o.id,
        { type: o.type, schemaVersion: o.schema_version, data: o.data as Record<string, unknown> },
      ]),
    ),
  });
  const messages: [MessageKey, MessageParams | undefined][] = [];
  const selected: (readonly string[])[] = [];
  const layers = createModelLayerState();
  let n = 0;
  const base = {
    store,
    newId: () => `d0000000-0000-4000-8000-${String(++n).padStart(12, '0')}`,
    newStatus: () => 'new' as const,
    select: (s: readonly string[]) => selected.push(s),
    onMessage: (key: MessageKey, params?: MessageParams) => messages.push([key, params]),
  };
  const place = (face: ElevationFace, x: number, choice = B24) =>
    placeCabinetInElevation(face, x, choice, { base, layers });
  return { store, messages, selected, layers, base, place };
}

// An empty 120" wall on its own; its room face is the stored line (the left side, thickness to the right), not mirrored.
function loneWall(cabinetHeights?: { base: number; wallTop: number }) {
  const made = createWallData({
    start: { x: 0, y: 0 },
    end: { x: 120, y: 0 },
    level: LEVEL,
    thicknessSide: 'right',
  });
  if (!made.ok) throw new Error('wall');
  const data = cabinetHeights
    ? { ...made.data, attributes: { ...made.data.attributes, cabinetHeights } }
    : made.data;
  const h = harness([{ id: WALL, type: 'wall', schema_version: CURRENT_SCHEMA_VERSION, data }]);
  const face = {
    wallId: WALL,
    side: 'left',
    insideLength: 120,
    frame: { offset: 0, along: 1 },
    mirrored: false,
    height: 96,
  } as unknown as ElevationFace;
  return { ...h, face };
}

function kitchen() {
  const h = harness(sampleKitchenModel());
  const model = parsed(h.store);
  const level = model.find((o) => o.type === 'floor')!.id;
  type Line = { start: { y: number }; end: { y: number } };
  const isNorth = (o: ModelObject) => {
    if (o.type !== 'wall') return false;
    const g = o.data.geometry as Line;
    return g.start.y === D && g.end.y === D;
  };
  const northId = model.find(isNorth)!.id;
  const north = elevationFaces(model, level).find((f) => f.wallId === northId)!;
  return { ...h, north, level };
}

const drawn = (store: Pick<ModelStore, 'getState'>, face: ElevationFace, id: string) =>
  faceCabinets(parsed(store), face).cabinets.find((c) => c.objectId === id);

const geometryOf = (store: Pick<ModelStore, 'getState'>, id: string) =>
  store.getState().objects.get(id)?.data.geometry as { host: unknown; offset: number } | undefined;

const say = (key: MessageKey, params?: MessageParams) => createT('en', en)(key, params);

describe('EZD-3052 placing a cabinet in elevation', () => {
  it('AC-EZD-3052-1: B24 clicked at x 60 on an empty unmirrored 120" wall is hosted at offset 48, drawn 0 to 34 1/2"', () => {
    const w = loneWall();
    const id = w.place(w.face, 60);
    expect(id).not.toBeNull();
    expect(geometryOf(w.store, id!)).toEqual({
      host: { kind: 'wall', wallId: WALL, side: 'left' },
      offset: 48,
    });
    const attrs = w.store.getState().objects.get(id!)!.data.attributes as Record<string, unknown>;
    expect(attrs).toMatchObject({ code: 'B24', group: 'base', width: 24, depth: 24, height: 34.5 });
    expect(drawn(w.store, w.face, id!)).toMatchObject({ x0: 48, x1: 72, bottom: 0, top: 34.5 });
    expect(w.messages).toEqual([]);
    expect(w.selected).toEqual([[id]]);
  });

  it('a base cabinet takes the wall\'s base height, not its own: 0 to 36" on a wall whose base height is 36"', () => {
    const w = loneWall({ base: 36, wallTop: 84 });
    const id = w.place(w.face, 60)!;
    expect(drawn(w.store, w.face, id)).toMatchObject({ bottom: 0, top: 36 });
  });

  it('AC-EZD-3052-2: W1830 clicked low on the wall still hangs from the wall-cabinet top, 54" to 84"', () => {
    const w = loneWall();
    const id = w.place(w.face, 60, W1830)!;
    expect(geometryOf(w.store, id)?.offset).toBe(51);
    expect(drawn(w.store, w.face, id)).toMatchObject({ bottom: 54, top: 84 });
  });

  it('a wall cabinet hangs from the wall\'s own wall-cabinet top: 60" to 90" under a 90" top', () => {
    const w = loneWall({ base: 34.5, wallTop: 90 });
    const id = w.place(w.face, 60, W1830)!;
    expect(drawn(w.store, w.face, id)).toMatchObject({ bottom: 60, top: 90 });
  });

  it('a tall cabinet stands on the floor at its own height', () => {
    const w = loneWall();
    const id = w.place(w.face, 60, T2484)!;
    expect(drawn(w.store, w.face, id)).toMatchObject({ bottom: 0, top: 84 });
  });

  it('AC-EZD-3052-3: in the north elevation B24 is refused anywhere with the no-room message and adds nothing', () => {
    const k = kitchen();
    expect(k.north.mirrored).toBe(false);
    const before = k.store.getState().objects.size;
    const past = k.store.getState().past.length;
    const xs = [0, 9, 33, 72, 100, 140, k.north.insideLength];
    for (const x of xs) expect(k.place(k.north, x), `x ${x}`).toBeNull();
    expect(k.store.getState().objects.size).toBe(before);
    expect(k.store.getState().past.length).toBe(past);
    expect(k.messages).toHaveLength(xs.length);
    for (const m of k.messages) expect(say(...m)).toBe('No gap on this wall is wide enough for this cabinet');
  });

  it('AC-EZD-3052-3: in the north elevation W1830 clicked over RNG30 (18 to 48) places a wall cabinet there', () => {
    const k = kitchen();
    const id = k.place(k.north, 33, W1830);
    expect(id).not.toBeNull();
    const at = geometryOf(k.store, id!)!;
    expect(at.host).toEqual({ kind: 'wall', wallId: k.north.wallId, side: k.north.side });
    expect(at.offset).toBeGreaterThanOrEqual(18);
    expect(at.offset + 18).toBeLessThanOrEqual(48);
    expect(drawn(k.store, k.north, id!)).toMatchObject({ bottom: 54, top: 84 });
    expect(k.messages).toEqual([]);
  });

  it('AC-EZD-3052-4: a second B24 clicked within 8" of the first one\'s edge lands touching it; one undo step each; on the Plan', () => {
    const w = loneWall();
    const p0 = w.store.getState().past.length;
    const first = w.place(w.face, 60)!;
    expect(w.store.getState().past.length).toBe(p0 + 1);
    // Centre 90: first 78 to 102, its start 6" from the first box's end at 72, so it meets it.
    const second = w.place(w.face, 90)!;
    expect(w.store.getState().past.length).toBe(p0 + 2);
    expect(geometryOf(w.store, second)?.offset).toBe(72);
    const plan = cabinetPlanItems(parsed(w.store), LEVEL);
    expect(plan.some((i) => i.objectId === first)).toBe(true);
    expect(plan.some((i) => i.objectId === second)).toBe(true);
    w.store.undo();
    expect(w.store.getState().objects.has(second)).toBe(false);
    expect(w.store.getState().objects.has(first)).toBe(true);
    w.store.undo();
    expect(w.store.getState().objects.has(first)).toBe(false);
    expect(cabinetPlanItems(parsed(w.store), LEVEL)).toEqual([]);
  });

  it('the placement is un-mirrored on a mirrored face: x 60 on a mirrored 120" face is centre 60, x 90 is centre 30', () => {
    const w = loneWall();
    const mirrored = { ...w.face, mirrored: true, frame: { offset: 120, along: -1 } } as ElevationFace;
    const id = w.place(mirrored, 90)!;
    expect(geometryOf(w.store, id)?.offset).toBe(18);
    expect(drawn(w.store, mirrored, id)).toMatchObject({ x0: 78, x1: 102 });
  });

  it('a click off the face places nothing and says nothing; no cabinet chosen says to pick one', () => {
    const w = loneWall();
    expect(w.place(w.face, -0.5)).toBeNull();
    expect(w.place(w.face, 120.5)).toBeNull();
    expect(w.messages).toEqual([]);
    expect(placeCabinetInElevation(w.face, 60, undefined, { base: w.base, layers: w.layers })).toBeNull();
    expect(w.messages.map((m) => say(...m))).toEqual(['Pick a cabinet first']);
    expect(w.store.getState().objects.size).toBe(1);
  });

  it('a cabinet placed while its layer is off turns the layer on', () => {
    const w = loneWall();
    w.layers.set('wall_cabinets', { visible: false });
    w.place(w.face, 60, W1830);
    expect(w.layers.get('wall_cabinets').visible).toBe(true);
  });
});

describe('EZD-3052 the preview', () => {
  it('shows where the box will land, snapped as the click would place it, and a refusal', () => {
    const w = loneWall();
    const first = w.place(w.face, 60)!;
    expect(first).not.toBeNull();
    const model = parsed(w.store);
    expect(cabinetPreviewAt(model, w.face, 90, B24)).toEqual({ x0: 72, x1: 96, bottom: 0, top: 34.5 });
    expect(cabinetPreviewAt(model, w.face, 10, W1830)).toEqual({ x0: 0, x1: 18, bottom: 54, top: 84 });
    expect(cabinetPreviewAt(model, w.face, 130, B24)).toBeNull();
    expect(cabinetPreviewAt(model, w.face, 60, undefined)).toBeNull();
    // Nothing is written by a preview.
    expect(w.store.getState().objects.size).toBe(2);
    const k = kitchen();
    expect(cabinetPreviewAt(parsed(k.store), k.north, 72, B24)).toBe('refused');
  });
});

const key = (k: string, over: Partial<KeyboardEvent> = {}) =>
  ({ key: k, code: '', shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, defaultPrevented: false, target: null, ...over }) as KeyboardEvent;

describe('EZD-3052 the Cabinet tool\'s key and rail button', () => {
  it('C selects the tool while the viewer may edit; Esc leaves it; not without edit', () => {
    const page = createFeaturePage('elevation');
    expect(elevationToolKey(page.elevationTool, key('c'), false)).toBe(false);
    expect(page.elevationTool.get().on).toBe(false);
    expect(elevationToolKey(page.elevationTool, key('c'), true)).toBe(true);
    expect(page.elevationTool.get()).toMatchObject({ on: true, tool: 'cabinet' });
    expect(elevationToolKey(page.elevationTool, key('Escape'), true)).toBe(true);
    expect(page.elevationTool.get().on).toBe(false);
  });

  it('Cabinet follows Plumbing on the rail, with the key C; a press turns it on and the chosen cabinet is kept', () => {
    const page = createFeaturePage('elevation');
    const rail = () => elevationRail(page, DEFAULT_BINDINGS);
    const extra = rail().extra ?? [];
    expect(extra.map((e) => e.tool.id)).toEqual([
      'elevation-electrical',
      'elevation-wall-lights',
      'elevation-plumbing',
      CABINET,
      'elevation-zones',
    ]);
    expect(extra[3]!.tool).toMatchObject({ shortcut: 'C', label: 'office.tool.cabinet' });
    expect(extra[3]!.like).toBe('wall');
    expect(rail().onSelect(CABINET)).toBe(true);
    expect(page.elevationTool.get()).toMatchObject({ on: true, tool: 'cabinet' });
    page.elevationTool.set({ ...page.elevationTool.get(), cabinet: W1830 });
    expect(page.elevationTool.get().cabinet?.code).toBe('W1830');
    rail().onSelect(CABINET);
    expect(page.elevationTool.get().on).toBe(false);
    expect(page.elevationTool.get().cabinet?.code).toBe('W1830');
  });
});

describe('EZD-3052 the Cabinet tool\'s card', () => {
  afterEach(() => vi.unstubAllGlobals());

  const card = (load: Parameters<typeof CabinetCard>[0]['initial']) => {
    const page = createFeaturePage('elevation');
    page.elevationTool.set({ on: true, kind: 'receptacle_duplex', tool: 'cabinet' });
    return renderToStaticMarkup(
      <MessagesProvider language="en" messages={catalogFor('office', 'en')}>
        <CabinetCard tool={page.elevationTool} initial={load} />
      </MessagesProvider>,
    );
  };

  it('lists the standard configurations by code and name, with nothing chosen first, and the hint', () => {
    const html = card({ kind: 'ready', cabinets: [B24, W1830, T2484] });
    expect(html).toContain('data-testid="elevation-cabinet-tool"');
    const options = [...html.matchAll(/<option[^>]*>([^<]*)<\/option>/g)].map((m) => m[1]);
    expect(options).toEqual(['Pick a cabinet first', 'B24 Base cabinet', 'W1830 Wall cabinet', 'T2484 Tall cabinet']);
    expect(html).toContain("Click the wall to add it to that wall&#x27;s run");
  });

  it('says it is loading, and when the catalog has none', () => {
    expect(card({ kind: 'loading' })).toContain('Loading cabinets…');
    expect(card({ kind: 'ready', cabinets: [] })).toContain('No standard cabinets in the catalog');
    expect(card({ kind: 'failed' })).toContain('Cabinets did not load. Try again.');
  });

  it('reads the list from the Plan picker\'s catalog read and leaves out rows that are not standard configurations', async () => {
    const fetchStub = vi.fn(async () =>
      new Response(
        JSON.stringify({
          cabinets: [
            { id: 'c1', name: 'Base cabinet', subcategory: 'base', model: 'B24', width: 24, depth: 24, height: 34.5, installSpecs: { group: 'base', counter: true } },
            { id: 'c2', name: 'Filler', subcategory: 'filler', model: 'F3', width: 3, depth: 24, height: 34.5, installSpecs: {} },
          ],
        }),
        { status: 200 },
      ),
    );
    vi.stubGlobal('fetch', fetchStub);
    const list = await loadElevationCabinets();
    expect(fetchStub).toHaveBeenCalledWith('/api/catalog?view=cabinets', expect.anything());
    expect(list.map((c) => c.code)).toEqual(['B24']);
  });
});

describe('EZD-3052 the rail before the Elevation module has loaded', () => {
  it('shows Select, Check and Help only (never the Plan tools), with Select on', async () => {
    const { feature } = await import('../../editor/features/elevation');
    const page = createFeaturePage('elevation');
    const ctx = { ready: {}, page, chosenView: 'elevation' } as unknown as Parameters<
      NonNullable<typeof feature.railProps>
    >[0];
    const props = feature.railProps?.(ctx) as { screen?: { tools: readonly string[]; activeId: string; extra?: unknown } };
    expect(props.screen?.tools).toEqual(['select', 'check', 'help']);
    expect(props.screen?.activeId).toBe('select');
    expect(props.screen?.extra).toBeUndefined();
  });
});
