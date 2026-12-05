// EZD-630 (vault/build/assumptions/EZD-630.md Settled "Which circuit an appliance or HVAC unit is on"): an electric
// utility point placed on an air handler or condenser serves it, as on a fixture; its Circuit and GFCI/AFCI are set in
// the inspector; and NE2-003 then reads them for an outdoor condenser that is not listed HVAC equipment (its catalog
// check text: GFCI protection for outdoor HVAC outlets). Plan: a condenser 30 x 30 centered at (300, 0), outside every
// room; a gas point never serves it.
import {

  createRuleRegistry,
  parseStoredObject,
  runCodeCheck,
  type ModelObject,
  type Point,
} from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { slot } from '../../lib/code-check/rule-sets/nec-100-230-1';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { electricPointChange, electricPointView } from '../edit/electric-point-edit';
import { circuitValue, panelValue, PANEL_A } from '../electrical/test-fixture';
import type { Change, Objects } from '../model/patches';
import { linkedFixture } from './fixture-geometry';
import { mechanicalChoice, placeFixture, utilityChoice, type FixtureChoice } from './fixture-tool';
import { baseObjects, F1, idSeq, uid } from './test-utils/fixtures';

const pt = (x: number, y: number): Point => ({ x, y });
const C1 = uid(400);

function parsed(objects: Objects): ModelObject[] {
  const out: ModelObject[] = [];
  for (const [id, v] of objects) {
    const r = parseStoredObject({ id, type: v.type, schema_version: v.schemaVersion, data: v.data });
    if (r.ok) out.push(r.object);
  }
  return out;
}
const apply = (objects: Map<string, ObjectValue>, change: Change | null) => {
  expect(change).not.toBeNull();
  objects.set(change!.id, change!.value!);
  return change!.id;
};

function plan() {
  const objects = new Map(baseObjects());
  const newId = idSeq(600);
  const place = (choice: FixtureChoice, at: Point) =>
    apply(objects, placeFixture(choice, at, { level: F1, objects: parsed(objects), newId, status: 'new' }));
  const condenser = place(mechanicalChoice('condenser'), pt(300, 0));
  // Not listed HVAC equipment (NE2-003 asks only then).
  const c = objects.get(condenser)!;
  objects.set(condenser, { ...c, data: { ...c.data, code: { listed_hvac: false } } });
  const electric = place({ ...utilityChoice('electric'), volts: 240, amps: 30 } as FixtureChoice, pt(305, 5));
  const gas = place(utilityChoice('gas'), pt(295, -5));
  objects.set(PANEL_A, panelValue('Panel A', 200, null));
  objects.set(C1, circuitValue({ space: 1, poles: 2, name: 'Condenser', breaker: 30, protection: null, dedicated: true, load: 0 }));
  return { objects, condenser, electric, gas };
}

const ne2003 = (objects: Objects) =>
  runCodeCheck({
    model: { objects: parsed(objects) } as never,
    edition: 'fbc9_nec2023',
    registry: createRuleRegistry(slot.ruleSets(['fbc9_nec2023'])),
    verifiedRuleIds: new Set(),
    project: {},
  }).filter((r) => r.ruleId === 'NE2-003');

describe('EZD-630 an electric point serves an air handler or condenser', () => {
  it('an electric point placed on the condenser serves it; a gas point there does not', () => {
    const { objects, condenser, electric, gas } = plan();
    const list = parsed(objects);
    const point = (id: string) => list.find((o) => o.id === id) as Extract<ModelObject, { type: 'utility_point' }>;
    expect(point(electric).data.attributes.servesObjectId).toBe(condenser);
    expect(linkedFixture(point(electric), list)?.id).toBe(condenser);
    expect(point(gas).data.attributes.servesObjectId).toBeNull();
  });

  it('NE2-003 warns while the point has no GFCI, and passes once its GFCI/AFCI is GFCI', () => {
    const { objects, condenser, electric } = plan();
    expect(ne2003(objects)).toMatchObject([{ objectId: condenser, status: 'fail' }]);
    apply(objects, electricPointChange(objects, electric, { protection: 'gfci' }));
    expect(ne2003(objects)).toEqual([]);
  });

  it('NE2-003 passes when the point is on a GFCI circuit', () => {
    const { objects, electric } = plan();
    const c = objects.get(C1)!;
    objects.set(C1, { ...c, data: { ...c.data, attributes: { ...(c.data.attributes as object), protection: 'gfci' } } });
    apply(objects, electricPointChange(objects, electric, { circuit: C1 }));
    expect(ne2003(objects)).toEqual([]);
  });

  it("the inspector's view lists the circuits and a gas point has none; an unknown circuit is refused", () => {
    const { objects, electric, gas } = plan();
    expect(electricPointView(objects, electric)).toMatchObject({
      circuit: null,
      protection: null,
      circuits: [{ id: C1, panel: 'Panel A', name: 'Condenser' }],
      manyPanels: false,
    });
    expect(electricPointView(objects, gas)).toBeNull();
    expect(electricPointChange(objects, electric, { circuit: uid(999) })).toBeNull();
  });
});

