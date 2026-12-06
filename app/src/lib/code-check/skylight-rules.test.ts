// EZD-649 (AC-EZD-649-2, -3; Q-0789; phase-57 EZD-649; vault/build/assumptions/EZD-649.md): the skylight code rules.
// Expected numbers come from each rule's catalog check text (vault/spec/code-rules.json), the acceptance criteria and
// the Settled rows; a value at the limit passes. Runs the app's full rule registry, asserting only on this ticket's
// rule ids.
import {
  CURRENT_SCHEMA_VERSION,
  parseStoredObject,
  runCodeCheck,
  type CheckResult,
  type ModelObject,
  type Point,
} from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { chain, roomObj, uid, F1 } from '../../../../packages/geometry/src/rooms/test-utils/fixtures';
import { notCheckedRuleIds } from './not-checked';
import { appRuleRegistry } from './registry';
import { SKYLIGHT_NEED } from './skylight-rules';

const FBC8 = 'fbc8_nec2020';
const FBC9 = 'fbc9_nec2023';
const registry = appRuleRegistry();
type Values = Record<string, unknown>;

function run(objects: ModelObject[], edition = FBC9, project: Values = {}): CheckResult[] {
  return runCodeCheck({ model: { objects }, edition, registry, verifiedRuleIds: new Set(), project });
}
const of = (results: CheckResult[], id: string) => results.filter((r) => r.ruleId === id);
const onSkylight = (results: CheckResult[], id: string) => of(results, id).filter((r) => r.objectId === SKY);

const rect = (w: number, d: number): Point[] => [
  { x: 0, y: 0 },
  { x: w, y: 0 },
  { x: w, y: d },
  { x: 0, y: d },
];
const RING = rect(240, 240);
const ROOM = uid(100);
const SKY = uid(649);
function house(): ModelObject[] {
  const r = roomObj(ROOM, RING, 'Room', F1);
  const room = {
    ...r,
    data: { ...r.data, status: 'existing', attributes: { ...r.data.attributes, roomType: 'living' } },
  } as ModelObject;
  const walls = chain(1, RING, 'right', F1).map(
    (w) => ({ ...w, data: { ...w.data, status: 'existing' } }) as ModelObject,
  );
  return [...walls, room];
}

type Attributes = Extract<ModelObject, { type: 'skylight' }>['data']['attributes'];
function skylight(over: Partial<Attributes> = {}, status: 'new' | 'existing' = 'new'): ModelObject {
  const r = parseStoredObject({
    id: SKY,
    type: 'skylight',
    schema_version: CURRENT_SCHEMA_VERSION,
    data: {
      geometry: { center: { x: 120, y: 120 }, axis: { x: 1, y: 0 } },
      status,
      level: F1,
      attributes: {
        kind: 'skylight',
        width: 22.5,
        depth: 46.5,
        impactRating: 'not_rated',
        glazing: null,
        productApproval: null,
        roofSlope: null,
        curbHeight: null,
        uFactor: null,
        shgc: null,
        heightAboveFloor: null,
        designPressure: null,
        ...over,
      },
    },
  });
  if (!r.ok) throw new Error('skylight did not parse');
  return r.object;
}
const model = (over: Partial<Attributes> = {}, status: 'new' | 'existing' = 'new') => [
  ...house(),
  skylight(over, status),
];

// A skylight with every R3-074 value set and allowed.
const R3_074_OK: Partial<Attributes> = { glazing: 'laminated', productApproval: 'FL12345', roofSlope: 2, curbHeight: 4 };

