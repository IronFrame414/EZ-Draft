// EZD-3047 · AC-EZD-3047-1, -4: the Elevation screen draws the face's dimensions under the Dimensions layer, and
// turning that layer off removes every dimension and leaves the rest. Expected values come from the acceptance
// criteria and the sample kitchen (fixtures/sample-kitchen.ts): wall 1, the north wall, is 96" high and 145 1/2"
// inside, its base boxes 34 1/2" under a counter to 36", its uppers 30" high under the 84" top; wall 5, the west wall,
// has a switch at 48" and two receptacles at 16".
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
// The rows of `testId` (their object ids).
const rows = (html: string, testId: string) =>
  [...html.matchAll(new RegExp(`<g data-testid="${testId}"([^>]*)>`, 'g'))].map(
    (m) => /data-object-id="([^"]*)"/.exec(m[1]!)?.[1],
  );
const dims = (html: string) =>
  [...html.matchAll(/<g data-testid="elevation-dimension"([^>]*)>/g)].map((m) => {
    const a = (n: string) => new RegExp(`${n}="([^"]*)"`).exec(m[1]!)?.[1];
    return { kind: a('data-kind'), length: a('data-length'), text: a('data-text') };
  });
const unescape = (s: string | undefined) => s?.replace(/&quot;/g, '"').replace(/&#x27;/g, "'");

describe('EZD-3047 dimensions in the Elevation drawing', () => {
  it('AC-EZD-3047-1: the north wall draws its six dimensions under the Dimensions layer', () => {
    const { ctx } = ctxOver(kitchenObjects());
    const canvas = draw(ctx);
    expect(canvas).toContain('data-testid="elevation-dimensions" data-layer="dimensions"');
    expect(
      dims(canvas)
        .filter((d) => d.kind !== 'device_height')
        .map((d) => [d.kind, d.length, unescape(d.text)]),
    ).toEqual([
      ['wall_height', '96', `8' 0"`],
      ['inside_length', '145.5', `12' 1 1/2"`],
      ['base_cabinet_height', '34.5', `2' 10 1/2"`],
      ['counter_height', '36', `3' 0"`],
      ['wall_cabinet_height', '30', `2' 6"`],
      ['wall_cabinet_top', '84', `7' 0"`],
    ]);
    // The wall height's text turns with its upright line.
    expect(canvas).toMatch(/rotate\(-90 [^)]*\)"[^>]*>8&#x27; 0&quot;<\/text>/);
  });

  it('the west wall gives each of its three devices a height to centre', () => {
    const objects = kitchenObjects();
    const { ctx, page } = ctxOver(objects);
    const west = wallWhere(objects, (g) => g.start.x === g.end.x && g.start.x < 1);
    page.elevationFace.set({ wallId: west, side: 'right' });
    const canvas = draw(ctx);
    expect(
      dims(canvas)
        .filter((d) => d.kind === 'device_height')
        .map((d) => d.length),
    ).toEqual(['48', '16', '16']);
  });

  it('AC-EZD-3047-4: Dimensions off removes every dimension and leaves the wall, cabinets and devices', () => {
    const objects = kitchenObjects();
    const { ctx, layers } = ctxOver(objects);
    const before = draw(ctx);
    expect(dims(before).length).toBeGreaterThan(0);
    toggleElevationLayer(layers.modelLayers(), 'dimensions');
    const after = draw(ctx);
    expect(dims(after)).toEqual([]);
    expect(after).not.toContain('data-layer="dimensions"');
    expect(after).not.toContain('elevation-dimension');
    // The rest is unchanged: the drawing without the dimensions group is the drawing before.
    const strip = (html: string) =>
      html.replace(/<g data-testid="elevation-dimensions".*?<\/g><\/g>(?=<\/g><\/svg>)/, '');
    expect(after).toBe(strip(before));
    expect(after).toContain('data-testid="elevation-outline"');
    expect(rows(after, 'elevation-cabinet').length).toBeGreaterThan(0);
    expect(groups(after)).toContain('base_cabinets');
    // Turning it back on brings them back.
    toggleElevationLayer(layers.modelLayers(), 'dimensions');
    expect(dims(draw(ctx))).toEqual(dims(before));
  });
});
