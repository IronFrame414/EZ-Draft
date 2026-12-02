// EZD-627 (AC-EZD-627-4 "A test fails if any catalog id in the range has no registered rule"; Settled row 1, the
// catalog result is listed over EZD-228's): the plumbing rules P-001 to P-052 are in the app's rule registry for both
// editions, so the Check run lists them; a toilet 14 1/2" from a side wall (P-025: 15", catalog check text) is listed
// once, as P-025, with the Defaults values the Check run passes.
import { describe, expect, it } from 'vitest';
import { runCodeCheck, type ModelObject } from '@ezdraft/geometry';
import { BATH_CLEARANCE_RULE_IDS } from '@ezdraft/geometry/checks';
import { chain, roomObj, uid, F1 } from '../../../../packages/geometry/src/rooms/test-utils/fixtures';
import { CODE_EDITIONS } from '../code-edition/editions';
import { codeCheckDefaults } from '../defaults/check-values';
import { appRuleRegistry } from './registry';

const IDS = Array.from({ length: 52 }, (_, i) => `P-${String(i + 1).padStart(3, '0')}`);
const TOILET = uid(901);
const BOX = [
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

describe('EZD-627 plumbing rules in the app registry', () => {
  it('P-001 to P-052 are registered for every edition', () => {
    for (const edition of CODE_EDITIONS) expect(appRuleRegistry().ruleIds(edition)).toEqual(expect.arrayContaining(IDS));
  });

  it('a toilet 14 1/2" from the side wall is listed as P-025, not also as the company side clearance', () => {
    const results = runCodeCheck({
      model: { objects: [...chain(1, BOX, 'right'), roomObj(uid(900), BOX, 'Bath 2'), toilet(14.5)] },
      edition: 'fbc9_nec2023',
      registry: appRuleRegistry(),
      verifiedRuleIds: new Set(),
      project: codeCheckDefaults({}),
    }).filter((r) => r.objectId === TOILET && r.status === 'fail');
    expect(results.map((r) => r.ruleId)).toContain('P-025');
    expect(results.map((r) => r.ruleId)).not.toContain(BATH_CLEARANCE_RULE_IDS.side);
  });
});
