// EZD-3120 AC-EZD-3120-3 (2.5D build spec "Code checks > Behavior" example row "Countertop receptacle spacing and
// GFCI"; audit "Code checks" row "Countertop GFCI ... Confirm"): the sample kitchen's north counter receptacles on the
// new model shapes. GFCI is a device type in the new model (receptacle_gfci, electrical/device-kinds.ts deviceHasGfci);
// before, it was a duplex with protection 'gfci'. Expected values come from the catalog's check text and the fixture's
// own figures (fixtures/sample-kitchen.ts), worked by hand:
//   - NE2-050 (vault/spec/code-rules.json): at the 9th Edition (2023 NEC 210.8(A)(6)) every kitchen receptacle needs
//     GFCI; at the 8th (2020 NEC) those serving the countertop. So a standard receptacle at 42 in. over the north
//     counter warns at both, a GFCI receptacle at the same spot at neither.
//   - NE2-101: no point along a wall countertop's wall line more than 24 in. from a receptacle; sinks and ranges break
//     the line. The north base row (offsets from the wall's west inside end) is B18 0-18, RNG30 18-48 (a range space),
//     B18 48-66, DW24 66-90, SB36 90-126 (a sink break), B18 126-144; a top over it from x 0 to 144, 25 in. deep, its
//     north edge on the wall. Line spaces: 0-18, 48-90 and 126-144. Receptacles at 8 3/4, 56 3/4, 77 3/4 and 135 3/4:
//     the farthest point is 12 1/4 (90 - 77 3/4), so it passes. Without the one at 77 3/4 the space 48-90 has only
//     56 3/4, and its end at 90 is 33 1/4 in. from it: it fails, 33 1/4 measured against 24.
//   The same layout gives the same NE2-101 result before (point devices, duplex with protection GFCI) and after (wall
//   hosted, type GFCI) the model change.
import { describe, expect, it } from 'vitest';
import {
  SAMPLE_KITCHEN_INSIDE_DEPTH as D,
  sampleKitchenModel,
} from '../fixtures/sample-kitchen';
import { parseStoredObject, type ModelObject } from '../schema';
import { createRuleRegistry, runCodeCheck, type CheckResult } from './engine';
import { necRules100230Part2 } from './rules/nec-100-230-2';
import { necRules100230Part3 } from './rules/nec-100-230-3';

const FBC8 = 'fbc8_nec2020';
const FBC9 = 'fbc9_nec2023';

const parsed = (): ModelObject[] =>
  sampleKitchenModel().map((o) => {
    const r = parseStoredObject(o);
    if (!r.ok) throw new Error(`${o.id} ${o.type}`);
    return r.object;
  });

type Wall = Extract<ModelObject, { type: 'wall' }>;
type Device = Extract<ModelObject, { type: 'device' }>;

const northWall = (objects: ModelObject[]): Wall => {
  const w = objects.find(
    (o): o is Wall => o.type === 'wall' && o.data.geometry.start.y === D && o.data.geometry.end.y === D,
  );
  if (w === undefined) throw new Error('north wall');
  return w;
};
// The fixture's four north wall receptacles (on the wall's inside face, y = D, at 42 in.).
const isNorthReceptacle = (o: ModelObject): o is Device =>
  o.type === 'device' && o.data.geometry.point?.y === D && o.data.attributes.kind === 'receptacle_duplex';

type Layout = 'before' | 'gfci_type' | 'standard';

/**
 * The sample kitchen with its north counter receptacles as `layout` says: as the fixture stores them (a plan point and
 * a duplex with protection GFCI, the shape before the model change), or hosted on the north wall (its room face is
 * its right one, the wall runs west to east from x 0, so offset = x) as GFCI type or as a standard duplex with no
 * protection. `drop` leaves out the receptacles at those x. A countertop piece covers the north base row.
 */
