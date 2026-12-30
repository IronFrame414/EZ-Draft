// EZD-3045 · AC-EZD-3045-1, -2: the Elevation screen draws the face's cabinets and counters under the three cabinet
// layers (and Demo for a demo cabinet, dashed). Expected values come from the acceptance criteria and the sample
// kitchen (fixtures/sample-kitchen.ts): wall 1, the north wall, is the first face; its first B18 stands from x 0 to 18
// and y 0 to 34 1/2" on a 4" toe kick, its counters run from 34 1/2" to 36" over x 0 to 18 and 48 to 144, and RNG30
// (an appliance space, Tall cabinets layer) is outlined with its code.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { sampleKitchenModel } from '@ezdraft/geometry/fixtures';
import type { EditorFeatureContext, FeatureReady } from '../../editor/features/types';
import { createFloorView } from '../../editor/floors/floors';
import { createLayerSetting } from '../../editor/layers/layer-setting';
import { createModelLayerState } from '../../editor/layers/model-layer-state';
import type { Objects } from '../../editor/model/patches';
import { createFeaturePage } from '../../editor/shared/feature-page';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { SCREEN_MESSAGES } from '../../server/messages/screen-prefixes';
import { ElevationPart, toggleElevationLayer } from './ElevationView';

type ObjectValue = Objects extends ReadonlyMap<string, infer V> ? V : never;

const PREFIXES: readonly string[] = SCREEN_MESSAGES['elevation-view'];
const messages = Object.fromEntries(
  Object.entries(catalogFor('office', 'en')).filter(([k]) => PREFIXES.some((p) => k.startsWith(p))),
);

// The sample kitchen; `demoAt` makes the north wall's base box at that offset demo.
function kitchenObjects(demoAt?: number): Objects {
  const out = new Map<string, ObjectValue>();
  for (const o of sampleKitchenModel()) {
    let data = o.data as Record<string, unknown>;
    const g = data.geometry as { offset?: number; host?: { kind: string } } | undefined;
    const attrs = data.attributes as { code?: string } | undefined;
    if (
      demoAt !== undefined &&
      o.type === 'cabinet_box' &&
      attrs?.code === 'B18' &&
      g?.host?.kind === 'wall' &&
      g.offset === demoAt
    )
      data = { ...data, status: 'demo' };
    out.set(o.id, { type: o.type, schemaVersion: o.schema_version, data } as ObjectValue);
  }
  return out;
}

type Geometry = { start: { x: number; y: number }; end: { x: number; y: number } };
// The id of the wall whose stored line matches `pick`.
const wallWhere = (objects: Objects, pick: (g: Geometry) => boolean) =>
  [...objects].find(
    ([, v]) => v.type === 'wall' && pick((v.data as { geometry: Geometry }).geometry),
  )![0];
const northWall = (objects: Objects) =>
  wallWhere(objects, (g) => g.start.y === g.end.y && g.start.y > 0);

// The canvas over `objects`, showing the north wall's room face (its right side) unless told otherwise.
function ctxOver(objects: Objects) {
  const layers = createLayerSetting({ version: () => 0, subscribe: () => () => {} });
  layers.attachModelLayers(createModelLayerState(), () => objects);
  const store = { getState: () => ({ objects }), subscribe: () => () => {} };
  const page = createFeaturePage('elevation');
  page.elevationFace.set({ wallId: northWall(objects), side: 'right' });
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
  return { ctx, layers, page };
}

const draw = (ctx: EditorFeatureContext) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={messages}>
      <ElevationPart part="canvas" ctx={ctx} />
    </MessagesProvider>,
  );

const groups = (html: string) =>
  [...html.matchAll(/data-testid="elevation-layer" data-layer="([^"]*)"/g)].map((m) => m[1]);
const rows = (html: string, testId: string) =>
  [...html.matchAll(new RegExp(`<g data-testid="${testId}"([^>]*)>`, 'g'))].map((m) => {
    const a = (n: string) => new RegExp(`${n}="([^"]*)"`).exec(m[1]!)?.[1];
    return {
      code: a('data-code'),
      status: a('data-status'),
      x0: a('data-x0'),
      x1: a('data-x1'),
      y0: a('data-y0'),
      y1: a('data-y1'),
      kick: a('data-toe-kick'),
      faces: a('data-faces'),
    };
  });

