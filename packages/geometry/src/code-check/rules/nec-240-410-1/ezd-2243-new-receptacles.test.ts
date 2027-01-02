// EZD-2243 AC-EZD-2243-1, AC-EZD-2243-2: the dedicated receptacle an appliance creates and the floor receptacle, read by the
// receptacle Reminders of NEC 240-410 (1 of 4) (vault/spec/code-rules.json): NE3-032 "replacing ungrounded receptacles"
// and NE3-036 "receptacles in metal boxes" apply to any receptacle. Never from running the code.
import { describe, expect, it } from 'vitest';
import { createRuleRegistry, runCodeCheck } from '../../engine';
import { necRuleSets240410Part1 } from './index';
import { FBC8, FBC9, circuit, dedicated, floor, uid } from '../nec-240-410-3/ezd-2243-builders';
import type { ModelObject } from '../../../schema';

const registry = createRuleRegistry(necRuleSets240410Part1([FBC8, FBC9]));
const run = (objects: ModelObject[]) => runCodeCheck({ model: { objects } as never, edition: FBC9, registry, verifiedRuleIds: new Set(), project: {} });
const on = (objects: ModelObject[], id: string) => run(objects).filter((r) => r.ruleId === id);
const C = uid(2);
const D = uid(30);

describe('EZD-2243 NEC 240-410 (1 of 4): receptacle Reminders on dedicated and floor receptacles', () => {
  for (const make of [dedicated, floor]) {
    it(`NE3-032 and NE3-036 appear on a New ${make === dedicated ? 'dedicated' : 'floor'} receptacle`, () => {
      expect(on([make(D, { x: 10, y: 10 }, { code: { replacement: true } })], 'NE3-032')).toMatchObject([{ objectId: D, status: 'reminder' }]);
      expect(on([circuit(C, { code: { wiring_method: 'emt' } }), make(D, { x: 10, y: 10 }, { circuit: C })], 'NE3-036')).toMatchObject([
        { objectId: D, status: 'reminder' },
      ]);
      expect(on([circuit(C, { code: { wiring_method: 'nm_cable' } }), make(D, { x: 10, y: 10 }, { circuit: C })], 'NE3-036')).toEqual([]);
    });
  }
});
