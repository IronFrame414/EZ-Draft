// EZD-3043 (AC-EZD-3043-2, AC-EZD-3043-3, AC-EZD-3043-5; 2.5D build spec "Generated views > Elevations": "One per wall face ... A wall
// picker and previous and next buttons switch walls"): the Elevation screen's parts drawn to markup (node environment)
// over the sample kitchen (packages/geometry/src/fixtures/sample-kitchen.ts: 145 1/2" x 169 1/2" inside, walls 96"
// high), with its walls numbered north 1, east 2, south 3, the south wall's demo part 4, west 5. Words are the
// vault/build/assumptions/EZD-3043.md wording rows. The clicks and keys themselves are in e2e/elevation-view.spec.ts.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { sampleKitchenModel } from '@ezdraft/geometry/fixtures';
import type { EditorFeatureContext, FeatureReady } from '../../editor/features/types';
import { createFloorView } from '../../editor/floors/floors';
import type { Objects } from '../../editor/model/patches';
import { createFeaturePage } from '../../editor/shared/feature-page';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { SCREEN_MESSAGES } from '../../server/messages/screen-prefixes';
import { DEVICE_KIND_SYMBOL } from '@ezdraft/geometry/elevations';
import { DEVICE_SYMBOL } from '../../editor/ceiling/detail-marks';
import { DEVICE_KIND_ITEMS } from '../../lib/catalog/device-items';
import { createLayerSetting, type LayerSetting } from '../../editor/layers/layer-setting';
import { createModelLayerState } from '../../editor/layers/model-layer-state';
import { readFileSync } from 'node:fs';
import { parseStoredObject } from '@ezdraft/geometry';
import { LeftPanel } from '../../editor/layers/LeftPanel';
import { createModelStore } from '../../editor/model/model-store';
import {
  ElevationPart,
  elevationItemShown,
  elevationLayerIndex,
  selectWhenPickable,
  stepIndex,
  toggleElevationLayer,
} from './ElevationView';

type ObjectValue = Objects extends ReadonlyMap<string, infer V> ? V : never;

const PREFIXES: readonly string[] = SCREEN_MESSAGES['elevation-view'];
const messages = Object.fromEntries(
  Object.entries(catalogFor('office', 'en')).filter(([k]) => PREFIXES.some((p) => k.startsWith(p))),
);

type Line = { start: { x: number; y: number }; end: { x: number; y: number } };
const W = 145.5;
const D = 169.5;
// The wall numbers, by the wall's stored line.
const NUMBER_OF: [Line, number][] = [
  [{ start: { x: 0, y: D }, end: { x: W, y: D } }, 1],
  [{ start: { x: W, y: 0 }, end: { x: W, y: D } }, 2],
  [{ start: { x: 90, y: 0 }, end: { x: W, y: 0 } }, 3],
  [{ start: { x: 0, y: 0 }, end: { x: 90, y: 0 } }, 4],
  [{ start: { x: 0, y: 0 }, end: { x: 0, y: D } }, 5],
];
const same = (a: Line, b: Line) => JSON.stringify(a) === JSON.stringify(b);

function kitchenObjects(): Objects {
  const out = new Map<string, ObjectValue>();
  for (const o of sampleKitchenModel()) {
    let data = o.data as Record<string, unknown>;
    if (o.type === 'wall') {
      const g = data.geometry as Line;
      const n = NUMBER_OF.find(([line]) => same(line, { start: g.start, end: g.end }))![1];
      data = { ...data, attributes: { ...(data.attributes as object), number: n } };
    }
    out.set(o.id, { type: o.type, schemaVersion: o.schema_version, data } as ObjectValue);
  }
  return out;
}

// EZD-3048: the session's layer setting with its one model layer store attached, as create-controllers.ts makes it
// (every layer on).
function sessionLayers(objects: Objects): LayerSetting {
  const layers = createLayerSetting({ version: () => 0, subscribe: () => () => {} });
  layers.attachModelLayers(createModelLayerState(), () => objects);
  return layers;
}