describe('EZD-3045 cabinets in the Elevation drawing', () => {
  it('AC-EZD-3045-1: the north wall draws its cabinets under Base, Wall and Tall cabinets, with the counter slabs', () => {
    const { ctx } = ctxOver(kitchenObjects());
    const canvas = draw(ctx);
    expect(canvas).toContain(`data-wall-id="${northWall(kitchenObjects())}"`);
    expect(groups(canvas).filter((g) => g!.endsWith('_cabinets'))).toEqual([
      'base_cabinets',
      'wall_cabinets',
      'tall_cabinets',
    ]);
    const cabinets = rows(canvas, 'elevation-cabinet');
    expect(cabinets.find((c) => c.code === 'B18' && c.x0 === '0')).toMatchObject({
      x1: '18',
      y0: '0',
      y1: '34.5',
      kick: '4',
      faces: 'drawer door',
    });
    expect(cabinets.filter((c) => c.code === 'W1830').map((c) => [c.x0, c.y0, c.y1])).toEqual([
      ['0', '54', '84'],
      ['48', '54', '84'],
      ['126', '54', '84'],
    ]);
    expect(rows(canvas, 'elevation-counter').map((c) => [c.x0, c.x1, c.y0, c.y1])).toEqual([
      ['0', '18', '34.5', '36'],
      ['48', '144', '34.5', '36'],
    ]);
    // RNG30 is an appliance space: outlined, its code written in it.
    expect(cabinets.find((c) => c.code === 'RNG30')).toMatchObject({ kick: '0', faces: '' });
    expect(canvas).toMatch(
      /data-code="RNG30"[^>]*>(?:<line[^>]*>(?:<\/line>)?)+<text[^>]*>RNG30<\/text>/,
    );
  });

  it('AC-EZD-3045-2: the east wall draws REF36 with W3615 over it from 69" to 84", and T2484 from 0 to 84"', () => {
    const objects = kitchenObjects();
    const { ctx, page } = ctxOver(objects);
    const east = wallWhere(objects, (g) => g.start.x === g.end.x && g.start.x > 0);
    page.elevationFace.set({ wallId: east, side: 'left' });
    const cabinets = rows(draw(ctx), 'elevation-cabinet');
    expect(cabinets.find((c) => c.code === 'W3615')).toMatchObject({
      x0: '24.75',
      x1: '60.75',
      y0: '69',
      y1: '84',
    });
    expect(cabinets.find((c) => c.code === 'REF36')).toMatchObject({ x0: '24.75', x1: '60.75' });
    expect(cabinets.find((c) => c.code === 'T2484')).toMatchObject({ y0: '0', y1: '84' });
  });

  it('Base cabinets off hides the base boxes and the counters; the other cabinet layers stay', () => {
    const { ctx, layers } = ctxOver(kitchenObjects());
    toggleElevationLayer(layers.modelLayers(), 'base_cabinets');
    const canvas = draw(ctx);
    expect(groups(canvas)).not.toContain('base_cabinets');
    expect(rows(canvas, 'elevation-counter')).toEqual([]);
    const codes = rows(canvas, 'elevation-cabinet').map((c) => c.code);
    expect(codes).not.toContain('B18');
    expect(codes).toContain('W1830');
    expect(codes).toContain('RNG30');
  });

  it('a demo cabinet draws under Demo with dashed lines', () => {
    const { ctx } = ctxOver(kitchenObjects(126));
    const canvas = draw(ctx);
    expect(groups(canvas)[0]).toBe('demo');
    const demo = new RegExp('data-layer="demo">(.*?)</g></g>').exec(canvas)![1]!;
    expect(demo).toContain('data-code="B18"');
    expect(demo).toContain('data-x0="126"');
    const lines = [...demo.matchAll(/<line class="([^"]*)"/g)].map((m) => m[1]!);
    expect(lines.length).toBeGreaterThan(0);
    for (const cls of lines) expect(cls.split(' ').length).toBe(2);
  });
});
