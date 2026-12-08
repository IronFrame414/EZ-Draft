// EZD-2034 (AC-EZD-2034-2, -3; Q-0913; vault/spec/code-check-rules.md "Company rules"): a passing and a failing case for
// each company rule built in the geometry package (C-01 to C-06, C-08, C-10; C-07 and C-09 are in the app slot test),
// and a switched-off rule gives no result. Expected values come from the Warns-when column and 09b's worked voltage drop
// example (20 A breaker, 12 AWG copper, 58 ft, 120 V gives 3.1%), never from running the code.
import { describe, expect, it } from 'vitest';
import { F1, uid } from '../../../rooms/test-utils/fixtures';
import type { ModelObject } from '../../../schema';
import { createRuleRegistry, runCodeCheck, type CheckResult } from '../../engine';
import {
  COMPANY_RULE_IDS,
  COMPANY_RULES,
  COMPANY_RULES_PROJECT_KEY,
  COMPANY_SPARE_SPACES_DEFAULT,
  companyRuleOn,
  type CompanyRuleSettings,
} from './index';

const FBC9 = 'fbc9_nec2023';
type Status = 'new' | 'existing' | 'demo';

const PANEL = uid(900);
const at = { x: 10, y: 10 };

function fixture(id: string, kind: string, extra: Record<string, unknown> = {}, status: Status = 'new'): ModelObject {
  return {
    id,
    type: 'fixture',
    data: {
      geometry: { center: at, axis: { x: 1, y: 0 } },
      status,
      level: F1,
      attributes: { kind, width: 30, depth: 24, ...extra },
    },
  } as ModelObject;
}
function point(id: string, serves: string | null, circuit: string | null, amps = 12): ModelObject {
  return {
    id,
    type: 'utility_point',
    data: {
      geometry: { point: at },
      status: 'new',
      level: F1,
      attributes: { kind: 'electric', volts: 120, amps, servesObjectId: serves, circuit },
    },
  } as ModelObject;
}
function device(id: string, kind: string, circuit: string | null, extra: Record<string, unknown> = {}): ModelObject {
  return {
    id,
    type: 'device',
    data: {
      geometry: { point: at },
      status: 'new',
      level: F1,
      attributes: { kind, ...(circuit === null ? {} : { circuit }), ...extra },
    },
  } as ModelObject;
}
function circuit(
  id: string,
  o: { space?: number; poles?: 1 | 2; status?: Status; wire?: string; runLength?: number } = {},
): ModelObject {
  return {
    id,
    type: 'circuit',
    data: {
      status: o.status ?? 'new',
      level: F1,
      attributes: {
        panel: PANEL,
        space: o.space ?? 1,
        poles: o.poles ?? 1,
        name: `Ckt ${o.space ?? 1}`,
        breaker: 20,
        protection: null,
        dedicated: false,
        load: 0,
        ...(o.wire ? { wire: o.wire } : {}),
        ...(o.runLength ? { runLength: o.runLength } : {}),
      },
    },
  } as ModelObject;
}
function panel(spaces: number | null, status: Status = 'existing'): ModelObject {
  return {
    id: PANEL,
    type: 'panel',
    data: {
      geometry: { point: at },
      status,
      level: F1,
      attributes: { name: 'Panel A', parentPanel: null, serviceSize: 200, mainBreaker: 200, spaces },
    },
  } as ModelObject;
}

const registry = createRuleRegistry([{ code: 'company', edition: FBC9, rules: COMPANY_RULES }]);
function run(objects: ModelObject[], settings?: CompanyRuleSettings): CheckResult[] {
  return runCodeCheck({
    model: { objects },
    edition: FBC9,
    registry,
    verifiedRuleIds: new Set(),
    project: settings === undefined ? {} : { [COMPANY_RULES_PROJECT_KEY]: settings },
  });
}
const of = (results: CheckResult[], id: string) => results.filter((r) => r.ruleId === id);

const C1 = uid(1);
const C2 = uid(2);

