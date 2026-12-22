// EZD-3115 AC-EZD-3115-1 to -3: the hosted facts of the sample kitchen. Expected values are the fixture's own
// figures (fixtures/sample-kitchen.ts SAMPLE_KITCHEN_PROTOTYPE_OFFSETS and its boxes), worked by hand:
//   - North wall base row, offsets from the wall's west inside end: B18 0-18, RNG30 18-48 (a range space, no top),
//     B18 48-66, DW24 66-90, SB36 90-126, B18 126-144. So two counter runs: 0-18 (18 in.) and 48-144 (18 + 24 + 36 +
//     18 = 96 in.), the RNG30 between them; the SB36 a sink break at 90-126. Boxes 34 1/2 in. tall under a 1 1/2 in.
//     top: 36 in.
//   - The island: B24, DB24, B24 hosted on its run end to end: 24 + 24 + 24 = 72 in. long, 24 in. deep.
//   - The east wall holds only tall boxes (REF36, T2484): no counter run.
//   - The west wall (x 0, running south to north) has the door centred 97 3/4 in. from its start, 32 in. wide: 81 3/4
//     to 113 3/4. A device at offset 37 3/4 sits on the segment 0 to 81 3/4.
import { describe, expect, it } from 'vitest';
import { sampleKitchenModel, SAMPLE_KITCHEN_INSIDE_DEPTH as D } from '../fixtures/sample-kitchen';
import { parseStoredObject, type ModelObject } from '../schema';
import { createRuleRegistry, runCodeCheck } from './engine';
import { hostedFacts, hostedFactsBuildCount } from './hosted-facts';
import { necRuleSets100230Part2 } from './rules/nec-100-230-2';
import { necRuleSets100230Part3 } from './rules/nec-100-230-3';

const parsed = (): ModelObject[] =>
  sampleKitchenModel().map((o) => {
    const r = parseStoredObject(o);
    if (!r.ok) throw new Error(`${o.id} ${o.type}`);
    return r.object;
  });

type Wall = Extract<ModelObject, { type: 'wall' }>;
const wallWhere = (objects: ModelObject[], test: (w: Wall) => boolean): Wall => {
  const w = objects.find((o): o is Wall => o.type === 'wall' && test(o));
  if (w === undefined) throw new Error('wall');
  return w;
};
const northOf = (objects: ModelObject[]) =>
  wallWhere(objects, (w) => w.data.geometry.start.y === D && w.data.geometry.end.y === D);
const westOf = (objects: ModelObject[]) =>
  wallWhere(objects, (w) => w.data.geometry.start.x === 0 && w.data.geometry.end.x === 0);
const eastOf = (objects: ModelObject[]) =>
  wallWhere(objects, (w) => w.data.geometry.start.x > 0 && w.data.geometry.start.x === w.data.geometry.end.x);
const boxId = (objects: ModelObject[], code: string) => {
  const b = objects.find((o) => o.type === 'cabinet_box' && o.data.attributes.code === code);
  if (b === undefined) throw new Error(code);
  return b.id;
};

