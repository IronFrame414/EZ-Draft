// EZD-3064 AC-EZD-3064-1..4 (2.5D build spec "Input and editing > Inspector fields" Cabinet row; "Geometry and height
// rules > Cabinet heights" rules 1, 2, 3, 5 and 6; "Acceptance tests > Sample model" and behavior tests 1 and 2;
// vault/build/assumptions/EZD-3064.md). The inspector markup through renderToStaticMarkup in the real office catalog,
// English; the edits through the model store and its undo, as the panel makes them (one applyEdit per action).
// Expected values come from the spec and the sample kitchen: base boxes at the wall's 34 1/2", the counter 1 1/2"
// (rule 6), so a 36" base gives a 37 1/2" counter; the island at the project's 34 1/2"; the island is B24, DB24, B24,
// each 24" wide along +x, so turned 90 degrees about its middle the first box's centre lands 24" below the middle box's
// and the last's 24" above, every box at rotation 90.
import {
  CABINET_COUNTERTOP_THICKNESS,
  cabinetGroup,
  parseStoredObject,
  wallCabinetHeights,
  type ModelObject,
} from '@ezdraft/geometry';
import { hostedCabinetHeights } from '@ezdraft/geometry/cabinets';
import { sampleKitchenModel } from '@ezdraft/geometry/fixtures';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { attr, elements, textOf } from '../../../../test-harness/projects-markup';
import { MessagesProvider } from '../../../lib/messages';
import type { ObjectValue } from '../../../lib/outbox/model-api';
import { catalogFor } from '../../../server/messages/catalog';
import { createModelStore, type ModelStore } from '../../model/model-store';
import { InspectorPanel } from '../InspectorPanel';
import { cabinetFieldEdit, cabinetFieldsView, type CabinetFieldEdit } from './cabinet-fields';

type Box = Extract<ModelObject, { type: 'cabinet_box' }>;
type Run = Extract<ModelObject, { type: 'cabinet_run' }>;

const kitchen = (): Map<string, ObjectValue> =>
  new Map(
    sampleKitchenModel().map((o) => [
      o.id,
      { type: o.type, schemaVersion: o.schema_version, data: o.data } as ObjectValue,
    ]),
  );

const parsed = (store: ModelStore): ModelObject[] =>
  [...store.getState().objects].map(([id, v]) => {
    const r = parseStoredObject({
      id,
      type: v.type,
      schema_version: v.schemaVersion,
      data: v.data,
    });
    if (!r.ok) throw new Error(`${id} ${v.type}`);
    return r.object;
  });

const runNamed = (objects: readonly ModelObject[], name: string): Run =>
  objects.find((o): o is Run => o.type === 'cabinet_run' && o.data.attributes.name === name)!;

const box = (objects: readonly ModelObject[], id: string): Box =>
  objects.find((o): o is Box => o.type === 'cabinet_box' && o.id === id)!;

// The north wall's base-row cabinets under the wall's base height (rule 1): base group, or carrying the counter.
const northBase = (objects: readonly ModelObject[]): Box[] =>
  runNamed(objects, 'North wall')
    .data.attributes.base.map((id) => box(objects, id))
    .filter((c) => cabinetGroup(c, 'base') === 'base' || c.data.attributes.counter === true);

const northUpper = (objects: readonly ModelObject[]): Box[] =>
  runNamed(objects, 'North wall').data.attributes.upper.map((id) => box(objects, id));

const islandBoxes = (objects: readonly ModelObject[]): Box[] =>
  runNamed(objects, 'Island').data.attributes.base.map((id) => box(objects, id));

const span = (objects: readonly ModelObject[], c: Box, row: 'base' | 'upper' = 'base') =>
  hostedCabinetHeights(c, row, objects)!;

/** Applies one inspector edit as the panel does: one applyEdit, so one undo step. */
function edit(store: ModelStore, id: string, e: CabinetFieldEdit) {
  const r = cabinetFieldEdit(store.getState().objects, id, e);
  if (r.ok && r.changes.length > 0) store.applyEdit(r.changes);
  return r;
}