describe('EZD-2034 company rules in the geometry package', () => {
  it('are Automatic company rules with no code section or link, ids from the Company rules table', () => {
    expect(COMPANY_RULE_IDS).toEqual(['C-01', 'C-02', 'C-03', 'C-04', 'C-05', 'C-06', 'C-07', 'C-08', 'C-09', 'C-10']);
    expect(COMPANY_RULES.map((r) => r.id)).toEqual(['C-01', 'C-02', 'C-03', 'C-04', 'C-05', 'C-06', 'C-08', 'C-10']);
    for (const r of COMPANY_RULES) {
      expect(r, r.id).toMatchObject({ code: 'company', type: 'automatic', sections: {}, url: null });
    }
  });

  it('a rule is on unless its switch is off (Q-0913: on by default)', () => {
    expect(companyRuleOn({ project: {} }, 'C-01')).toBe(true);
    expect(companyRuleOn({ project: { [COMPANY_RULES_PROJECT_KEY]: { on: { 'C-01': true } } } }, 'C-01')).toBe(true);
    expect(companyRuleOn({ project: { [COMPANY_RULES_PROJECT_KEY]: { on: { 'C-01': false } } } }, 'C-01')).toBe(false);
    expect(companyRuleOn({ project: { [COMPANY_RULES_PROJECT_KEY]: { on: { 'C-01': false } } } }, 'C-02')).toBe(true);
  });
});

describe('AC-EZD-2034-3 C-01 Dedicated refrigerator circuit', () => {
  const fridge = fixture(uid(10), 'refrigerator');
  it('a refrigerator on a circuit with another load warns', () => {
    const r = of(run([circuit(C1), fridge, point(uid(11), fridge.id, C1), device(uid(12), 'receptacle_duplex', C1)]), 'C-01');
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ status: 'fail', severity: 'warning', objectId: fridge.id, code: 'company', section: null });
  });
  it('a refrigerator alone on its circuit does not', () => {
    expect(of(run([circuit(C1), fridge, point(uid(11), fridge.id, C1)]), 'C-01')).toEqual([]);
  });
  it('AC-EZD-2034-2: switched off, the shared circuit gives no warning', () => {
    const objects = [circuit(C1), fridge, point(uid(11), fridge.id, C1), device(uid(12), 'receptacle_duplex', C1)];
    expect(of(run(objects, { on: { 'C-01': false } }), 'C-01')).toEqual([]);
  });
});

describe('AC-EZD-2034-3 C-02 Dedicated microwave circuit', () => {
  for (const mount of ['built_in', 'over_range']) {
    it(`a ${mount} microwave sharing a circuit warns; alone it does not`, () => {
      const mw = fixture(uid(20), 'microwave', { mount });
      const shared = run([circuit(C1), mw, point(uid(21), mw.id, C1), device(uid(22), 'recessed_light', C1)]);
      expect(of(shared, 'C-02').map((r) => [r.objectId, r.status])).toEqual([[mw.id, 'fail']]);
      expect(of(run([circuit(C1), mw, point(uid(21), mw.id, C1)]), 'C-02')).toEqual([]);
    });
  }
  it('a countertop microwave on a shared circuit is not a built-in or over-range one', () => {
    const mw = fixture(uid(20), 'microwave', { mount: 'countertop' });
    expect(of(run([circuit(C1), mw, point(uid(21), mw.id, C1), device(uid(22), 'recessed_light', C1)]), 'C-02')).toEqual([]);
  });
});

describe('AC-EZD-2034-3 C-03 and C-04 dishwasher and disposal', () => {
  const dw = fixture(uid(30), 'dishwasher');
  const gd = fixture(uid(31), 'disposal');
  const together = [circuit(C1), dw, gd, point(uid(32), dw.id, C1), point(uid(33), gd.id, C1)];

  it('sharing only with each other warns when the share setting is off (its default)', () => {
    for (const results of [run(together), run(together, { dwDisposalShared: false })]) {
      expect(of(results, 'C-03').map((r) => r.objectId)).toEqual([dw.id]);
      expect(of(results, 'C-04').map((r) => r.objectId)).toEqual([gd.id]);
    }
  });
  it('sharing only with each other does not warn when the share setting is on', () => {
    const results = run(together, { dwDisposalShared: true });
    expect(of(results, 'C-03')).toEqual([]);
    expect(of(results, 'C-04')).toEqual([]);
  });
  it('with the setting on, any other load on the circuit still warns both', () => {
    const results = run([...together, device(uid(34), 'receptacle_duplex', C1)], { dwDisposalShared: true });
    expect(of(results, 'C-03').map((r) => r.objectId)).toEqual([dw.id]);
    expect(of(results, 'C-04').map((r) => r.objectId)).toEqual([gd.id]);
  });
  it('each alone on its own circuit does not warn', () => {
    const results = run([circuit(C1), circuit(C2, { space: 3 }), dw, gd, point(uid(32), dw.id, C1), point(uid(33), gd.id, C2)]);
    expect(of(results, 'C-03')).toEqual([]);
    expect(of(results, 'C-04')).toEqual([]);
  });
});