describe('EZD-649 R3-074 skylights and sloped glazing (AC-EZD-649-2)', () => {
  it('is no longer in the Not checked list', () => {
    for (const edition of [FBC8, FBC9]) expect(notCheckedRuleIds(edition)).not.toContain('R3-074');
  });

  it('a skylight with no glazing type is cannot-check and names the glazing', () => {
    for (const edition of [FBC8, FBC9]) {
      const r = onSkylight(run(model(), edition), 'R3-074');
      expect(r.map((x) => [x.status, x.need])).toEqual([['cannot_check', SKYLIGHT_NEED.glazing]]);
      expect(SKYLIGHT_NEED.glazing).toBe('Glazing');
    }
  });

  it('on a 2 in 12 roof a 3 in. curb warns and a 4 in. curb passes', () => {
    const warn = onSkylight(run(model({ ...R3_074_OK, curbHeight: 3 })), 'R3-074');
    expect(warn.map((x) => [x.status, x.severity])).toEqual([['fail', 'warning']]);
    expect(warn[0]!.values).toMatchObject({ measured: 3, required: 4 });
    expect(onSkylight(run(model({ ...R3_074_OK, curbHeight: 4 })), 'R3-074')).toEqual([]);
  });

  it('a short curb on a low slope warns even before the glazing is set', () => {
    const r = onSkylight(run(model({ roofSlope: 2, curbHeight: 3 })), 'R3-074');
    expect(r.map((x) => x.status)).toEqual(['fail']);
  });

  it('needs no curb at 3 in 12 or steeper, and asks for a curb below it', () => {
    expect(onSkylight(run(model({ ...R3_074_OK, roofSlope: 3, curbHeight: null })), 'R3-074')).toEqual([]);
    const r = onSkylight(run(model({ ...R3_074_OK, curbHeight: null })), 'R3-074');
    expect(r.map((x) => x.need)).toEqual([SKYLIGHT_NEED.curbHeight]);
  });

  it('asks for the roof slope and the product approval the needs column names', () => {
    expect(onSkylight(run(model({ ...R3_074_OK, roofSlope: null })), 'R3-074').map((x) => x.need)).toEqual([
      SKYLIGHT_NEED.roofSlope,
    ]);
    expect(onSkylight(run(model({ ...R3_074_OK, productApproval: null })), 'R3-074').map((x) => x.need)).toEqual([
      SKYLIGHT_NEED.productApproval,
    ]);
  });

  it('does not run on an Existing skylight', () => {
    expect(onSkylight(run(model({}, 'existing')), 'R3-074')).toEqual([]);
  });
});

describe('EZD-649 EN-058 replacement skylight ratings (AC-EZD-649-3)', () => {
  const ZONE1 = { county: 'Miami-Dade' };
  const ZONE2 = { county: 'Leon' };
  const en058 = (over: Partial<Attributes>, edition: string, project: Values) =>
    onSkylight(run(model(over), edition, project), 'EN-058').map((x) => x.status);

  it('is no longer in the Not checked list', () => {
    for (const edition of [FBC8, FBC9]) expect(notCheckedRuleIds(edition)).not.toContain('EN-058');
  });

  it('8th ed.: zone 1 U-factor 0.80 warns and 0.75 passes; zone 2 0.70 warns and 0.65 passes', () => {
    expect(en058({ uFactor: 0.8, shgc: 0.25 }, FBC8, ZONE1)).toEqual(['fail']);
    expect(en058({ uFactor: 0.75, shgc: 0.25 }, FBC8, ZONE1)).toEqual([]);
    expect(en058({ uFactor: 0.7, shgc: 0.25 }, FBC8, ZONE2)).toEqual(['fail']);
    expect(en058({ uFactor: 0.65, shgc: 0.25 }, FBC8, ZONE2)).toEqual([]);
  });

  it('8th ed.: SHGC 0.30 passes while 0.35 warns (held to 0.25)', () => {
    for (const zone of [ZONE1, ZONE2]) {
      expect(en058({ uFactor: 0.6, shgc: 0.3 }, FBC8, zone)).toEqual([]);
      expect(en058({ uFactor: 0.6, shgc: 0.35 }, FBC8, zone)).toEqual(['fail']);
    }
    const r = onSkylight(run(model({ uFactor: 0.6, shgc: 0.35 }), FBC8, ZONE1), 'EN-058');
    expect(r[0]!.values).toMatchObject({ shgc: 0.35, maxShgc: 0.25 });
  });

  it('9th ed.: in zone 1 or 2, U-factor 0.65 warns and 0.60 passes; SHGC 0.30 warns while 0.28 passes', () => {
    for (const zone of [ZONE1, ZONE2]) {
      expect(en058({ uFactor: 0.65, shgc: 0.25 }, FBC9, zone)).toEqual(['fail']);
      expect(en058({ uFactor: 0.6, shgc: 0.25 }, FBC9, zone)).toEqual([]);
      expect(en058({ uFactor: 0.6, shgc: 0.3 }, FBC9, zone)).toEqual(['fail']);
      expect(en058({ uFactor: 0.6, shgc: 0.28 }, FBC9, zone)).toEqual([]);
    }
  });

  it('asks for the U-factor and SHGC, and for the county on the anchor room', () => {
    const need = (over: Partial<Attributes>, project: Values) =>
      of(run(model(over), FBC9, project), 'EN-058').map((x) => [x.status, x.need]);
    expect(need({}, ZONE1)).toEqual([['cannot_check', SKYLIGHT_NEED.uFactor]]);
    expect(need({ uFactor: 0.5 }, ZONE1)).toEqual([['cannot_check', SKYLIGHT_NEED.shgc]]);
    expect(need({ uFactor: 0.5, shgc: 0.2 }, {})).toEqual([['cannot_check', 'County']]);
  });
});

