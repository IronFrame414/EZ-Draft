// EZD-3063 (AC-EZD-3063-1 to -4; 2.5D build spec "Input and editing > Inspector fields", Wall: "base cabinet height,
// wall cabinet top, open elevation"; "Geometry and height rules > Cabinet heights" rules 1, 2, 3 and 6; "Acceptance
// tests > Behavior tests" 3): the wall inspector's two cabinet height fields and the Open elevation button under it.
// Model: the sample kitchen (packages/geometry/src/fixtures/sample-kitchen.ts): the north wall run's base row B18, RNG30,
// B18, DW24, SB36, B18 and upper row W1830, W1830, W2430, W1830 (30" boxes), the east wall's Refrigerator run with a
// W3615 over it, the island's B24, DB24, B24; walls with no cabinetHeights (the defaults 34 1/2" and 84", EZD-3004).
// Expected numbers: the AC rows and the spec's rules (a W1830's bottom is its top minus 30"; the counter is 1 1/2"
// over the box), never the code. The click on Open elevation in the browser is in e2e/wall-cabinet-heights.spec.ts.
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { parseStoredObject, type ModelObject, type StoredObject } from '@ezdraft/geometry';
import { cabinetHasCounter, hostedCabinetHeights } from '@ezdraft/geometry/cabinets';
import { sampleKitchenModel } from '@ezdraft/geometry/fixtures';
import { MessagesProvider } from '../../../lib/messages';
import { catalogFor } from '../../../server/messages/catalog';
import { attr, elements, textOf } from '../../../../test-harness/projects-markup';
import { createModelStore } from '../../model/model-store';
import type { Objects } from '../../model/patches';
import { createFeaturePage } from '../../shared/feature-page';
import { commitInspectorEdits, lengthEdit, type TextField } from '../inspector-input';
import { InspectorPanel } from '../InspectorPanel';
import { loadFaceLists } from '../OpenElevation';

const W = 145.5;
const D = 169.5;

type Data = Record<string, unknown>;
type Line = { start: { x: number; y: number }; end: { x: number; y: number } };
type Run = Extract<ModelObject, { type: 'cabinet_run' }>;
type Box = Extract<ModelObject, { type: 'cabinet_box' }>;

const stored = sampleKitchenModel();
const objectsOf = (list: readonly StoredObject[]): Objects =>
  new Map(list.map((o) => [o.id, { type: o.type, schemaVersion: o.schema_version, data: o.data as Data }]));

const wallAt = (sx: number, sy: number, ex: number, ey: number) =>
  stored.find((o) => {
    if (o.type !== 'wall') return false;
    const g = (o.data as Data).geometry as Line;
    return g.start.x === sx && g.start.y === sy && g.end.x === ex && g.end.y === ey;
  })!.id;
const NORTH = wallAt(0, D, W, D);
const EAST = wallAt(W, 0, W, D);

function parsed(objects: Objects): ModelObject[] {
  const out: ModelObject[] = [];
  for (const [id, v] of objects) {
    const r = parseStoredObject({ id, type: v.type, schema_version: v.schemaVersion, data: v.data });
    if (r.ok) out.push(r.object);
  }
  return out;
}

const runsOn = (model: readonly ModelObject[], wallId: string): Run[] =>
  model.filter((o): o is Run => o.type === 'cabinet_run' && o.data.geometry.hostWallId === wallId);
const islandRun = (model: readonly ModelObject[]): Run =>
  model.find((o): o is Run => o.type === 'cabinet_run' && o.data.attributes.kind === 'island')!;
const box = (model: readonly ModelObject[], id: string): Box =>
  model.find((o): o is Box => o.type === 'cabinet_box' && o.id === id)!;

// Each upper-row box on `wallId`'s runs: its code and its span up the wall.
function uppers(model: readonly ModelObject[], wallId: string) {
  return runsOn(model, wallId).flatMap((r) =>
    r.data.attributes.upper.map((id) => {
      const b = box(model, id);
      return { code: b.data.attributes.code, span: hostedCabinetHeights(b, 'upper', model) };
    }),
  );
}