function ctxOver(objects: Objects, layers = sessionLayers(objects)) {
  const page = createFeaturePage('elevation');
  const store = { getState: () => ({ objects }), subscribe: () => () => {} };
  const ctx = {
    projectId: 'p',
    tool: null,
    store: null,
    floors: createFloorView(),
    mayEdit: true,
    defaults: null,
    canManageDefaults: false,
    page,
    ready: { controllers: { routed: store, layers } } as unknown as FeatureReady,
    chosenView: 'elevation',
    shownView: 'elevation',
  } as unknown as EditorFeatureContext;
  return { ctx, page, layers };
}

const draw = (ctx: EditorFeatureContext, part: 'panel' | 'canvas') =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={messages}>
      <ElevationPart part={part} ctx={ctx} />
    </MessagesProvider>,
  );

const attr = (html: string, testId: string, name: string) =>
  new RegExp(`data-testid="${testId}"[^>]*?${name}="([^"]*)"`).exec(html)?.[1] ??
  new RegExp(`${name}="([^"]*)"[^>]*?data-testid="${testId}"`).exec(html)?.[1];

const labels = (html: string) =>
  [...html.matchAll(/data-testid="elevation-face"[^>]*>([^<]*)</g)].map((m) => m[1]);

describe('EZD-3043 Elevation screen', () => {
  it('AC-EZD-3043-2: the picker lists the five faces and the first, the north wall, draws 145 1/2" wide by 96" high', () => {
    const { ctx } = ctxOver(kitchenObjects());
    const panel = draw(ctx, 'panel');
    expect(labels(panel)).toEqual([
      'Wall 1 · Kitchen',
      'Wall 2 · Kitchen',
      'Wall 3 · Kitchen',
      'Wall 4 · Kitchen',
      'Wall 5 · Kitchen',
    ]);
    // The first is current.
    expect(panel.match(/aria-current="true"/g)).toHaveLength(1);
    expect(panel).toMatch(/aria-current="true"[^>]*>Wall 1 · Kitchen</);
    const canvas = draw(ctx, 'canvas');
    expect(attr(canvas, 'elevation-outline', 'data-width')).toBe('145.5');
    expect(attr(canvas, 'elevation-outline', 'data-height')).toBe('96');
    expect(attr(canvas, 'elevation-outline', 'points')).toBe('0,0 145.5,0 145.5,96 0,96');
    expect(canvas).toContain('>Wall 1 · Kitchen</h2>');
  });

  it('AC-EZD-3043-3: the picker and both steps are labelled buttons', () => {
    const { ctx } = ctxOver(kitchenObjects());
    const panel = draw(ctx, 'panel');
    expect(panel.match(/<button type="button"[^>]*data-testid="elevation-face"/g)).toHaveLength(5);
    expect(panel).toMatch(/<nav[^>]*aria-labelledby="elevation-walls-label"/);
    expect(panel).toContain('id="elevation-walls-label">Walls</h2>');
    const canvas = draw(ctx, 'canvas');
    expect(canvas).toMatch(
      /<button type="button"[^>]*data-testid="elevation-previous"[^>]*>Previous</,
    );
    expect(canvas).toMatch(/<button type="button"[^>]*data-testid="elevation-next"[^>]*>Next</);
  });

  it('AC-EZD-3043-3: Next and Previous wrap at the ends of the list', () => {
    expect(stepIndex(0, 1, 5)).toBe(1);
    expect(stepIndex(4, 1, 5)).toBe(0);
    expect(stepIndex(0, -1, 5)).toBe(4);
    expect(stepIndex(3, -1, 5)).toBe(2);
  });

  it('AC-EZD-3043-3: a chosen face shows; a held face that is gone shows the first', () => {
    const objects = kitchenObjects();
    const { ctx, page } = ctxOver(objects);
    const east = [...objects].find(
      ([, v]) =>
        v.type === 'wall' && (v.data as { attributes: { number: number } }).attributes.number === 2,
    )![0];
    page.elevationFace.set({ wallId: east.toUpperCase(), side: 'left' });
    expect(draw(ctx, 'canvas')).toContain('>Wall 2 · Kitchen</h2>');
    expect(attr(draw(ctx, 'canvas'), 'elevation-outline', 'data-width')).toBe('169.5');
    expect(draw(ctx, 'panel')).toMatch(/aria-current="true"[^>]*>Wall 2 · Kitchen</);
    page.elevationFace.set({ wallId: east, side: 'right' });
    expect(draw(ctx, 'canvas')).toContain('>Wall 1 · Kitchen</h2>');
  });

  it('AC-EZD-3043-5: a project with no walls shows the empty state and no error', () => {
    const only = new Map<string, ObjectValue>();
    for (const [id, v] of kitchenObjects()) if (v.type === 'floor') only.set(id, v);
    const { ctx } = ctxOver(only);
    const canvas = draw(ctx, 'canvas');
    expect(canvas).toContain(
      'No elevations yet. Draw walls around a room on the Plan to see them here.',
    );
    expect(canvas).not.toContain('elevation-outline');
    expect(canvas).not.toContain('elevation-next');
    expect(labels(draw(ctx, 'panel'))).toEqual([]);
    // And with no floor at all.
    expect(draw(ctxOver(new Map()).ctx, 'canvas')).toContain('data-testid="elevation-empty"');
  });

  it('draws nothing before the editor is ready', () => {
    const { ctx } = ctxOver(kitchenObjects());
    expect(draw({ ...ctx, ready: undefined }, 'canvas')).not.toContain('elevation-screen');
    expect(draw({ ...ctx, ready: undefined }, 'panel')).not.toContain('elevation-picker');
  });
});

