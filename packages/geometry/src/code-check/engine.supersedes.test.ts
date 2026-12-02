// EZD-627 (assumptions EZD-228 "Double results with R3-061 and P-035 on one fixture": "When a registered catalog rule
// fails for the same fixture and measure in the same run, only the catalog result is listed. EZD-228 alone covers the
// band between the code minimum and a raised Defaults value"; EZD-627 Settled row 1): a failing catalog rule replaces
// the company rule it names on the same object; a passing one replaces nothing. Values: P-025's 15" side clearance
// (catalog check text) and EZD-228's Defaults (15" by default, raised to 18" here).
import { describe, expect, it } from 'vitest';
import {
  BATH_CLEARANCE_CODE_MINIMUMS,
  BATH_CLEARANCE_RULE_IDS as BC,
  BATH_CLEARANCES_PROJECT_KEY,
  bathClearanceRuleSets,
} from '../checks/bath-clearance';
import { chain, roomObj, uid, F1 } from '../rooms/test-utils/fixtures';
import type { ModelObject, Point } from '../schema';
import { createRuleRegistry, runCodeCheck, type CodeRule } from './engine';
import { plumbingRuleSets1 } from './rules/plumbing-1';

const FBC9 = 'fbc9_nec2023';
const TOILET = uid(901);
const SHOWER = uid(902);
const BOX: Point[] = [
  { x: 0, y: 0 },
  { x: 60, y: 0 },
  { x: 60, y: 96 },
  { x: 0, y: 96 },
];
const toilet = (x: number): ModelObject =>
  ({
    id: TOILET,
    type: 'fixture',
    data: { geometry: { center: { x, y: 82 }, axis: { x: 1, y: 0 } }, status: 'new', level: F1, attributes: { kind: 'toilet', width: 20, depth: 28 } },
  }) as ModelObject;
const prefab = (w: number, d: number): ModelObject =>
  ({
    id: SHOWER,
    type: 'fixture',
    data: { geometry: { center: { x: 200, y: 200 }, axis: { x: 1, y: 0 } }, status: 'new', level: F1, attributes: { kind: 'shower_prefab', width: w, depth: d } },
  }) as ModelObject;

const run = (objects: ModelObject[], defaults: Record<string, number> = BATH_CLEARANCE_CODE_MINIMUMS) =>
  runCodeCheck({
    model: { objects: [...chain(1, BOX), roomObj(uid(900), BOX, 'Bath 2'), ...objects] },
    edition: FBC9,
    registry: createRuleRegistry([...bathClearanceRuleSets([FBC9]), ...plumbingRuleSets1([FBC9])]),
    verifiedRuleIds: new Set(),
    project: { [BATH_CLEARANCES_PROJECT_KEY]: defaults },
  }).filter((r) => r.objectId === TOILET || r.objectId === SHOWER);

const ids = (rs: { ruleId: string; status: string }[]) => rs.filter((r) => r.status !== 'reminder').map((r) => r.ruleId).sort();

describe('EZD-627 a failing catalog rule replaces the company rule on the same object', () => {
  it('toilet 14 1/2" from the side: P-025 is listed, BC-001 is not', () => {
    const rs = ids(run([toilet(14.5)]));
    expect(rs).toContain('P-025');
    expect(rs).not.toContain(BC.side);
  });

  it('Defaults raised to 18" and the toilet at 16": P-025 passes, so BC-001 still warns', () => {
    const rs = ids(run([toilet(16)], { ...BATH_CLEARANCE_CODE_MINIMUMS, side: 18 }));
    expect(rs).toContain(BC.side);
    expect(rs).not.toContain('P-025');
  });

  it('P-025 failing on its side measure leaves BC-002 (center to center) alone', () => {
    // Toilet at 14 1/2" and a lavatory 29" from its centerline: P-025 reports the side first, so BC-001 is dropped
    // and BC-002 (30" center to center, catalog and Defaults) is still listed.
    const lav = {
      id: uid(903),
      type: 'fixture',
      data: { geometry: { center: { x: 43.5, y: 86 }, axis: { x: 1, y: 0 } }, status: 'new', level: F1, attributes: { kind: 'lavatory', width: 20, depth: 20 } },
    } as ModelObject;
    const rs = run([toilet(14.5), lav]).filter((r) => r.objectId === TOILET);
    expect(ids(rs)).not.toContain(BC.side);
    expect(ids(rs)).toContain(BC.centerToCenter);
    expect(rs.find((r) => r.ruleId === 'P-025')?.values).toMatchObject({ measure: 'side' });
  });

  it('a 29" x 32" shower: P-035 is listed, BC-004 is not; with 30" x 30" neither', () => {
    expect(ids(run([prefab(29, 32)]))).toEqual(expect.arrayContaining(['P-035']));
    expect(ids(run([prefab(29, 32)]))).not.toContain(BC.showerSize);
    expect(ids(run([prefab(30, 30)]))).not.toContain('P-035');
    expect(ids(run([prefab(30, 30)]))).not.toContain(BC.showerSize);
  });

  it('a measure that does not match replaces nothing', () => {
    const company: CodeRule = { id: 'X-1', code: 'company', type: 'automatic', trigger: 'new_work', sections: {}, url: null, appliesTo: ['fixture'], test: () => ({ status: 'fail' }) };
    const catalog: CodeRule = {
      id: 'X-2',
      code: 'FBC-R',
      type: 'automatic',
      trigger: 'new_work',
      sections: {},
      url: null,
      appliesTo: ['fixture'],
      test: () => ({ status: 'fail', values: { measure: 'front' } }),
      replaces: [{ ruleId: 'X-1', measure: 'side' }],
    };
    const registry = createRuleRegistry([
      { code: 'company', edition: FBC9, rules: [company] },
      { code: 'FBC-R', edition: FBC9, rules: [catalog] },
    ]);
    const out = runCodeCheck({ model: { objects: [toilet(30)] }, edition: FBC9, registry, verifiedRuleIds: new Set() });
    expect(out.map((r) => r.ruleId).sort()).toEqual(['X-1', 'X-2']);
    const any = createRuleRegistry([
      { code: 'company', edition: FBC9, rules: [company] },
      { code: 'FBC-R', edition: FBC9, rules: [{ ...catalog, replaces: [{ ruleId: 'X-1' }] }] },
    ]);
    expect(runCodeCheck({ model: { objects: [toilet(30)] }, edition: FBC9, registry: any, verifiedRuleIds: new Set() }).map((r) => r.ruleId)).toEqual(['X-2']);
  });
});
