// EZD-3018 (2.5D build spec "Geometry and height rules > Cabinet heights" rule 5; "Acceptance tests > Behavior tests"
// 1 to 3; AC-EZD-3018-1 to -4). Expected values come from the spec and the sample kitchen: base boxes 34 1/2" (the
// wall default), a 1 1/2" counter (rule 6), so a 36" base gives a 37 1/2" counter; the island at 34 1/2"; a W1830 is
// 30" tall, so with its top at 90" its bottom is at 60" (rule 3).
import { describe, expect, it } from 'vitest';
import { sampleKitchenModel } from '../fixtures/sample-kitchen';
import { CURRENT_SCHEMA_VERSION, parseStoredObject, type ModelObject } from '../schema';
import { wallCabinetHeights } from '../walls/wall';
import { setCabinetCustomHeight, setCabinetHeight, type CabinetHeightChange } from './edit';
import { cabinetRunLayout } from './elevation';
import { hostedCabinetHeights } from './heights';
import { cabinetGroup } from './hosting';
import type { CabinetRun } from './run';

type Box = Extract<ModelObject, { type: 'cabinet_box' }>;

const kitchen = (): ModelObject[] =>
  sampleKitchenModel().map((o) => {
    const r = parseStoredObject(o);
    if (!r.ok) throw new Error(`${o.id} ${o.type}`);
    return r.object;
  });

const runNamed = (objects: readonly ModelObject[], name: string): CabinetRun =>
  objects.find(
    (o): o is CabinetRun => o.type === 'cabinet_run' && o.data.attributes.name === name,
  )!;

const boxesOf = (objects: readonly ModelObject[], run: CabinetRun, row: 'base' | 'upper'): Box[] =>
  run.data.attributes[row].map((id) => objects.find((o) => o.id === id) as Box);

const northWallId = (objects: readonly ModelObject[]) =>
  runNamed(objects, 'North wall').data.geometry.hostWallId!;

const apply = (objects: readonly ModelObject[], changes: readonly CabinetHeightChange[]) => {
  const byId = new Map(changes.map((c) => [c.id, c.after]));
  return objects.map((o) => byId.get(o.id) ?? o);
};

// Undo: every changed object back to its before.
const undo = (objects: readonly ModelObject[], changes: readonly CabinetHeightChange[]) => {
  const byId = new Map(changes.map((c) => [c.id, c.before]));
  return objects.map((o) => byId.get(o.id) ?? o);
};

const rowOf = (objects: readonly ModelObject[], id: string) =>
  objects.some((o) => o.type === 'cabinet_run' && o.data.attributes.upper.includes(id))
    ? ('upper' as const)
    : ('base' as const);

// Every hosted cabinet's span, by id.
const spans = (objects: readonly ModelObject[]) =>
  new Map(
    objects
      .filter((o): o is Box => o.type === 'cabinet_box')
      .map((c) => [c.id, hostedCabinetHeights(c, rowOf(objects, c.id), objects)]),
  );

// The spans of every cabinet not on the north wall.
const offNorth = (objects: readonly ModelObject[]) => {
  const north = runNamed(objects, 'North wall');
  const ids = new Set([...north.data.attributes.base, ...north.data.attributes.upper]);
  return [...spans(objects)].filter(([id]) => !ids.has(id));
};

const valid = (changes: readonly CabinetHeightChange[]) => {
  for (const c of changes) {
    const r = parseStoredObject({
      id: c.after.id,
      type: c.after.type,
      schema_version: CURRENT_SCHEMA_VERSION,
      data: c.after.data,
    });
    expect(r.ok).toBe(true);
  }
};

const baseOnNorth = (objects: readonly ModelObject[]) =>
  boxesOf(objects, runNamed(objects, 'North wall'), 'base').filter(
    (c) => cabinetGroup(c, 'base') === 'base' || c.data.attributes.counter === true,
  );

// Behavior test 1 on the sample kitchen: one change set, the north wall's base height at 36.
const step1 = (objects: readonly ModelObject[]) => {
  const first = baseOnNorth(objects)[0]!;
  return setCabinetHeight(objects, first.id, 36);
};