// EZD-3046 (AC-EZD-3046-2, -3; spec "Generated views > Elevations": devices at true height): the west wall, wall 5,
// runs south to north with the room on its right face, so its viewer is not mirrored; the switch at 48" and the
// receptacle at 16" are both 79 3/4" from its south inside end, a second receptacle at 37 3/4", 16"
// (fixtures/sample-kitchen.ts). The room's recessed lights are ceiling hosted and are on no wall.
describe('EZD-3046 devices in the Elevation drawing', () => {
  const deviceRows = (html: string) =>
    [...html.matchAll(/data-testid="elevation-device"([^>]*)>/g)].map((m) => {
      const a = (n: string) => new RegExp(`${n}="([^"]*)"`).exec(m[1]!)![1];
      return { id: a('data-object-id'), x: a('data-x'), y: a('data-y') };
    });
  const westFace = (objects: Objects) => {
    const west = [...objects].find(
      ([, v]) =>
        v.type === 'wall' && (v.data as { attributes: { number: number } }).attributes.number === 5,
    )![0];
    const { ctx, page } = ctxOver(objects);
    page.elevationFace.set({ wallId: west, side: 'right' });
    return { ctx, west };
  };

  it('AC-EZD-3046-2: wall 5 draws its switch and receptacle at one x, at 48 and 16, under Electrical', () => {
    const objects = kitchenObjects();
    const { ctx } = westFace(objects);
    const canvas = draw(ctx, 'canvas');
    expect(canvas).toContain('>Wall 5 · Kitchen</h2>');
    expect(deviceRows(canvas).map(({ x, y }) => [x, y])).toEqual([
      ['79.75', '48'],
      ['79.75', '16'],
      ['37.75', '16'],
    ]);
    // One layer group, Electrical, holding all three.
    expect(
      [...canvas.matchAll(/data-testid="elevation-layer" data-layer="([^"]*)"/g)].map((m) => m[1]),
    ).toEqual(['electrical']);
    // No recessed light (ceiling hosted) shows on the face.
    const ceiling = [...objects]
      .filter(
        ([, v]) =>
          v.type === 'device' &&
          (v.data as { attributes: { kind: string } }).attributes.kind === 'recessed_light',
      )
      .map(([id]) => id);
    expect(ceiling.length).toBeGreaterThan(0);
    for (const id of ceiling) expect(canvas).not.toContain(id);
  });

  it('AC-EZD-3046-3: a wall sconce at 66 and an ice maker box at 12 draw under Lighting and Plumbing; a demo device is dashed', () => {
    const objects = kitchenObjects() as Map<string, ObjectValue>;
    const { west } = westFace(objects);
    const dev = (id: string, kind: string, offset: number, height: number, status = 'new') => {
      const level = [...objects].find(([, v]) => v.type === 'floor')![0];
      const version = [...objects].find(([, v]) => v.type === 'device')![1].schemaVersion;
      objects.set(id, {
        type: 'device',
        schemaVersion: version,
        data: {
          geometry: { host: { kind: 'wall', wallId: west, side: 'right', offset, height } },
          status,
          level,
          attributes: { kind },
        },
      } as ObjectValue);
    };
    dev('00000000-0000-4000-8000-000000000901', 'wall_sconce', 120, 66);
    dev('00000000-0000-4000-8000-000000000902', 'ice_maker_box', 140, 12);
    dev('00000000-0000-4000-8000-000000000903', 'switch_single', 100, 48, 'demo');
    const { ctx } = westFace(objects);
    const canvas = draw(ctx, 'canvas');
    const rows = deviceRows(canvas);
    expect(rows).toContainEqual({ id: '00000000-0000-4000-8000-000000000901', x: '120', y: '66' });
    expect(rows).toContainEqual({ id: '00000000-0000-4000-8000-000000000902', x: '140', y: '12' });
    expect(
      [...canvas.matchAll(/data-testid="elevation-layer" data-layer="([^"]*)"/g)].map((m) => m[1]),
    ).toEqual(['demo', 'electrical', 'lighting', 'plumbing']);
    const group = (layer: string) =>
      new RegExp(`data-layer="${layer}">(.*?)</g></g>`).exec(canvas)![1]!;
    expect(group('lighting')).toContain('000000000901');
    expect(group('plumbing')).toContain('000000000902');
    expect(group('demo')).toContain('000000000903');
    expect(group('demo')).toMatch(/class="[^"]*demo/);
    expect(group('electrical')).not.toMatch(/class="[^"]*demo/);
  });

  it('the elevation reads each device kind through the same symbol id as the plan and the catalog seed', () => {
    expect(DEVICE_KIND_SYMBOL).toEqual(DEVICE_SYMBOL);
    for (const [kind, item] of Object.entries(DEVICE_KIND_ITEMS))
      expect(DEVICE_KIND_SYMBOL[kind as keyof typeof DEVICE_KIND_SYMBOL]).toBe(item!.subcategory);
  });
});

