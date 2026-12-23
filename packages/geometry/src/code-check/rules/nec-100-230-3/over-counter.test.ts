// EZD-3118 AC-EZD-3118-1 to -3 (2.5D build spec "Device mounting defaults": "Changing a counter height later does not
// move receptacles. Instead, a code check flags any receptacle now outside the rule"; audit decision "Code checks
// (reversal 7)": the result appears only after the user runs the check). NE2-104 tests each New receptacle hosted on a
// wall face whose offset falls within a counter run on that face (code-check/hosted-facts.ts, EZD-3115) by its stored
// height against the run's current top (cabinet height rules, EZD-3017).
//
// Limits: only those in NE2-104's check text (vault/spec/code-rules.json): on or above the surface, not more than
// 20 in. above it; NEC 2020 (8th Edition) also up to 12 in. below where the top overhangs its base 6 in. or less;
// NEC 2023 (9th Edition) no receptacle below. The test reads those numbers out of the catalog text itself.
//
// The sample kitchen (fixtures/sample-kitchen.ts), worked by hand:
//   - North wall base row, offsets from its west inside end: B18 0-18, RNG30 18-48 (no top), B18 48-66, DW24 66-90,
//     SB36 90-126, B18 126-144. The run 48-144 holds offset 108. Boxes take the wall's base height, 34 1/2 in. by
//     default, under the 1 1/2 in. top: 36 in.
//   - A receptacle there at 42 in. is 6 in. above the top: passes at both editions.
//   - The wall's base height raised to 42 in.: top 43 1/2 in.; the receptacle at 42 in. is 1 1/2 in. below it. At NEC
//     2023 that fails ("below", 1.5). Raised to 55 in.: top 56 1/2 in., 14 1/2 in. below: past NEC 2020's 12 in., so
//     it fails at both editions.
//   - At the default 36 in. top: 26 in. is 10 in. below (NEC 2020 passes with no overhang, NEC 2023 fails); 23 in. is
//     13 in. below (fails both); 56 in. is 20 in. above (passes both); 56 1/2 in. is 20 1/2 in. above (fails both);
//     26 in. with the north run's front overhang 7 in. fails at NEC 2020.
//   - West wall: no counter run; its door 81 3/4 to 113 3/4. A receptacle at offset 37 3/4, 16 in., has no NE2-104
//     result.
//   - NE2-050: NEC 2020 GFCI for receptacles serving the countertop, NEC 2023 every kitchen receptacle. A standard
//     duplex over the north counter at 42 in. is listed at both; a GFCI type there at neither.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SAMPLE_KITCHEN_INSIDE_DEPTH as D, sampleKitchenModel } from '../../../fixtures/sample-kitchen';
import { parseStoredObject, type ModelObject } from '../../../schema';
import { createRuleRegistry, runCodeCheck, type CheckResult } from '../../engine';
import { necRules100230Part2 } from '../nec-100-230-2';
import { FBC8, FBC9, NEC_100_230_3_NUMBERS as N, necRules100230Part3 } from './rules';

type Wall = Extract<ModelObject, { type: 'wall' }>;
type Device = Extract<ModelObject, { type: 'device' }>;

const parsed = (): ModelObject[] =>
  sampleKitchenModel().map((o) => {
    const r = parseStoredObject(o);
    if (!r.ok) throw new Error(`${o.id} ${o.type}`);
    return r.object;
  });
const wallWhere = (objects: ModelObject[], test: (w: Wall) => boolean): Wall => {
  const w = objects.find((o): o is Wall => o.type === 'wall' && test(o));
  if (w === undefined) throw new Error('wall');
  return w;
};
const northOf = (objects: ModelObject[]) =>
  wallWhere(objects, (w) => w.data.geometry.start.y === D && w.data.geometry.end.y === D);
const westOf = (objects: ModelObject[]) =>
  wallWhere(objects, (w) => w.data.geometry.start.x === 0 && w.data.geometry.end.x === 0);

const R1 = 'f0000000-0000-4000-8000-000000031181';
const R2 = 'f0000000-0000-4000-8000-000000031182';

// The fixture's own north receptacles (at 42 in. over the counter) are left out, so the one placed is alone there.
const isNorthReceptacle = (o: ModelObject, north: Wall) =>
  o.type === 'device' &&
  (o.data.geometry.host?.kind === 'wall' ? o.data.geometry.host.wallId === north.id : o.data.geometry.point?.y === D);

function receptacle(
  id: string,
  level: string,
  wall: Wall,
  offset: number,
  height: number,
  kind: 'receptacle_duplex' | 'receptacle_gfci' = 'receptacle_gfci',
): Device {
  return {
    id,
    type: 'device',
    data: {
      geometry: { host: { kind: 'wall', wallId: wall.id, side: 'right', offset, height } },
      status: 'new',
      level,
      attributes: { kind },
    },
  } as Device;
}