function render(store: ModelStore, id: string, canEdit = true): string {
  const ui = { ids: [id], selectMore: false };
  const selection = { getUi: () => ui, subscribe: () => () => {}, onDoubleClick: () => () => {} };
  return renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      <InspectorPanel store={store} selection={selection} canEdit={canEdit} drawing={null} />
    </MessagesProvider>,
  ).replace(/&#x27;/g, "'");
}

const one = (html: string, testId: string) => {
  const found = elements(html, testId);
  expect(found, testId).toHaveLength(1);
  return found[0]!;
};

const q = (s: string) => s.replace(/"/g, '&quot;');

describe('EZD-3064 cabinet inspector: height label, custom height, position, rotate', () => {
  it('AC-EZD-3064-1: changing one north-wall base cabinet to 36" with Custom height unticked moves every north-wall base cabinet and the counter; the island stays; the label names the wall', () => {
    const store = createModelStore({ objects: kitchen() });
    const before = parsed(store);
    const first = northBase(before)[0]!;
    // The north wall's base height is the sample's 34 1/2" before the edit.
    for (const c of northBase(before)) expect(span(before, c).top).toBe(34.5);

    const html = render(store, first.id);
    one(html, 'cabinet-fields');
    expect(textOf(one(html, 'cabinet-height-label').inner)).toBe("Height (wall's)");
    expect(attr(one(html, 'cabinet-height').attrs, 'value')).toBe(q('34 1/2"'));
    expect(html).toContain('Custom height');
    expect(attr(one(html, 'cabinet-custom-height').attrs, 'checked')).toBeNull();

    const r = edit(store, first.id, { field: 'height', text: '36' });
    expect(r.ok).toBe(true);
    const after = parsed(store);
    for (const c of northBase(after)) {
      expect(c.data.attributes.heightOverride ?? null).toBeNull();
      expect(span(after, c).top).toBe(36);
      expect(span(after, c).top + CABINET_COUNTERTOP_THICKNESS).toBe(37.5);
    }
    for (const c of islandBoxes(after)) expect(span(after, c).top).toBe(34.5);
    const north = runNamed(after, 'North wall').data.geometry.hostWallId!;
    const wall = after.find((o) => o.id === north)!;
    expect(wall.type === 'wall' && wallCabinetHeights(wall).base).toBe(36);
    expect(textOf(one(render(store, first.id), 'cabinet-height-label').inner)).toBe(
      "Height (wall's)",
    );
    // One undo step puts the wall back.
    store.undo();
    for (const c of northBase(parsed(store))) expect(span(parsed(store), c).top).toBe(34.5);
  });

  it('AC-EZD-3064-2: ticking Custom height and typing 30 changes only that cabinet; the wall stays 36"; the label names this cabinet; unticking returns it to 36"', () => {
    const store = createModelStore({ objects: kitchen() });
    const first = northBase(parsed(store))[0]!;
    // Behavior test 2 starts from behavior test 1's 36" wall.
    expect(edit(store, first.id, { field: 'height', text: '36' }).ok).toBe(true);
    const second = northBase(parsed(store))[1]!;

    expect(edit(store, second.id, { field: 'customHeight', value: true }).ok).toBe(true);
    expect(edit(store, second.id, { field: 'height', text: '30' }).ok).toBe(true);
    const after = parsed(store);
    expect(span(after, box(after, second.id)).top).toBe(30);
    for (const c of northBase(after).filter((c) => c.id !== second.id))
      expect(span(after, c).top).toBe(36);
    const wall = after.find(
      (o) => o.id === runNamed(after, 'North wall').data.geometry.hostWallId,
    )!;
    expect(wall.type === 'wall' && wallCabinetHeights(wall).base).toBe(36);

    const html = render(store, second.id);
    expect(textOf(one(html, 'cabinet-height-label').inner)).toBe("Height (this cabinet's)");
    expect(attr(one(html, 'cabinet-height').attrs, 'value')).toBe(q('30"'));
    expect(attr(one(html, 'cabinet-custom-height').attrs, 'checked')).not.toBeNull();

    expect(edit(store, second.id, { field: 'customHeight', value: false }).ok).toBe(true);
    const back = parsed(store);
    expect(span(back, box(back, second.id)).top).toBe(36);
    expect(textOf(one(render(store, second.id), 'cabinet-height-label').inner)).toBe(
      "Height (wall's)",
    );
  });

  it("AC-EZD-3064-3: a wall cabinet's field edits the wall's wall-cabinet top unticked, and only this cabinet's top ticked", () => {
    const store = createModelStore({ objects: kitchen() });
    const uppers = northUpper(parsed(store));
    const w = uppers[0]!;
    expect(textOf(one(render(store, w.id), 'cabinet-height-label').inner)).toBe("Top (wall's)");

    // Unticked: the wall's top, so every north wall cabinet's top is 90" (behavior test 3).
    expect(edit(store, w.id, { field: 'height', text: '90' }).ok).toBe(true);
    let now = parsed(store);
    const wallId = runNamed(now, 'North wall').data.geometry.hostWallId!;
    const wallOf = (objects: readonly ModelObject[]) => objects.find((o) => o.id === wallId)!;
    let wall = wallOf(now);
    expect(wall.type === 'wall' && wallCabinetHeights(wall).wallTop).toBe(90);
    for (const c of northUpper(now)) {
      expect(span(now, c, 'upper').top).toBe(90);
      // Rule 3: bottom = top minus box height.
      expect(span(now, c, 'upper').bottom).toBe(90 - c.data.attributes.height);
    }

    // Ticked: only this cabinet's top.
    expect(edit(store, w.id, { field: 'customHeight', value: true }).ok).toBe(true);
    expect(edit(store, w.id, { field: 'height', text: '84' }).ok).toBe(true);
    now = parsed(store);
    wall = wallOf(now);
    expect(wall.type === 'wall' && wallCabinetHeights(wall).wallTop).toBe(90);
    expect(span(now, box(now, w.id), 'upper').top).toBe(84);
    for (const c of northUpper(now).filter((c) => c.id !== w.id))
      expect(span(now, c, 'upper').top).toBe(90);
    expect(textOf(one(render(store, w.id), 'cabinet-height-label').inner)).toBe(
      "Top (this cabinet's)",
    );
  });

  it('AC-EZD-3064-4: Rotate shows for an island cabinet and not for a wall-hosted one; pressing it turns the run 90 degrees as one undo step', () => {
    const store = createModelStore({ objects: kitchen() });
    const start = parsed(store);
    const island = islandBoxes(start);
    const wallHosted = northBase(start)[0]!;
    expect(elements(render(store, wallHosted.id), 'cabinet-rotate')).toHaveLength(0);
    const html = render(store, island[0]!.id);
    expect(textOf(one(html, 'cabinet-rotate').inner)).toBe('Rotate');
    // An island cabinet's position is its plan point; a hosted one's is from wall start.
    expect(elements(html, 'cabinet-x')).toHaveLength(1);
    expect(elements(html, 'cabinet-fromWallStart')).toHaveLength(0);
    expect(elements(render(store, wallHosted.id), 'cabinet-fromWallStart')).toHaveLength(1);

    const mid = island[1]!.data.geometry!.position!;
    const pastBefore = store.getState().past.length;
    const r = edit(store, island[0]!.id, { field: 'rotate' });
    expect(r.ok).toBe(true);
    expect(store.getState().past.length).toBe(pastBefore + 1);
    const after = parsed(store);
    expect(runNamed(after, 'Island').data.geometry.axis).toEqual({ x: 0, y: 1 });
    const turned = islandBoxes(after);
    for (const c of turned) expect(c.data.geometry!.rotation).toBe(90);
    expect(turned[1]!.data.geometry!.position).toEqual(mid);
    expect(turned[0]!.data.geometry!.position).toEqual({ x: mid.x, y: mid.y - 24 });
    expect(turned[2]!.data.geometry!.position).toEqual({ x: mid.x, y: mid.y + 24 });

    store.undo();
    const back = parsed(store);
    expect(runNamed(back, 'Island')).toEqual(runNamed(start, 'Island'));
    for (const c of islandBoxes(start)) expect(box(back, c.id)).toEqual(c);
  });

  it("AC-EZD-3064-4: Rotate turns every member of the run, an end panel too, about the footprints' centre", () => {
    // A 3/4" end panel, 24" deep, past the island's east end: the footprints run 72 3/4", so their centre is 3/8" east
    // of the middle box's centre. Turned 90 degrees counter-clockwise about it, the middle box's centre moves to
    // (mid.x + 3/8, mid.y - 3/8) and the panel's, 36 3/8" east of the middle, to (mid.x + 3/8, mid.y + 36).
    const objects = kitchen();
    const all = [...objects].map(([id, v]) => ({ id, ...v }));
    const islandRun = all.find(
      (o) => o.type === 'cabinet_run' && (o.data.attributes as { name: string }).name === 'Island',
    )!;
    const attrs = islandRun.data.attributes as { base: string[] };
    const mid = (
      objects.get(attrs.base[1]!)!.data.geometry as { position: { x: number; y: number } }
    ).position;
    const level = islandRun.data.level;
    const PANEL = '5a3d0000-0000-4000-8000-000000000fff';
    objects.set(PANEL, {
      type: 'cabinet_panel',
      schemaVersion: islandRun.schemaVersion,
      data: {
        geometry: {
          host: { kind: 'run', runId: islandRun.id },
          offset: 72,
          position: { x: mid.x + 36.375, y: mid.y },
          rotation: 0,
        },
        status: 'new',
        level,
        attributes: {
          kind: 'end',
          code: 'EP24',
          width: 0.75,
          depth: 24,
          height: 34.5,
          catalogItemId: null,
          finish: null,
        },
      },
    } as ObjectValue);
    objects.set(islandRun.id, {
      type: islandRun.type,
      schemaVersion: islandRun.schemaVersion,
      data: {
        ...islandRun.data,
        attributes: { ...(islandRun.data.attributes as object), base: [...attrs.base, PANEL] },
      },
    } as ObjectValue);
    const store = createModelStore({ objects });
    expect(parsed(store).some((o) => o.id === PANEL)).toBe(true);

    expect(edit(store, attrs.base[0]!, { field: 'rotate' }).ok).toBe(true);
    const after = parsed(store);
    const geometryOf = (id: string) =>
      (
        after.find((o) => o.id === id)!.data as {
          geometry: { position: unknown; rotation: number };
        }
      ).geometry;
    expect(geometryOf(attrs.base[1]!).position).toEqual({ x: mid.x + 0.375, y: mid.y - 0.375 });
    expect(geometryOf(PANEL).position).toEqual({ x: mid.x + 0.375, y: mid.y + 36 });
    expect(geometryOf(PANEL).rotation).toBe(90);
  });

  it('AC-EZD-3064-4: width and depth accept feet and inches and refuse other text with a message', () => {
    const store = createModelStore({ objects: kitchen() });
    const c = northBase(parsed(store))[0]!;
    expect(edit(store, c.id, { field: 'width', text: "2'" }).ok).toBe(true);
    expect(box(parsed(store), c.id).data.attributes.width).toBe(24);
    expect(edit(store, c.id, { field: 'depth', text: `1' 11"` }).ok).toBe(true);
    expect(box(parsed(store), c.id).data.attributes.depth).toBe(23);
    const v = cabinetFieldsView(store.getState().objects, c.id)!;
    expect(v.width).toBe('24"');
    expect(v.depth).toBe('23"');

    const before = store.getState().objects;
    for (const field of ['width', 'depth'] as const) {
      const r = edit(store, c.id, { field, text: 'wide' });
      expect(r).toEqual({ ok: false, messageKey: 'office.length.refused' });
    }
    expect(store.getState().objects).toBe(before);
    expect(catalogFor('office', 'en')['office.length.refused']).toBeTruthy();
  });
});