// EZD-3044 (AC-EZD-3044-1; spec "Generated views > Elevations": wall outline, floor line, openings, ceiling outline):
// the canvas draws wallFaceElevation. Wall 5 (west, not mirrored) holds the 32" x 80" door centred 97 3/4" from its
// south end, x 81 3/4 to 113 3/4; wall 1 (north) the 36" window from 44" to 86" at x 90 to 126; the kitchen's
// ceiling is flat at 96 (fixtures/sample-kitchen.ts).
describe('EZD-3044 the Elevation drawing', () => {
  const openingRows = (html: string) =>
    [...html.matchAll(/data-testid="elevation-opening"([^>]*)>/g)].map((m) => {
      const a = (n: string) => new RegExp(`${n}="([^"]*)"`).exec(m[1]!)![1];
      return [a('data-kind'), a('data-x0'), a('data-x1'), a('data-y0'), a('data-y1')];
    });

  it('AC-EZD-3044-1: wall 1 draws its window, the floor line and the flat ceiling outline', () => {
    const { ctx } = ctxOver(kitchenObjects());
    const canvas = draw(ctx, 'canvas');
    expect(openingRows(canvas)).toEqual([['window', '90', '126', '44', '86']]);
    expect(canvas).toContain('data-testid="elevation-floor"');
    expect(attr(canvas, 'elevation-ceiling', 'data-kind')).toBe('flat');
    expect(attr(canvas, 'elevation-ceiling-line', 'data-points')).toBe('0,96 145.5,96');
  });

  it('AC-EZD-3044-1: wall 5 draws its door from 0 to 80 over a 169 1/2" outline', () => {
    const objects = kitchenObjects();
    const west = [...objects].find(
      ([, v]) =>
        v.type === 'wall' && (v.data as { attributes: { number: number } }).attributes.number === 5,
    )![0];
    const { ctx, page } = ctxOver(objects);
    page.elevationFace.set({ wallId: west, side: 'right' });
    const canvas = draw(ctx, 'canvas');
    expect(attr(canvas, 'elevation-outline', 'points')).toBe('0,0 169.5,0 169.5,96 0,96');
    expect(openingRows(canvas)).toEqual([['door', '81.75', '113.75', '0', '80']]);
  });
});