describe('EZD-3018 setCabinetHeight and setCabinetCustomHeight', () => {
  it('AC-EZD-3018-1: a north-wall base cabinet set to 36 with no override makes every north-wall base cabinet 36" and the counter 37 1/2"; the island stays 34 1/2"', () => {
    const objects = kitchen();
    const changes = step1(objects);
    expect(changes.map((c) => c.id)).toEqual([northWallId(objects)]);
    valid(changes);
    const after = apply(objects, changes);
    const wall = after.find((o) => o.id === northWallId(objects))!;
    if (wall.type !== 'wall') throw new Error('wall');
    expect(wallCabinetHeights(wall)).toEqual({ base: 36, wallTop: 84 });

    const base = baseOnNorth(after);
    // B18, B18, DW24 (counter flag), SB36, B18.
    expect(base.map((c) => c.data.attributes.code)).toEqual(['B18', 'B18', 'DW24', 'SB36', 'B18']);
    for (const c of base) {
      expect(hostedCabinetHeights(c, 'base', after)).toEqual({ bottom: 0, top: 36 });
    }
    const layout = cabinetRunLayout(runNamed(after, 'North wall'), after);
    expect(layout.countertops.length).toBeGreaterThan(0);
    expect(layout.countertops.every((c) => c.bottom === 36 && c.top === 37.5)).toBe(true);

    const island = runNamed(after, 'Island');
    for (const c of boxesOf(after, island, 'base')) {
      expect(hostedCabinetHeights(c, 'base', after)).toEqual({ bottom: 0, top: 34.5 });
    }
    expect(cabinetRunLayout(island, after).countertops.every((c) => c.top === 36)).toBe(true);
  });

  it('AC-EZD-3018-2: custom height on one north-wall base cabinet, then 30, changes only that cabinet', () => {
    const at36 = apply(kitchen(), step1(kitchen()));
    const [target, ...others] = baseOnNorth(at36);

    const on = setCabinetCustomHeight(at36, target!.id, true);
    expect(on.map((c) => c.id)).toEqual([target!.id]);
    valid(on);
    const withOverride = apply(at36, on);
    expect(
      (withOverride.find((o) => o.id === target!.id) as Box).data.attributes.heightOverride,
    ).toBe(36);

    const set30 = setCabinetHeight(withOverride, target!.id, 30);
    expect(set30.map((c) => c.id)).toEqual([target!.id]);
    valid(set30);
    const after = apply(withOverride, set30);
    const t = after.find((o) => o.id === target!.id) as Box;
    expect(t.data.attributes.heightOverride).toBe(30);
    expect(hostedCabinetHeights(t, 'base', after)).toEqual({ bottom: 0, top: 30 });

    const wall = after.find((o) => o.id === northWallId(after))!;
    if (wall.type !== 'wall') throw new Error('wall');
    expect(wallCabinetHeights(wall).base).toBe(36);
    for (const c of others) {
      const now = after.find((o) => o.id === c.id) as Box;
      expect(hostedCabinetHeights(now, 'base', after)).toEqual({ bottom: 0, top: 36 });
    }
  });

  it('AC-EZD-3018-2: custom height off clears the override and the cabinet takes the wall height again', () => {
    const at36 = apply(kitchen(), step1(kitchen()));
    const target = baseOnNorth(at36)[0]!;
    const set = apply(at36, setCabinetCustomHeight(at36, target.id, true));
    const set30 = apply(set, setCabinetHeight(set, target.id, 30));
    const off = setCabinetCustomHeight(set30, target.id, false);
    expect(off.map((c) => c.id)).toEqual([target.id]);
    const after = apply(set30, off);
    const t = after.find((o) => o.id === target.id) as Box;
    expect(t.data.attributes.heightOverride).toBeNull();
    expect(hostedCabinetHeights(t, 'base', after)).toEqual({ bottom: 0, top: 36 });
    // Already off, already on: nothing.
    expect(setCabinetCustomHeight(after, target.id, false)).toEqual([]);
    expect(setCabinetCustomHeight(set, target.id, true)).toEqual([]);
  });

  it('AC-EZD-3018-3: the north wall-cabinet top at 90 moves every north wall cabinet so its top is at 90; a W1830 bottom is at 60', () => {
    const objects = kitchen();
    const upper = boxesOf(objects, runNamed(objects, 'North wall'), 'upper');
    const changes = setCabinetHeight(objects, upper[0]!.id, 90, 'top');
    expect(changes.map((c) => c.id)).toEqual([northWallId(objects)]);
    valid(changes);
    const after = apply(objects, changes);
    const wall = after.find((o) => o.id === northWallId(objects))!;
    if (wall.type !== 'wall') throw new Error('wall');
    expect(wallCabinetHeights(wall)).toEqual({ base: 34.5, wallTop: 90 });
    const now = boxesOf(after, runNamed(after, 'North wall'), 'upper');
    expect(now.length).toBe(4);
    for (const c of now) expect(hostedCabinetHeights(c, 'upper', after)!.top).toBe(90);
    const w1830 = now.find((c) => c.data.attributes.code === 'W1830')!;
    expect(hostedCabinetHeights(w1830, 'upper', after)).toEqual({ bottom: 60, top: 90 });
    // The top is the default field.
    expect(setCabinetHeight(objects, upper[0]!.id, 90)).toEqual(changes);
  });

  it('AC-EZD-3018-4: each of the three edits is one change set that undo reverses in one step, and no cabinet on another wall changes', () => {
    const start = kitchen();
    const snapshot = structuredClone(start);

    const e1 = step1(start);
    const s1 = apply(start, e1);
    const target = baseOnNorth(s1)[0]!;
    const on = apply(s1, setCabinetCustomHeight(s1, target.id, true));
    const e2 = setCabinetHeight(on, target.id, 30);
    const s2 = apply(on, e2);
    const upper = boxesOf(s2, runNamed(s2, 'North wall'), 'upper')[0]!;
    const e3 = setCabinetHeight(s2, upper.id, 90);
    const s3 = apply(s2, e3);

    for (const [edit, before, after] of [
      [e1, start, s1],
      [e2, on, s2],
      [e3, s2, s3],
    ] as const) {
      expect(edit.length).toBe(1);
      expect(undo(after, edit)).toEqual(before);
      expect(offNorth(after)).toEqual(offNorth(before));
    }
    // The inputs are never changed.
    expect(start).toEqual(snapshot);
  });

  it('a cabinet on an island run with no override edits the run base height', () => {
    const objects = kitchen();
    const island = runNamed(objects, 'Island');
    const first = boxesOf(objects, island, 'base')[0]!;
    const changes = setCabinetHeight(objects, first.id, 36);
    expect(changes.map((c) => c.id)).toEqual([island.id]);
    valid(changes);
    const after = apply(objects, changes);
    for (const c of boxesOf(after, runNamed(after, 'Island'), 'base')) {
      expect(hostedCabinetHeights(c, 'base', after)).toEqual({ bottom: 0, top: 36 });
    }
    // The north wall stays at its default.
    for (const c of baseOnNorth(after)) {
      expect(hostedCabinetHeights(c, 'base', after)).toEqual({ bottom: 0, top: 34.5 });
    }
  });

  it('a tall cabinet keeps its own height; an unchanged, unknown or non-positive value changes nothing', () => {
    const objects = kitchen();
    const pantry = boxesOf(objects, runNamed(objects, 'Pantry'), 'base')[0]!;
    const tall = setCabinetHeight(objects, pantry.id, 90);
    expect(tall.map((c) => c.id)).toEqual([pantry.id]);
    expect((tall[0]!.after as Box).data.attributes.height).toBe(90);
    expect(setCabinetCustomHeight(objects, pantry.id, true)).toEqual([]);

    const first = baseOnNorth(objects)[0]!;
    expect(setCabinetHeight(objects, first.id, 34.5)).toEqual([]);
    expect(setCabinetHeight(objects, first.id, 0)).toEqual([]);
    expect(setCabinetHeight(objects, first.id, Number.NaN)).toEqual([]);
    expect(setCabinetHeight(objects, '00000000-0000-4000-8000-0000000fffff', 30)).toEqual([]);
  });
});