describe('EZD-649 rules widened to skylights (Settled "Skylight wind and debris widening", "RC-071")', () => {
  const SITE = { vult: 170, exposure_category: 'c', mean_roof_height: 15 };

  it('R3-002 asks the site values, then the rating and approval, then names the required pressure', () => {
    const need = (over: Partial<Attributes>, project: Values) =>
      of(run(model(over), FBC9, project), 'R3-002').map((x) => x.need);
    expect(need({}, {})).toEqual(['Ultimate design wind speed (Vult)']);
    expect(need({}, SITE)).toEqual([SKYLIGHT_NEED.designPressure]);
    expect(need({ designPressure: 60 }, SITE)).toEqual([SKYLIGHT_NEED.productApproval]);
    expect(need({ designPressure: 60, productApproval: 'FL1' }, SITE)).toEqual([
      SKYLIGHT_NEED.requiredDesignPressure,
    ]);
  });

  it('EB-031 asks the rating and approval, then names the required pressure', () => {
    const need = (over: Partial<Attributes>) =>
      onSkylight(run(model(over), FBC9, { year_built: 1990 }), 'EB-031').map((x) => x.need);
    expect(need({})).toEqual([SKYLIGHT_NEED.designPressure]);
    expect(need({ designPressure: 60, productApproval: 'FL1' })).toEqual([SKYLIGHT_NEED.requiredDesignPressure]);
  });

  it('R3-003 and RC-042: in a wind-borne debris region a not-rated skylight warns and an impact rated one passes', () => {
    for (const id of ['R3-003', 'RC-042']) {
      expect(onSkylight(run(model(), FBC9, { wind_borne_debris: true }), id).map((x) => x.status), id).toEqual([
        'fail',
      ]);
      expect(onSkylight(run(model({ impactRating: 'impact_rated' }), FBC9, { wind_borne_debris: true }), id)).toEqual(
        [],
      );
    }
  });

  it('EN-006 asks for the skylight U-factor and SHGC and passes with both', () => {
    expect(onSkylight(run(model(), FBC9), 'EN-006').map((x) => x.need)).toEqual([SKYLIGHT_NEED.uFactor]);
    expect(onSkylight(run(model({ uFactor: 0.5, shgc: 0.25 })), 'EN-006')).toEqual([]);
  });

  it('RC-071: a skylight wider than 22 1/2 in. between trusses warns and 22 1/2 in. passes', () => {
    expect(onSkylight(run(model({ width: 22.5 })), 'RC-071')).toEqual([]);
    expect(onSkylight(run(model({ width: 30, depth: 46.5 })), 'RC-071').map((x) => x.status)).toEqual(['fail']);
  });

  it('RC-082: a New skylight brings the roof flashing reminder', () => {
    expect(of(run(model()), 'RC-082').map((x) => x.status)).toEqual(['reminder']);
    expect(of(run(house()), 'RC-082')).toEqual([]);
  });
});