// EZD-3048 (AC-EZD-3048-1 to -4; spec "UI requirements > Screen layout": "Left panel: ... walls and layers in
// Elevation"; "Generated views > Layers"): the panel's Walls and Layers sections over the session's one model layer
// store. The ten layers' names and order are the spec's Layers table (Walls, Demo, Doors and windows, Base cabinets,
// Wall cabinets, Tall cabinets, Electrical, Lighting, Plumbing, Dimensions). Wall 3 is the south wall's east part;
// wall 5 (west) holds two receptacles and a switch (fixtures/sample-kitchen.ts); a wall sconce is added on it as a
// light. The clicks themselves are in e2e/elevation-view.spec.ts.
describe('EZD-3048 Walls and layers panel in Elevation', () => {
  const LAYER_NAMES = [
    'Walls',
    'Demo',
    'Doors and windows',
    'Base cabinets',
    'Wall cabinets',
    'Tall cabinets',
    'Electrical',
    'Lighting',
    'Plumbing',
    'Dimensions',
  ];
  const layerRows = (html: string) =>
    [
      ...html.matchAll(/<button([^>]*data-testid="elevation-layer-row"[^>]*)><span[^>]*>([^<]*)</g),
    ].map((m) => ({
      id: /data-model-layer="([^"]*)"/.exec(m[1]!)![1],
      on: /data-on="([^"]*)"/.exec(m[1]!)![1],
      pressed: /aria-pressed="([^"]*)"/.exec(m[1]!)![1],
      name: m[2],
    }));
  const wallNumbered = (objects: Objects, n: number) =>
    [...objects].find(
      ([, v]) =>
        v.type === 'wall' && (v.data as { attributes: { number: number } }).attributes.number === n,
    )![0];
  const layerGroups = (html: string) =>
    [...html.matchAll(/data-testid="elevation-layer" data-layer="([^"]*)"/g)].map((m) => m[1]);

  it('AC-EZD-3048-1: the panel lists the five faces and the ten layers; the third wall chosen is current and shown', () => {
    const objects = kitchenObjects();
    const { ctx, page } = ctxOver(objects);
    const panel = draw(ctx, 'panel');
    expect(labels(panel)).toEqual([
      'Wall 1 · Kitchen',
      'Wall 2 · Kitchen',
      'Wall 3 · Kitchen',
      'Wall 4 · Kitchen',
      'Wall 5 · Kitchen',
    ]);
    expect(panel).toContain('id="elevation-layers-label">Layers</h2>');
    expect(layerRows(panel).map((r) => r.name)).toEqual(LAYER_NAMES);
    // Every layer on in a new session (create-controllers.ts turns Demo on for the Plan).
    expect(layerRows(panel).every((r) => r.on === 'true' && r.pressed === 'true')).toBe(true);
    // Choosing the third row holds its face (the row's press), so the panel, the title and the drawing agree.
    page.elevationFace.set({ wallId: wallNumbered(objects, 3), side: 'left' });
    const after = draw(ctx, 'panel');
    expect(after.match(/aria-current="true"/g)).toHaveLength(1);
    expect(after).toMatch(/aria-current="true"[^>]*>Wall 3 · Kitchen</);
    const canvas = draw(ctx, 'canvas');
    expect(canvas).toContain('>Wall 3 · Kitchen</h2>');
    expect(attr(canvas, 'elevation-drawing', 'data-wall-id')).toBe(wallNumbered(objects, 3));
  });

  it('AC-EZD-3048-2: Electrical off hides the receptacles and switch and leaves the light; the Plan panel shows it off', () => {
    const objects = kitchenObjects() as Map<string, ObjectValue>;
    const west = wallNumbered(objects, 5);
    const level = [...objects].find(([, v]) => v.type === 'floor')![0];
    const version = [...objects].find(([, v]) => v.type === 'device')![1].schemaVersion;
    objects.set('00000000-0000-4000-8000-000000000911', {
      type: 'device',
      schemaVersion: version,
      data: {
        geometry: { host: { kind: 'wall', wallId: west, side: 'right', offset: 120, height: 66 } },
        status: 'new',
        level,
        attributes: { kind: 'wall_sconce' },
      },
    } as ObjectValue);
    const { ctx, page, layers } = ctxOver(objects);
    page.elevationFace.set({ wallId: west, side: 'right' });
    expect(layerGroups(draw(ctx, 'canvas'))).toEqual(['electrical', 'lighting']);

    toggleElevationLayer(layers.modelLayers(), 'electrical');
    const canvas = draw(ctx, 'canvas');
    expect(layerGroups(canvas)).toEqual(['lighting']);
    expect(canvas).toContain('000000000911');
    expect(canvas.match(/data-testid="elevation-device"/g)).toHaveLength(1);
    expect(layerRows(draw(ctx, 'panel')).find((r) => r.id === 'electrical')).toMatchObject({
      on: 'false',
      pressed: 'false',
    });

    // The Plan's panel reads the same store: its Electrical eye is off, the others on.
    const plan = renderToStaticMarkup(
      <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
        <LeftPanel
          store={{ ...createModelStore({ objects }), applyEdit: () => {} } as never}
          layers={layers}
          selection={
            {
              getUi: () => ({ ids: [], selectMore: false }),
              subscribe: () => () => {},
              select: () => {},
            } as never
          }
          showObject={() => true}
          canEdit
        />
      </MessagesProvider>,
    );
    expect(attr(plan, 'model-layer-eye-electrical', 'data-on')).toBe('false');
    expect(attr(plan, 'model-layer-eye-lighting', 'data-on')).toBe('true');
    // And pressed again, it is back on in both.
    toggleElevationLayer(layers.modelLayers(), 'electrical');
    expect(layerGroups(draw(ctx, 'canvas'))).toEqual(['electrical', 'lighting']);
  });

  it('AC-EZD-3048-3: Base and Wall cabinets off hide those cabinets and their counters; the outline and floor line stay', () => {
    const kitchen = sampleKitchenModel();
    const model = kitchen.flatMap((o) => {
      const r = parseStoredObject(o);
      return r.ok ? [r.object] : [];
    });
    // The kitchen's counters are on its base boxes (counter: true); a countertop piece object is on Base cabinets too.
    const piece = '00000000-0000-4000-8000-000000000921';
    const layerOfId = elevationLayerIndex([
      ...model,
      { id: piece, type: 'countertop_piece', data: {} } as unknown as (typeof model)[number],
    ]);
    const { ctx, layers } = ctxOver(kitchenObjects());
    const store = layers.modelLayers();
    toggleElevationLayer(store, 'base_cabinets');
    toggleElevationLayer(store, 'wall_cabinets');
    const of = (pick: (o: (typeof kitchen)[number]) => boolean) =>
      kitchen.filter(pick).map((o) => o.id);
    const box = (t: string) => (o: (typeof kitchen)[number]) =>
      o.type === 'cabinet_box' &&
      (o.data as { attributes: { boxType: string } }).attributes.boxType === t;
    const base = of(box('base'));
    const upper = of(box('wall'));
    const counters = [piece];
    expect(base.length).toBeGreaterThan(0);
    expect(upper.length).toBe(5);
    for (const id of [...base, ...upper, ...counters])
      expect(elevationItemShown(layerOfId, id, store)).toBe(false);
    // Tall cabinets and the walls are still shown.
    for (const id of [
      ...of(box('tall')),
      ...of((o) => o.type === 'wall' && (o.data as { status: string }).status !== 'demo'),
    ])
      expect(elevationItemShown(layerOfId, id, store)).toBe(true);
    const canvas = draw(ctx, 'canvas');
    expect(attr(canvas, 'elevation-outline', 'points')).toBe('0,0 145.5,0 145.5,96 0,96');
    expect(canvas).toContain('data-testid="elevation-floor"');
  });

  it('the Walls layer hides only the wall fill; with every layer off the outline and floor line stay', () => {
    const { ctx, layers } = ctxOver(kitchenObjects());
    expect(draw(ctx, 'canvas')).toContain('data-testid="elevation-wall-fill"');
    const store = layers.modelLayers();
    toggleElevationLayer(store, 'walls');
    let canvas = draw(ctx, 'canvas');
    expect(canvas).not.toContain('elevation-wall-fill');
    expect(attr(canvas, 'elevation-outline', 'points')).toBe('0,0 145.5,0 145.5,96 0,96');
    expect(canvas).toContain('data-testid="elevation-floor"');
    // Doors and windows off hides the north wall's window.
    expect(canvas).toContain('data-testid="elevation-opening"');
    for (const id of [
      'demo',
      'doors_windows',
      'base_cabinets',
      'wall_cabinets',
      'tall_cabinets',
      'electrical',
      'lighting',
      'plumbing',
      'dimensions',
    ] as const)
      toggleElevationLayer(store, id);
    canvas = draw(ctx, 'canvas');
    expect(canvas).not.toContain('data-testid="elevation-opening"');
    expect(canvas).toContain('data-testid="elevation-outline"');
    expect(canvas).toContain('data-testid="elevation-floor"');
    expect(canvas).toContain('data-testid="elevation-ceiling-line"');
  });

  it('AC-EZD-3048-4: every wall row and layer row is a button with a name and a focus ring', () => {
    const { ctx } = ctxOver(kitchenObjects());
    const panel = draw(ctx, 'panel');
    expect(
      panel.match(/<button type="button"[^>]*data-testid="elevation-face"[^>]*>[^<]+</g),
    ).toHaveLength(5);
    expect(
      panel.match(
        /<button type="button"[^>]*data-testid="elevation-layer-row"[^>]*><span[^>]*>[^<]+</g,
      ),
    ).toHaveLength(10);
    expect(panel).toMatch(/<section[^>]*aria-labelledby="elevation-layers-label"/);
    const css = readFileSync(new URL('./ElevationView.module.css', import.meta.url), 'utf8');
    expect(css).toMatch(
      /\.face:focus-visible,\s*\.layer:focus-visible\s*\{\s*outline: 2px solid var\(--ez-cobalt\)/,
    );
  });
});