function kitchen(layout: Layout, drop: readonly number[] = []): ModelObject[] {
  const base = parsed();
  const north = northWall(base);
  const level = base.find((o) => o.type === 'floor')!.id;
  const out: ModelObject[] = [];
  for (const o of base) {
    if (!isNorthReceptacle(o)) {
      out.push(o);
      continue;
    }
    const x = o.data.geometry.point!.x;
    if (drop.includes(x)) continue;
    if (layout === 'before') {
      out.push(o);
      continue;
    }
    out.push({
      ...o,
      data: {
        geometry: { host: { kind: 'wall', wallId: north.id, side: 'right', offset: x, height: 42 } },
        status: o.data.status,
        level: o.data.level,
        attributes: { kind: layout === 'gfci_type' ? 'receptacle_gfci' : 'receptacle_duplex' },
      },
    } as ModelObject);
  }
  out.push({
    id: 'f0000000-0000-4000-8000-000000003120',
    type: 'countertop_piece',
    data: {
      geometry: {
        outline: [
          { x: 0, y: D - 25 },
          { x: 144, y: D - 25 },
          { x: 144, y: D },
          { x: 0, y: D },
        ],
      },
      status: 'new',
      level,
      attributes: {
        label: 'A',
        name: '',
        materialItemId: null,
        thickness: 1.5,
        // Edge i runs from point i to i + 1: only the north edge (144, D) to (0, D) is on the wall.
        edges: (['exposed', 'exposed', 'wall', 'exposed'] as const).map((kind) => ({
          kind,
          overhang: kind === 'wall' ? 0 : 1.5,
          backsplashHeight: kind === 'wall' ? 4 : null,
          profileId: null,
        })),
        cutouts: [],
      },
    },
  } as ModelObject);
  return out;
}

const deviceAt = (objects: ModelObject[], x: number): string => {
  const d = objects.find(
    (o) =>
      o.type === 'device' &&
      (o.data.geometry.host?.kind === 'wall' ? o.data.geometry.host.offset === x : o.data.geometry.point?.x === x),
  );
  if (d === undefined) throw new Error(`device at ${x}`);
  return d.id;
};

// One rule alone, as the engine runs it (so no other rule's result replaces it).
function results(id: string, objects: ModelObject[], edition: string): CheckResult[] {
  const rule = [...necRules100230Part2(edition), ...necRules100230Part3(edition)].find((r) => r.id === id);
  if (rule === undefined) throw new Error(id);
  const registry = createRuleRegistry([{ code: rule.code, edition, rules: [rule] }]);
  return runCodeCheck({ model: { objects }, edition, registry, verifiedRuleIds: new Set(), project: {} });
}
// What a result says, without the ids that differ between layouts.
const said = (list: CheckResult[]) => list.map((r) => ({ status: r.status, values: r.values ?? null }));

describe('EZD-3120 AC-EZD-3120-3: countertop GFCI and spacing on the sample kitchen in the new shapes', () => {
  it.each([FBC9, FBC8])('NE2-050 (%s): a GFCI type receptacle over the north counter has no result; a standard one at the same spot has one', (edition) => {
    // The kitchen's other receptacles (west, east and south walls) are left as the fixture has them; at the 9th
    // Edition they warn too, so only the four north counter receptacles are looked at.
    const NORTH_X = [8.75, 56.75, 77.75, 135.75];
    const onNorth = (objects: ModelObject[], list: CheckResult[]) => {
      const ids = new Set(NORTH_X.map((x) => deviceAt(objects, x)));
      return list.filter((r) => ids.has(r.objectId));
    };
    const gfci = kitchen('gfci_type');
    expect(onNorth(gfci, results('NE2-050', gfci, edition))).toEqual([]);
    const standard = kitchen('standard');
    const list = onNorth(standard, results('NE2-050', standard, edition));
    expect(list.filter((r) => r.status === 'fail')).toHaveLength(4);
    expect(list.find((r) => r.objectId === deviceAt(standard, 56.75))).toMatchObject({
      status: 'fail',
      values: { measure: 'gfci' },
    });
  });

  it('NE2-101: the full north layout passes before and after the change', () => {
    for (const edition of [FBC8, FBC9]) {
      expect(results('NE2-101', kitchen('before'), edition), edition).toEqual([]);
      expect(results('NE2-101', kitchen('gfci_type'), edition), edition).toEqual([]);
    }
  });

  it('NE2-101: without the receptacle at 77 3/4 in. it fails, 33 1/4 in. against 24, before and after the change alike', () => {
    for (const edition of [FBC8, FBC9]) {
      const before = results('NE2-101', kitchen('before', [77.75]), edition);
      expect(said(before), edition).toEqual([
        { status: 'fail', values: expect.objectContaining({ measured: 33.25, required: 24 }) },
      ]);
      const after = results('NE2-101', kitchen('gfci_type', [77.75]), edition);
      expect(said(after), edition).toEqual(said(before));
    }
  });
});
