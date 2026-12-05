// EZD-650 (AC-EZD-650-2, -3; Q-0789; phase-57 EZD-650 "Turns on R3-004, R3-078, RC-040; widens R3-002 to garage doors";
// vault/build/assumptions/EZD-650.md): the garage door code rules. Expected outcomes come from each rule's catalog check
// text (vault/spec/code-rules.json), the acceptance criteria and the Settled rows. Runs the app's full rule registry,
// asserting only on this ticket's rule ids.
import { runCodeCheck, type CheckResult, type ModelObject, type Point } from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { chain, roomObj, uid, F1 } from '../../../../packages/geometry/src/rooms/test-utils/fixtures';
import { GARAGE_DOOR_NEED } from './garage-door-rules';
import { notCheckedRuleIds } from './not-checked';
import { appRuleRegistry } from './registry';

const FBC8 = 'fbc8_nec2020';
const FBC9 = 'fbc9_nec2023';
const registry = appRuleRegistry();
type Values = Record<string, unknown>;
type Opening = Extract<ModelObject, { type: 'opening' }>;
type Attributes = Opening['data']['attributes'];

function run(objects: ModelObject[], project: Values = {}, edition = FBC9): CheckResult[] {
  return runCodeCheck({ model: { objects }, edition, registry, verifiedRuleIds: new Set(), project });
}
const GD = uid(650);
const on = (results: CheckResult[], id: string) => results.filter((r) => r.ruleId === id && r.objectId === GD);
const shown = (results: CheckResult[], id: string) => on(results, id).map((r) => [r.status, r.need ?? null]);

const RING: Point[] = [
  { x: 0, y: 0 },
  { x: 240, y: 0 },
  { x: 240, y: 240 },
  { x: 0, y: 240 },
];
function house(): ModelObject[] {
  const r = roomObj(uid(100), RING, 'Garage', F1);
  const room = {
    ...r,
    data: { ...r.data, status: 'existing', attributes: { ...r.data.attributes, roomType: 'garage' } },
  } as ModelObject;
  const walls = chain(1, RING, 'right', F1).map((w) => ({ ...w, data: { ...w.data, status: 'existing' } }) as ModelObject);
  return [...walls, room];
}

// A 16 ft garage door in wall 1 (an outside wall of the garage).
function garageDoor(over: Partial<Attributes> = {}, status: 'new' | 'existing' = 'new', code?: Values): ModelObject {
  const o = {
    id: GD,
    type: 'opening',
    data: {
      geometry: { center: { x: 120, y: 0 }, hostWallId: uid(1), axis: null },
      status,
      level: F1,
      attributes: {
        kind: 'garage_door',
        width: 192,
        height: 84,
        roughOpening: { width: 192, height: 84 },
        sillHeight: 0,
        swing: null,
        hand: null,
        impactRating: 'not_rated',
        shutterType: null,
        roughOpeningMode: 'auto',
        ...over,
      },
      ...(code === undefined ? {} : { code }),
    },
  };
  return o as unknown as ModelObject;
}
const model = (over: Partial<Attributes> = {}, status: 'new' | 'existing' = 'new', code?: Values) => [
  ...house(),
  garageDoor(over, status, code),
];
const WBD = { wind_borne_debris: true };

describe('EZD-650 the garage door rules leave the Not checked list', () => {
  it('R3-004, R3-078 and RC-040 are not named in either edition', () => {
    for (const edition of [FBC8, FBC9]) {
      const ids = notCheckedRuleIds(edition);
      for (const id of ['R3-004', 'R3-078', 'RC-040']) expect(ids, `${edition} ${id}`).not.toContain(id);
    }
  });
});

describe('EZD-650 R3-004 garage door glazing protection (AC-EZD-650-2)', () => {
  it('a glazed garage door with impact rating Not rated in a wind-borne debris region warns', () => {
    for (const edition of [FBC8, FBC9]) {
      const r = on(run(model({ glazed: true, impactRating: 'not_rated' }), WBD, edition), 'R3-004');
      expect(r.map((x) => [x.status, x.severity])).toEqual([['fail', 'warning']]);
    }
  });

  it('one that is impact rated passes, as does one with a shutter', () => {
    expect(on(run(model({ glazed: true, impactRating: 'impact_rated' }), WBD), 'R3-004')).toEqual([]);
    expect(on(run(model({ glazed: true, impactRating: 'shutter', shutterType: 'roll_down' }), WBD), 'R3-004')).toEqual([]);
  });

  it('a garage door with no glazing passes; glazed not set is cannot-check naming Glazed', () => {
    expect(on(run(model({ glazed: false }), WBD), 'R3-004')).toEqual([]);
    expect(shown(run(model(), WBD), 'R3-004')).toEqual([['cannot_check', 'Glazed']]);
    expect(GARAGE_DOOR_NEED.glazed).toBe('Glazed');
  });

  it('outside a wind-borne debris region (and not in the HVHZ) it passes; an Existing garage door is not checked', () => {
    expect(on(run(model({ glazed: true }), { wind_borne_debris: false, hvhz: false }), 'R3-004')).toEqual([]);
    expect(on(run(model({ glazed: true }, 'existing'), WBD), 'R3-004')).toEqual([]);
  });

  it('the region not set is asked for once, on the room, not on the door', () => {
    const r = run(model({ glazed: true }));
    expect(on(r, 'R3-004')).toEqual([]);
    expect(r.filter((x) => x.ruleId === 'R3-004').map((x) => [x.status, x.need, x.objectId])).toEqual([
      ['cannot_check', 'Wind-borne debris region', uid(100)],
    ]);
  });

  it('RC-042 leaves the garage door to R3-004, so a glazed, not rated garage door warns once', () => {
    const r = run(model({ glazed: true }), WBD);
    expect(on(r, 'RC-042')).toEqual([]);
    expect(on(r, 'R3-003')).toEqual([]);
  });
});