describe('AC-EZD-2034-3 C-05 Voltage drop threshold', () => {
  // 09b: 20 A breaker, 12 AWG copper, 58 ft, 120 V: 2 x 12.9 x 16 x 58 / 6,530 = 3.67 V = 3.1%.
  const branch = circuit(C1, { wire: '12', runLength: 58 });
  it('a branch drop over the threshold warns', () => {
    const r = of(run([branch], { voltageDropWarning: 3 }), 'C-05');
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ status: 'fail', objectId: C1, values: { percent: 3.1, threshold: 3 } });
  });
  it('one under the threshold does not', () => {
    expect(of(run([branch], { voltageDropWarning: 3.5 }), 'C-05')).toEqual([]);
  });
  it('the threshold Not set in Defaults asks for it', () => {
    const r = of(run([branch], { voltageDropWarning: null }), 'C-05');
    expect(r.map((x) => [x.status, x.need])).toEqual([['cannot_check', 'Voltage-drop warning']]);
  });
  it('a circuit with no run length has no drop to check', () => {
    expect(of(run([circuit(C1, { wire: '12' })], { voltageDropWarning: 3 }), 'C-05')).toEqual([]);
  });
});

describe('AC-EZD-2034-3 C-06 Panel spaces left', () => {
  // A 6-space panel: one existing 1-pole circuit in space 1, a New 2-pole circuit in spaces 2 and 4: 3 spaces left.
  const objects = (spaces: number) => [
    panel(spaces),
    circuit(C1, { space: 1, status: 'existing' }),
    circuit(C2, { space: 2, poles: 2 }),
  ];
  it('a panel left with fewer spare spaces than the setting warns', () => {
    const r = of(run(objects(6), { spareSpaces: 4 }), 'C-06');
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ status: 'fail', objectId: PANEL, severity: 'warning', values: { left: 3, spare: 4 } });
  });
  it('a panel left with as many as the setting does not', () => {
    expect(of(run(objects(6), { spareSpaces: 3 }), 'C-06')).toEqual([]);
  });
  it('the registry default (2 spare spaces) applies when the run gives none', () => {
    expect(COMPANY_SPARE_SPACES_DEFAULT).toBe(2);
    // 4 spaces: 1 left after the new circuits.
    expect(of(run(objects(4)), 'C-06').map((r) => r.values)).toEqual([{ left: 1, spare: 2 }]);
  });
  it('a panel with no new circuit is not checked', () => {
    expect(of(run([panel(2), circuit(C1, { space: 1, status: 'existing' })], { spareSpaces: 4 }), 'C-06')).toEqual([]);
  });
});

describe('AC-EZD-2034-3 C-08 Device height notes', () => {
  const noted = device(uid(40), 'receptacle_duplex', C1, { heightNote: true });
  it('a height note on while the profile (Defaults Device height notes) says off warns', () => {
    expect(of(run([circuit(C1), noted], { deviceHeightNotes: false }), 'C-08').map((r) => r.objectId)).toEqual([noted.id]);
  });
  it('with the profile on it does not, nor does a device with its note off', () => {
    expect(of(run([circuit(C1), noted], { deviceHeightNotes: true }), 'C-08')).toEqual([]);
    const plain = device(uid(41), 'receptacle_duplex', C1, { heightNote: false });
    expect(of(run([circuit(C1), plain], { deviceHeightNotes: false }), 'C-08')).toEqual([]);
  });
});

describe('AC-EZD-2034-3 C-10 Fixture not on a circuit', () => {
  it('a placed device with no circuit warns; on a circuit it does not', () => {
    const bare = device(uid(50), 'receptacle_duplex', null);
    expect(of(run([bare]), 'C-10').map((r) => [r.objectId, r.status])).toEqual([[bare.id, 'fail']]);
    expect(of(run([circuit(C1), device(uid(51), 'receptacle_duplex', C1)]), 'C-10')).toEqual([]);
  });
  it('a placed appliance whose electric point names no circuit warns; with one it does not', () => {
    const dryer = fixture(uid(52), 'dryer');
    expect(of(run([dryer, point(uid(53), dryer.id, null)]), 'C-10').map((r) => r.objectId)).toEqual([dryer.id]);
    expect(of(run([circuit(C1), dryer, point(uid(53), dryer.id, C1)]), 'C-10')).toEqual([]);
  });
  it('switches and low-voltage devices take no branch circuit of their own', () => {
    expect(of(run([device(uid(54), 'switch_single', null), device(uid(55), 'data', null)]), 'C-10')).toEqual([]);
  });
  it('AC-EZD-2034-2: switched off, it gives no warning', () => {
    expect(of(run([device(uid(50), 'receptacle_duplex', null)], { on: { 'C-10': false } }), 'C-10')).toEqual([]);
  });
});