type Edits = { base?: number; overhang?: number };
/** The sample kitchen with one receptacle on the north wall at `offset` and `height`, edited as `edits` says. */
function kitchen(height: number, edits: Edits = {}, kind?: 'receptacle_duplex' | 'receptacle_gfci', offset = 108): ModelObject[] {
  const base = parsed();
  const north = northOf(base);
  const level = base.find((o) => o.type === 'floor')!.id;
  const out = base.filter((o) => !isNorthReceptacle(o, north)).map((o) => structuredClone(o));
  out.push(receptacle(R1, level, north, offset, height, kind));
  return edit(out, edits);
}
function edit(objects: ModelObject[], edits: Edits): ModelObject[] {
  const north = northOf(objects);
  return objects.map((o) => {
    if (edits.base !== undefined && o.id === north.id && o.type === 'wall')
      return { ...o, data: { ...o.data, attributes: { ...o.data.attributes, cabinetHeights: { base: edits.base, wallTop: 84 } } } };
    if (edits.overhang !== undefined && o.type === 'cabinet_run' && o.data.geometry.hostWallId === north.id)
      return {
        ...o,
        data: { ...o.data, attributes: { ...o.data.attributes, overhang: { front: edits.overhang, back: 0, left: 0, right: 0 } } },
      };
    return o;
  });
}

function run(objects: ModelObject[], edition: string, ids: readonly string[] = ['NE2-104']): CheckResult[] {
  const rules = [...necRules100230Part2(edition), ...necRules100230Part3(edition)].filter((r) => ids.includes(r.id));
  const registry = createRuleRegistry([{ code: 'NEC', edition, rules }]);
  // A new document each run: the hosted facts are kept per document.
  return runCodeCheck({ model: { objects }, edition, registry, verifiedRuleIds: new Set(), project: {} });
}
const on = (list: CheckResult[], id: string, objectId: string) => list.filter((r) => r.ruleId === id && r.objectId === objectId);
const fails = (objects: ModelObject[], edition: string, objectId = R1) =>
  on(run(objects, edition), 'NE2-104', objectId).filter((r) => r.status === 'fail');
// The engine lists no passing result, so a pass is read off the rule itself: it applies to the receptacle (so it is
// tested, unlike one off any counter) and its test passes; and the run lists nothing for it.
function passes(objects: ModelObject[], edition: string, objectId = R1): boolean {
  const rule = necRules100230Part3(edition).find((r) => r.id === 'NE2-104')!;
  const o = objects.find((x) => x.id === objectId)!;
  const ctx = { model: { objects }, edition, project: {} };
  return (
    rule.when!(o, ctx) === true && rule.test!(o, ctx).status === 'pass' && on(run(objects, edition), 'NE2-104', objectId).length === 0
  );
}

// NE2-104's check text, the only source of the limits.
type CatalogRule = { id: string; check: string; edition_difference: string };
const CATALOG = JSON.parse(
  readFileSync(path.resolve(__dirname, '../../../../../../vault/spec/code-rules.json'), 'utf8'),
) as CatalogRule[];
const NE2_104 = CATALOG.find((r) => r.id === 'NE2-104')!;
const inches = (re: RegExp): number => {
  const m = re.exec(NE2_104.check);
  if (m === null) throw new Error(`NE2-104 check text: ${re}`);
  return Number(m[1]);
};

// NE2-104 (NEC 2020 and NEC 2023): not more than this above the top.
const ABOVE = inches(/not more than (\d+) in\. above it/);
// NE2-104 (NEC 2020 only): not more than this below the top.
const BELOW = inches(/up to (\d+) in\. below the surface/);
// NE2-104 (NEC 2020 only): below the top only where the overhang is not more than this.
const MAX_OVERHANG = inches(/overhang its base by more than (\d+) in\./);
// The sample kitchen's north counter top: its 34 1/2 in. boxes (the wall's default base height) plus the 1 1/2 in. top.
const TOP = 34.5 + 1.5;