// EZD-3053 (decision "Spec Q9"; AC-EZD-3053-4): the picker lists the five wall faces, then the island's four sides
// (front, back, left end, right end; labels in vault/build/assumptions/EZD-3053.md), and the canvas draws a run side.
describe('EZD-3053 island sides in the Elevation picker', () => {
  const runSides = (html: string) =>
    [...html.matchAll(/data-testid="elevation-run-side"[^>]*>([^<]*)</g)].map((m) => m[1]);
  const entries = (html: string) =>
    [...html.matchAll(/data-testid="elevation-(?:face|run-side)"[^>]*>([^<]*)</g)].map((m) => m[1]);
  const islandId = (objects: Objects) =>
    [...objects].find(
      ([, v]) =>
        v.type === 'cabinet_run' && (v.data as { attributes: { name: string } }).attributes.name === 'Island',
    )![0];
  const NINE = [
    'Wall 1 · Kitchen',
    'Wall 2 · Kitchen',
    'Wall 3 · Kitchen',
    'Wall 4 · Kitchen',
    'Wall 5 · Kitchen',
    'Island · Front',
    'Island · Back',
    'Island · Left end',
    'Island · Right end',
  ];

  it('AC-EZD-3053-4: five wall faces and then the island\'s four sides, as buttons in the one list', () => {
    const { ctx } = ctxOver(kitchenObjects());
    const panel = draw(ctx, 'panel');
    expect(entries(panel)).toEqual(NINE);
    expect(runSides(panel)).toEqual(NINE.slice(5));
    expect(panel.match(/<button type="button"[^>]*data-testid="elevation-run-side"/g)).toHaveLength(4);
  });

  it('AC-EZD-3053-4: Next steps from wall 5 to the island front and from the right end back to wall 1', () => {
    expect(stepIndex(4, 1, 9)).toBe(5);
    expect(stepIndex(8, 1, 9)).toBe(0);
    expect(stepIndex(0, -1, 9)).toBe(8);
    const objects = kitchenObjects();
    const { ctx, page } = ctxOver(objects);
    const run = islandId(objects);
    for (const [side, label] of [
      ['front', 'Island · Front'],
      ['back', 'Island · Back'],
      ['left', 'Island · Left end'],
      ['right', 'Island · Right end'],
    ] as const) {
      page.elevationFace.set({ runId: run.toUpperCase(), side });
      expect(draw(ctx, 'canvas')).toContain(`>${label}</h2>`);
      expect(draw(ctx, 'panel')).toMatch(new RegExp(`aria-current="true"[^>]*>${label}<`));
    }
  });

  it('AC-EZD-3053-1: the island front draws 72" wide with its three boxes to 34 1/2" and the counter to 36"', () => {
    const objects = kitchenObjects();
    const { ctx, page } = ctxOver(objects);
    page.elevationFace.set({ runId: islandId(objects), side: 'front' });
    const canvas = draw(ctx, 'canvas');
    expect(attr(canvas, 'elevation-drawing', 'data-width')).toBe('72');
    expect(canvas.match(/data-testid="elevation-cabinet"/g)).toHaveLength(3);
    const codes = [...canvas.matchAll(/data-testid="elevation-cabinet"[^>]*data-code="([^"]*)"/g)].map((m) => m[1]);
    expect(codes).toEqual(['B24', 'DB24', 'B24']);
    expect([...canvas.matchAll(/data-testid="elevation-cabinet"[^>]*data-y1="([^"]*)"/g)].map((m) => m[1])).toEqual([
      '34.5',
      '34.5',
      '34.5',
    ]);
    expect(attr(canvas, 'elevation-counter', 'data-y1')).toBe('36');
    expect(attr(canvas, 'elevation-counter', 'data-x1')).toBe('72');
    expect(canvas).toContain('data-testid="elevation-floor"');
  });
});