describe('EZD-650 RC-040 garage door rating (AC-EZD-650-3)', () => {
  it('a New garage door with no design pressure is cannot-check, naming the design pressure rating and product approval number', () => {
    for (const edition of [FBC8, FBC9]) {
      expect(shown(run(model(), {}, edition), 'RC-040')).toEqual([
        ['cannot_check', 'Design pressure and product approval number'],
      ]);
    }
    expect(shown(run(model({ productApproval: 'FL 12345' })), 'RC-040')).toEqual([['cannot_check', 'Design pressure']]);
  });

  it('with the design pressure but no approval it names the approval; with both it passes', () => {
    expect(shown(run(model({ designPressure: 40 })), 'RC-040')).toEqual([['cannot_check', 'Product approval number']]);
    expect(on(run(model({ designPressure: 40, productApproval: 'FL 12345' })), 'RC-040')).toEqual([]);
  });

  it('an Existing garage door is not checked', () => {
    expect(on(run(model({}, 'existing')), 'RC-040')).toEqual([]);
  });
});

describe('EZD-650 R3-078 garage door opener (AC-EZD-650-3)', () => {
  const reminders = (r: CheckResult[]) => on(r, 'R3-078').filter((x) => x.status === 'reminder');
  it('appears for a New garage door with an opener and not without one', () => {
    for (const edition of [FBC8, FBC9]) {
      expect(reminders(run(model({ opener: true }), {}, edition))).toHaveLength(1);
      expect(reminders(run(model({ opener: false }), {}, edition))).toHaveLength(0);
      expect(reminders(run(model(), {}, edition))).toHaveLength(0);
    }
  });
  it('does not appear for an Existing garage door with an opener', () => {
    expect(reminders(run(model({ opener: true }, 'existing')))).toHaveLength(0);
  });
});

describe('EZD-650 R3-002 and EB-031 read the garage door’s own rating and approval', () => {
  const SITE = { vult: 170, exposure_category: 'c', mean_roof_height: 15 };
  const CODE = { wall_zone: 'zone_4', required_design_pressure: 45 };
  it('R3-002: a design pressure below the required pressure warns; equal, with an approval, passes', () => {
    expect(on(run(model({ designPressure: 40 }, 'new', CODE), SITE), 'R3-002')).toEqual([
      expect.objectContaining({ status: 'fail', values: { ratingPsf: 40, requiredPsf: 45 } }),
    ]);
    expect(on(run(model({ designPressure: 45, productApproval: 'FL 12345' }, 'new', CODE), SITE), 'R3-002')).toEqual([]);
  });

  it('R3-002: the design pressure and approval not set are named in the garage door’s own words', () => {
    expect(shown(run(model({}, 'new', CODE), SITE), 'R3-002')).toEqual([['cannot_check', 'Design pressure']]);
    expect(shown(run(model({ designPressure: 45 }, 'new', CODE), SITE), 'R3-002')).toEqual([
      ['cannot_check', 'Product approval number'],
    ]);
  });

  it('EB-031: a New exterior garage door is checked for wind load from its own values', () => {
    expect(on(run(model({ designPressure: 40 }, 'new', CODE)), 'EB-031')).toEqual([
      expect.objectContaining({ status: 'fail', values: { ratingPsf: 40, requiredPsf: 45 } }),
    ]);
    expect(shown(run(model({ designPressure: 45 }, 'new', CODE)), 'EB-031')).toEqual([
      ['cannot_check', 'Product approval number'],
    ]);
    expect(on(run(model({ designPressure: 45, productApproval: 'FL 12345' }, 'new', CODE)), 'EB-031')).toEqual([]);
  });
});

describe('EZD-650 a garage door with every value it has set gives no warning and asks for nothing', () => {
  it('in both editions, only Reminders are on it: no window or door rule asks it for a value it has no field for', () => {
    const site = { vult: 170, exposure_category: 'c', mean_roof_height: 15, wind_borne_debris: true, county: 'miami_dade' };
    const full: Partial<Attributes> = {
      glazed: true,
      impactRating: 'impact_rated',
      designPressure: 50,
      productApproval: 'FL 12345',
      opener: true,
    };
    for (const edition of [FBC8, FBC9]) {
      const r = run(model(full, 'new', { wall_zone: 'zone_4', required_design_pressure: 45 }), site, edition).filter(
        (x) => x.objectId === GD,
      );
      expect(r.filter((x) => x.status !== 'reminder').map((x) => [x.ruleId, x.status, x.need]), edition).toEqual([]);
      expect(r.map((x) => x.ruleId), edition).toContain('R3-078');
      // RC-036 to RC-038 (windows and doors, R609.2 and R609.3) leave the garage door to RC-040 (R609.4).
      for (const id of ['RC-036', 'RC-037', 'RC-038']) expect(r.map((x) => x.ruleId), id).not.toContain(id);
    }
  });
});