// Each base-row box on the north wall's runs whose height the wall sets (rule 1: a base box, or an appliance under the
// counter; not a tall box or an appliance without the counter, rule 4), with its counter top when it has one.
function northBases(model: readonly ModelObject[]) {
  return runsOn(model, NORTH).flatMap((r) =>
    r.data.attributes.base.flatMap((id) => {
      const b = box(model, id);
      const a = b.data.attributes;
      if (a.group === 'tall' || (a.group === 'appliance' && a.counter !== true)) return [];
      const span = hostedCabinetHeights(b, 'base', model)!;
      return [{ code: a.code, top: span.top, counter: cabinetHasCounter(b, 'base') ? span.top + 1.5 : null }];
    }),
  );
}

function islandTops(model: readonly ModelObject[]) {
  return islandRun(model).data.attributes.base.map((id) => hostedCabinetHeights(box(model, id), 'base', model)!.top);
}

const wallHeights = (objects: Objects, id: string) =>
  ((objects.get(id)!.data as { attributes: { cabinetHeights?: unknown } }).attributes.cabinetHeights);

function type(store: ReturnType<typeof createModelStore>, ids: string[], field: TextField, text: string) {
  const p = lengthEdit(field, text);
  if (!p.ok) return p;
  return commitInspectorEdits({ store, ids, newId: () => crypto.randomUUID() }, [p.edit]);
}

describe('EZD-3063 wall cabinet top', () => {
  it('AC-EZD-3063-1: 90 on the north wall puts every north wall cabinet top at 90 (a W1830 from 60), as one undo step; the east wall stays at 84', () => {
    const store = createModelStore({ objects: objectsOf(stored) });
    const before = parsed(store.getState().objects);
    // The sample kitchen's north uppers hang from 84" first (a W1830 from 54").
    for (const u of uppers(before, NORTH)) expect(u.span?.top, u.code).toBe(84);
    expect(type(store, [NORTH], 'wallCabinetTop', '90')).toEqual({ ok: true, changed: 1 });
    expect(store.getState().past).toHaveLength(1);
    const after = parsed(store.getState().objects);
    const north = uppers(after, NORTH);
    expect(north.map((u) => u.code)).toEqual(['W1830', 'W1830', 'W2430', 'W1830']);
    for (const u of north) expect(u.span?.top, u.code).toBe(90);
    for (const u of north.filter((x) => x.code === 'W1830')) expect(u.span?.bottom).toBe(60);
    const east = uppers(after, EAST);
    expect(east.map((u) => u.code)).toEqual(['W3615']);
    expect(east[0]!.span?.top).toBe(84);
    // The base height on the north wall is kept.
    expect(wallHeights(store.getState().objects, NORTH)).toEqual({ base: 34.5, wallTop: 90 });
    // One Undo puts every north upper back at 84".
    store.undo();
    for (const u of uppers(parsed(store.getState().objects), NORTH)) expect(u.span?.top, u.code).toBe(84);
  });
});

describe('EZD-3063 base cabinet height', () => {
  it('AC-EZD-3063-2: 36 on the north wall makes every north base cabinet without an override 36 with the counter at 37 1/2; the island stays 34 1/2', () => {
    const store = createModelStore({ objects: objectsOf(stored) });
    expect(type(store, [NORTH], 'wallBaseCabinetHeight', '36')).toEqual({ ok: true, changed: 1 });
    expect(store.getState().past).toHaveLength(1);
    const model = parsed(store.getState().objects);
    const bases = northBases(model);
    expect(bases.map((b) => b.code)).toEqual(['B18', 'B18', 'DW24', 'SB36', 'B18']);
    for (const b of bases) {
      expect(b.top, b.code).toBe(36);
      expect(b.counter, b.code).toBe(37.5);
    }
    expect(islandTops(model)).toEqual([34.5, 34.5, 34.5]);
    expect(wallHeights(store.getState().objects, NORTH)).toEqual({ base: 36, wallTop: 84 });
  });

  it('AC-EZD-3063-2: a north base cabinet with its own height keeps it', () => {
    const list = structuredClone(stored);
    const model0 = parsed(objectsOf(list));
    const firstId = runsOn(model0, NORTH)[0]!.data.attributes.base[0]!;
    const first = list.find((o) => o.id === firstId)!;
    (first.data as { attributes: Data }).attributes.heightOverride = 30;
    const store = createModelStore({ objects: objectsOf(list) });
    type(store, [NORTH], 'wallBaseCabinetHeight', '36');
    const model = parsed(store.getState().objects);
    expect(hostedCabinetHeights(box(model, firstId), 'base', model)!.top).toBe(30);
  });
});