// EZD-3053: a press on a device the plan's pick index does not hold yet (its pick point waits for a lazy part) selects
// it again until the index holds it, unless the selection changed meanwhile, for at most 50 tries (selectWhenPickable).
describe('EZD-3053 selectWhenPickable', () => {
  const selectionOver = (ids: string[], holds: () => boolean) => {
    let ui = { ids };
    let calls = 0;
    return {
      getUi: () => ui,
      select: (next: readonly string[]) => {
        calls += 1;
        ui = { ids: next.filter(holds) };
      },
      set: (next: string[]) => {
        ui = { ids: next };
      },
      calls: () => calls,
    };
  };
  // A queue of the scheduled retries, run one at a time.
  const queue = () => {
    const q: (() => void)[] = [];
    return { later: (f: () => void) => void q.push(f), step: () => q.shift()?.(), size: () => q.length };
  };

  it('selects the device once the index holds it, then stops', () => {
    let held = false;
    const s = selectionOver([], () => held);
    const t = queue();
    selectWhenPickable(s, 'D1', t.later);
    t.step();
    expect(s.getUi().ids).toEqual([]);
    held = true;
    t.step();
    expect(s.getUi().ids).toEqual(['D1']);
    expect(t.size()).toBe(0);
  });

  it('leaves a selection made meanwhile, gives up after 50 tries, and does nothing when already selected', () => {
    const s = selectionOver([], () => false);
    const t = queue();
    selectWhenPickable(s, 'D1', t.later);
    s.set(['W1']);
    t.step();
    expect(s.getUi().ids).toEqual(['W1']);
    expect(s.calls()).toBe(0);

    const never = selectionOver([], () => false);
    const n = queue();
    selectWhenPickable(never, 'D1', n.later);
    while (n.size() > 0) n.step();
    expect(never.calls()).toBe(50);

    const already = selectionOver(['d1'], () => true);
    const a = queue();
    selectWhenPickable(already, 'D1', a.later);
    expect(a.size()).toBe(0);
  });
});

