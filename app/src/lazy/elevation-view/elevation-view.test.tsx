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
import { ElevationPart, stepIndex } from './ElevationView';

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

function ctxOver(objects: Objects) {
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
    ready: { controllers: { routed: store } } as unknown as FeatureReady,
    chosenView: 'elevation',
    shownView: 'elevation',
  } as unknown as EditorFeatureContext;
  return { ctx, page };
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