describe('EZD-3063 the fields take feet and inches', () => {
  const fields: TextField[] = ['wallBaseCabinetHeight', 'wallCabinetTop'];
  it('AC-EZD-3063-3: 34 1/2, 2\'10 1/2 and 34.5 are the same value in each field', () => {
    for (const field of fields) {
      for (const text of ['34 1/2', "2'10 1/2", '34.5']) {
        const p = lengthEdit(field, text);
        expect(p, `${field} ${text}`).toEqual({ ok: true, edit: { field, inches: 34.5 } });
      }
    }
    // Committed, each makes the same wall value.
    for (const text of ['34 1/2', "2'10 1/2", '34.5']) {
      const store = createModelStore({ objects: objectsOf(stored) });
      type(store, [NORTH], 'wallCabinetTop', text);
      expect(wallHeights(store.getState().objects, NORTH), text).toEqual({ base: 34.5, wallTop: 34.5 });
    }
  });

  it('AC-EZD-3063-3: "abc" is refused with the inspector\'s length message and the wall is unchanged', () => {
    for (const field of fields) {
      const store = createModelStore({ objects: objectsOf(stored) });
      expect(type(store, [NORTH], field, 'abc')).toEqual({ ok: false, messageKey: 'office.length.refused' });
      expect(wallHeights(store.getState().objects, NORTH)).toBeUndefined();
      expect(store.getState().past).toHaveLength(0);
    }
  });

  it('0 is refused with the inspector\'s zero message and the wall is unchanged', () => {
    const store = createModelStore({ objects: objectsOf(stored) });
    expect(type(store, [NORTH], 'wallCabinetTop', '0')).toEqual({
      ok: false,
      messageKey: 'office.inspector.error.zero',
    });
    expect(wallHeights(store.getState().objects, NORTH)).toBeUndefined();
  });
});

function render(objects: Objects, ids: string[], canEdit = true) {
  const store = createModelStore({ objects });
  const ui = { ids, selectMore: false };
  const selection = { getUi: () => ui, subscribe: () => () => {}, onDoubleClick: () => () => {} };
  return renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      <InspectorPanel
        store={store}
        selection={selection}
        canEdit={canEdit}
        drawing={null}
        elevationPage={createFeaturePage()}
      />
    </MessagesProvider>,
  );
}

// Markup escapes the inch mark.
const unq = (s: string | null) => s?.replaceAll('&quot;', '"') ?? null;

const labelOf = (html: string, testId: string) => {
  const input = elements(html, testId)[0]!;
  return attr(input.attrs, 'aria-label');
};

describe('EZD-3063 the wall inspector', () => {
  beforeAll(async () => {
    await loadFaceLists();
  });

  it('shows Base cabinet height 34 1/2" and Wall cabinet top 84" (the defaults), then Open elevation', () => {
    const html = render(objectsOf(stored), [NORTH]);
    const base = elements(html, 'inspector-base-cabinet-height');
    const top = elements(html, 'inspector-wall-cabinet-top');
    expect(base).toHaveLength(1);
    expect(top).toHaveLength(1);
    expect(base[0]!.tag).toBe('input');
    expect(unq(attr(base[0]!.attrs, 'value'))).toBe('34 1/2"');
    expect(unq(attr(top[0]!.attrs, 'value'))).toBe('84"');
    expect(labelOf(html, 'inspector-base-cabinet-height')).toBe('Base cabinet height');
    expect(labelOf(html, 'inspector-wall-cabinet-top')).toBe('Wall cabinet top');
    const button = elements(html, 'inspector-open-elevation');
    expect(button).toHaveLength(1);
    expect(textOf(button[0]!.inner)).toBe('Open elevation');
    // The fields come before the button.
    expect(html.indexOf('inspector-wall-cabinet-top')).toBeLessThan(html.indexOf('inspector-open-elevation'));
  });

  it('shows a wall\'s own values, and plain text when the user cannot edit', () => {
    const store = createModelStore({ objects: objectsOf(stored) });
    type(store, [NORTH], 'wallBaseCabinetHeight', '36');
    type(store, [NORTH], 'wallCabinetTop', '90');
    const html = render(store.getState().objects, [NORTH], false);
    const base = elements(html, 'inspector-base-cabinet-height');
    expect(base[0]!.tag).toBe('span');
    expect(unq(textOf(base[0]!.inner))).toBe('36"');
    expect(unq(textOf(elements(html, 'inspector-wall-cabinet-top')[0]!.inner))).toBe('90"');
  });
});