// EZD-3056 (AC-EZD-3056-4; ticket record: "Zoom has buttons as on the Plan (app/src/editor/plan/ZoomStack.tsx)";
// "Every action has a keyboard path"): the drawing takes the keyboard's focus, starts fitted, and has the Plan's zoom
// stack, three labelled buttons (the Plan's words, office.plan.zoom_in, zoom_out, fit).
describe('EZD-3056 Elevation zoom buttons and keyboard focus', () => {
  it('AC-EZD-3056-4: the drawing is focusable at zoom 1 with no cursor yet, and the zoom stack has three labelled buttons', () => {
    const { ctx } = ctxOver(kitchenObjects());
    const canvas = renderToStaticMarkup(
      <MessagesProvider language="en" messages={catalogFor('office', 'en')}>
        <ElevationPart part="canvas" ctx={ctx} />
      </MessagesProvider>,
    );
    expect(canvas).toMatch(/<svg[^>]*tabindex="0"[^>]*data-testid="elevation-drawing"/);
    expect(attr(canvas, 'elevation-drawing', 'data-zoom')).toBe('1.00');
    expect(canvas).not.toContain('data-testid="elevation-cursor"');
    expect(canvas).toContain('data-testid="zoom-stack"');
    for (const name of ['Zoom in', 'Zoom out', 'Fit to screen'])
      expect(canvas).toMatch(new RegExp(`<button type="button" aria-label="${name}"`));
  });
});
