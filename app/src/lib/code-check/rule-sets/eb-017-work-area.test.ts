// EZD-619 (Q-0787; AC-EZD-619-3; vault/build/assumptions/EZD-619.md Settled row 2; catalog EB-017 "Show the work area
// on the drawings"): EB-017 passes (no result) when the check run says the permit set prints the work-area plan (A0.0
// in the set), and stays one Checklist item (a Reminder) when it does not or the run did not say. Room A 120" x 120"
// with a New wall is the work area (EZD-620); with no New or Demo wall there is no work area and no EB-017.
import { createRuleRegistry, runCodeCheck, type ModelObject, type Point } from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { chain, roomObj, uid } from '../../../../../packages/geometry/src/rooms/test-utils/fixtures';
import { CODE_EDITIONS } from '../../code-edition/editions';
import { slot, WORK_AREA_PLAN_PRINTED } from './fbc-existing-building';

const registry = createRuleRegistry(slot.ruleSets(CODE_EDITIONS));
const square: Point[] = [
  { x: 0, y: 0 },
  { x: 120, y: 0 },
  { x: 120, y: 120 },
  { x: 0, y: 120 },
];
const ROOM = uid(100);
const house = (wall1: string): ModelObject[] => [
  ...(chain(1, square, 'right').map((w) => ({
    ...w,
    data: { ...w.data, status: w.id === uid(1) ? wall1 : 'existing' },
  })) as ModelObject[]),
  roomObj(ROOM, square, 'Kitchen') as ModelObject,
];
const eb017 = (objects: ModelObject[], project: Record<string, unknown>) =>
  runCodeCheck({ model: { objects }, edition: 'fbc9_nec2023', registry, verifiedRuleIds: new Set(), project }).filter(
    (r) => r.ruleId === 'EB-017',
  );

describe('EZD-619 EB-017 with the work-area plan (AC-EZD-619-3)', () => {
  it('the check run names the project value', () => {
    expect(WORK_AREA_PLAN_PRINTED).toBe('work_area_plan_printed');
  });

  it('with the block in the set EB-017 passes', () => {
    expect(eb017(house('new'), { [WORK_AREA_PLAN_PRINTED]: true })).toEqual([]);
  });

  it('with A0.0 removed from the set EB-017 is a Checklist item', () => {
    const r = eb017(house('new'), { [WORK_AREA_PLAN_PRINTED]: false });
    expect(r.map((x) => [x.status, x.objectId])).toEqual([['reminder', ROOM]]);
  });

  it('a run that did not read the set is never a pass: EB-017 stays a Checklist item', () => {
    expect(eb017(house('new'), {}).map((x) => x.status)).toEqual(['reminder']);
  });

  it('no work area: no EB-017 either way', () => {
    expect(eb017(house('existing'), { [WORK_AREA_PLAN_PRINTED]: false })).toEqual([]);
  });
});
