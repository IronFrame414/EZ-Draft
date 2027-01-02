// EZD-2243 AC-EZD-2243-1, AC-EZD-2243-2: the company rule C-10 "Fixture not on a circuit" (a New device that takes power with no circuit warns)
// reads the dedicated receptacle an appliance creates and the floor receptacle, which take power as the duplex does.
// Never from running the code.
import { describe, expect, it } from 'vitest';
import type { ModelObject } from '../../../schema';
import { createRuleRegistry, runCodeCheck } from '../../engine';
import { COMPANY_RULES } from './index';
import { FBC9, circuit, dedicated, floor, uid } from '../nec-240-410-3/ezd-2243-builders';

const registry = createRuleRegistry([{ code: 'company', edition: FBC9, rules: COMPANY_RULES }]);
const c10 = (objects: ModelObject[]) =>
  runCodeCheck({ model: { objects }, edition: FBC9, registry, verifiedRuleIds: new Set(), project: {} }).filter((r) => r.ruleId === 'C-10');

describe('EZD-2243 C-10 on dedicated and floor receptacles', () => {
  it('a New dedicated or floor receptacle with no circuit warns; on a circuit it does not', () => {
    for (const make of [dedicated, floor]) {
      expect(c10([make(uid(30), { x: 0, y: 0 })]).map((r) => [r.objectId, r.status])).toEqual([[uid(30), 'fail']]);
      expect(c10([circuit(uid(2)), make(uid(30), { x: 0, y: 0 }, { circuit: uid(2) })])).toEqual([]);
    }
  });
});