const id = (n: number) => `f0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
function device(n: number, level: string, geometry: Record<string, unknown>, height?: number): ModelObject {
  return {
    id: id(n),
    type: 'device',
    data: {
      geometry,
      status: 'new',
      level,
      attributes: { kind: 'receptacle_duplex', ...(height === undefined ? {} : { height }) },
    },
  } as ModelObject;
}

describe('EZD-3115 hosted facts on the sample kitchen', () => {
  it('AC-EZD-3115-1: two north counter runs, 18 and 96 in., broken by the RNG30, the SB36 a sink break, top 36 in.; the island 72 in.', () => {
    const objects = parsed();
    const facts = hostedFacts({ objects });
    const north = northOf(objects);
    const runs = facts.runsOn(north.id, 'right');
    expect(runs.map((r) => [r.start, r.end, r.length])).toEqual([
      [0, 18, 18],
      [48, 144, 96],
    ]);
    expect(runs.map((r) => r.top)).toEqual([36, 36]);
    const rng = boxId(objects, 'RNG30');
    const sb = boxId(objects, 'SB36');
    expect(runs[0]!.breaks.map((b) => [b.kind, b.from, b.to, b.memberId])).toEqual([
      ['end', 0, 0, null],
      ['range', 18, 48, rng],
    ]);
    expect(runs[1]!.breaks.map((b) => [b.kind, b.from, b.to, b.memberId])).toEqual([
      ['range', 18, 48, rng],
      ['sink', 90, 126, sb],
      ['end', 144, 144, null],
    ]);
    // The room side of the north wall is its right face; nothing stands on the left (outside) face.
    expect(facts.runsOn(north.id, 'left')).toEqual([]);
    // The east wall's refrigerator and pantry are tall: no counter run there.
    const east = eastOf(objects);
    expect([...facts.runsOn(east.id, 'left'), ...facts.runsOn(east.id, 'right')]).toEqual([]);

    expect(facts.islands).toHaveLength(1);
    expect(facts.islands[0]).toMatchObject({ kind: 'island', length: 72, depth: 24, top: 36 });
    const islandRuns = facts.counterRuns.filter((r) => r.host.kind === 'run');
    expect(islandRuns.map((r) => [r.length, r.top])).toEqual([[72, 36]]);
  });

  it('AC-EZD-3115-2: a north receptacle inside the 96 in. run reports it and its top; a west one no run; floor and ceiling devices no wall offset', () => {
    const base = parsed();
    const level = base.find((o) => o.type === 'floor')!.id;
    const north = northOf(base);
    const west = westOf(base);
    const onNorth = device(1, level, { host: { kind: 'wall', wallId: north.id, side: 'right', offset: 108, height: 42 } });
    const onWest = device(2, level, { host: { kind: 'wall', wallId: west.id, side: 'right', offset: 37.75, height: 16 } });
    const onFloor = device(3, level, { point: { x: 60, y: 60 }, host: { kind: 'floor' } });
    const onCeiling = device(4, level, { point: { x: 70, y: 70 }, host: { kind: 'ceiling' } });
    const objects = [...base, onNorth, onWest, onFloor, onCeiling];
    for (const o of [onNorth, onWest, onFloor, onCeiling]) expect(parseStoredObject({ ...o, schema_version: 9 } as never).ok, o.id).toBe(true);
    const facts = hostedFacts({ objects });
    const of = (o: ModelObject) => facts.device(o as Extract<ModelObject, { type: 'device' }>);

    const n = of(onNorth);
    expect(n.host).toBe('wall');
    expect(n.wall).toEqual({ wallId: north.id, side: 'right', offset: 108 });
    expect(n.height).toBe(42);
    expect(n.counterRun).toMatchObject({ start: 48, end: 144, length: 96, top: 36 });
    // On the north wall's room face, 108 in. from its start: (108, D).
    expect(n.point).toEqual({ x: 108, y: D });

    const w = of(onWest);
    expect(w.wall).toEqual({ wallId: west.id, side: 'right', offset: 37.75 });
    expect(w.counterRun).toBeNull();
    expect(w.segment).toEqual({ wallId: west.id, side: 'right', from: 0, to: 81.75 });

    for (const o of [onFloor, onCeiling]) {
      const f = of(o);
      expect(f.wall, o.id).toBeNull();
      expect(f.segment, o.id).toBeNull();
      expect(f.counterRun, o.id).toBeNull();
    }
    expect(of(onFloor)).toMatchObject({ host: 'floor', point: { x: 60, y: 60 } });
    expect(of(onCeiling)).toMatchObject({ host: 'ceiling', point: { x: 70, y: 70 } });
  });

  it('AC-EZD-3115-3: one check run of NE2-050 and NE2-100 to 106 works the facts out once for the model, not once per rule', () => {
    const base = parsed();
    const level = base.find((o) => o.type === 'floor')!.id;
    const north = northOf(base);
    const objects = [
      ...base,
      device(1, level, { host: { kind: 'wall', wallId: north.id, side: 'right', offset: 108, height: 42 } }),
    ];
    const ids = new Set(['NE2-050', 'NE2-100', 'NE2-101', 'NE2-102', 'NE2-103', 'NE2-104', 'NE2-105', 'NE2-106']);
    for (const edition of ['fbc8_nec2020', 'fbc9_nec2023']) {
      const sets = [...necRuleSets100230Part2([edition]), ...necRuleSets100230Part3([edition])].map((s) => ({
        ...s,
        rules: s.rules.filter((r) => ids.has(r.id)),
      }));
      const registry = createRuleRegistry(sets);
      const model = { objects };
      const before = hostedFactsBuildCount();
      runCodeCheck({ model, edition, registry, verifiedRuleIds: new Set(), project: {} });
      expect(hostedFactsBuildCount() - before, edition).toBe(1);
      // The same document read again builds nothing new.
      hostedFacts(model);
      expect(hostedFactsBuildCount() - before, edition).toBe(1);
    }
  });
});