describe('EZD-3118 NE2-104 on wall receptacles over a counter run', () => {
  it('AC-EZD-3118-1: passes at 42 in. over the 36 in. north counter; after the wall base height is raised the receptacle stays put and the next run lists one NE2-104 failure with its height against the top', () => {
    const before = kitchen(42);
    for (const edition of [FBC8, FBC9]) {
      expect(passes(before, edition), edition).toBe(true);
      expect(fails(before, edition), edition).toEqual([]);
    }
    const stored = structuredClone((before.find((o) => o.id === R1) as Device).data.geometry);

    // The north wall's base cabinets raised to 42 in.: top 43 1/2 in., the receptacle 1 1/2 in. below it.
    const raised = edit(before, { base: 42 });
    const r1 = raised.find((o) => o.id === R1) as Device;
    expect(r1.data.geometry).toEqual(stored);
    const out = run(raised, FBC9).filter((r) => r.ruleId === 'NE2-104' && r.status === 'fail');
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ objectId: R1, values: { measure: 'below_top', below: 1.5 } });

    // Raised to 55 in.: top 56 1/2 in., 14 1/2 in. below, past NEC 2020's 12 in. too.
    const high = edit(before, { base: 55 });
    for (const edition of [FBC8, FBC9]) {
      const f = run(high, edition).filter((r) => r.ruleId === 'NE2-104' && r.status === 'fail');
      expect(f, edition).toHaveLength(1);
      expect(f[0], edition).toMatchObject({ objectId: R1, values: { measure: 'below_top', below: 14.5 } });
    }
    expect((high.find((o) => o.id === R1) as Device).data.geometry).toEqual(stored);
  });

  it('AC-EZD-3118-2: a west-wall receptacle away from any counter run gets no NE2-104 result', () => {
    const base = kitchen(42);
    const west = westOf(base);
    const level = base.find((o) => o.type === 'floor')!.id;
    const objects = [...base, receptacle(R2, level, west, 37.75, 16)];
    for (const edition of [FBC8, FBC9]) expect(on(run(objects, edition), 'NE2-104', R2), edition).toEqual([]);
  });

  it('AC-EZD-3118-2: a standard duplex over the north counter is listed under NE2-050 at both editions; a GFCI type is not', () => {
    for (const edition of [FBC8, FBC9]) {
      const standard = on(run(kitchen(42, {}, 'receptacle_duplex'), edition, ['NE2-050']), 'NE2-050', R1);
      expect(standard.map((r) => r.status), edition).toEqual(['fail']);
      const gfci = on(run(kitchen(42, {}, 'receptacle_gfci'), edition, ['NE2-050']), 'NE2-050', R1);
      expect(gfci.filter((r) => r.status === 'fail'), edition).toEqual([]);
    }
  });

  it('AC-EZD-3118-3: the limits are the numbers of NE2-104\'s check text', () => {
    expect(N.aboveTop).toBe(inches(/not more than (\d+) in\. above it/));
    expect(N.belowTop).toBe(inches(/up to (\d+) in\. below the surface/));
    expect(N.maxOverhang).toBe(inches(/overhang its base by more than (\d+) in\./));
    expect(NE2_104.edition_difference).toMatch(/2023 does not permit below-counter/);
  });

  it('AC-EZD-3118-3: each limit is a constant whose comment names NE2-104 and its edition', () => {
    const src = readFileSync(path.resolve(__dirname, 'rules.ts'), 'utf8').split('\n');
    for (const [name, edition] of [
      ['aboveTop', /NEC 2020 and NEC 2023/],
      ['belowTop', /NEC 2020 only/],
      ['maxOverhang', /NEC 2020 only/],
    ] as const) {
      const at = src.findIndex((l) => l.trim().startsWith(`${name}:`));
      expect(at, name).toBeGreaterThan(0);
      const comment = src[at - 1]!;
      expect(comment, name).toMatch(/^\s*\/\/ NE2-104/);
      expect(comment, name).toMatch(edition);
    }
  });

  it('AC-EZD-3118-3: NEC 2020 passes 10 in. below with no overhang and fails 13 in. below or with a 7 in. overhang', () => {
    expect(passes(kitchen(26), FBC8)).toBe(true);
    expect(fails(kitchen(TOP - BELOW - 1), FBC8).map((r) => r.values)).toEqual([{ measure: 'below_top', below: BELOW + 1 }]);
    expect(fails(kitchen(26, { overhang: MAX_OVERHANG + 1 }), FBC8).map((r) => r.values)).toEqual([{ measure: 'below_top', below: 10 }]);
    expect(passes(kitchen(26, { overhang: MAX_OVERHANG }), FBC8)).toBe(true);
  });

  it('AC-EZD-3118-3: NEC 2023 passes 20 in. above and fails 10 in. below; 20 1/2 in. above fails at both', () => {
    expect(passes(kitchen(TOP + ABOVE), FBC9)).toBe(true);
    expect(fails(kitchen(26), FBC9).map((r) => r.values)).toEqual([{ measure: 'below_top', below: 10 }]);
    expect(passes(kitchen(TOP), FBC9)).toBe(true);
    for (const edition of [FBC8, FBC9])
      expect(fails(kitchen(TOP + ABOVE + 0.5), edition).map((r) => r.values), edition).toEqual([{ measure: 'above_top', above: ABOVE + 0.5 }]);
    expect(passes(kitchen(TOP + ABOVE), FBC8)).toBe(true);
  });

  it('the edited shapes (a wall base height, a wall run\'s front overhang, a hosted receptacle) are valid stored objects', () => {
    for (const o of edit(kitchen(42), { base: 42, overhang: MAX_OVERHANG + 1 }))
      expect(parseStoredObject({ ...o, schema_version: 9 } as never).ok, `${o.type} ${o.id}`).toBe(true);
  });

  it('AC-EZD-3118-3: the run changes no model object', () => {
    const objects = edit(kitchen(42), { base: 42 });
    const copy = structuredClone(objects);
    for (const edition of [FBC8, FBC9]) run(objects, edition, ['NE2-050', 'NE2-100', 'NE2-101', 'NE2-104']);
    expect(objects).toEqual(copy);
  });
});
