// EZD-660 (Q-0789; phase-57 EZD-660; AC-EZD-660-1 to -3; vault/build/assumptions/EZD-660.md): the pool and spa rules
// NE4-104 to NE4-114 run through the app's own registry, leave the "Not checked by EZ Draft" list, and show their Check
// lines. Expected values come from the catalog check text (vault/spec/code-rules.json): 6 ft to 10 ft (NE4-105), 6 ft
// (NE4-106), 5 ft (NE4-108), GFCI unless listed integral GFCI (NE4-110). Distances are worked by hand.
//
// Room A (0,0)-(200,240). The spa's inside wall: x 60 to 120, y 0 to 60. A device at (90, y) is y - 60 from it.
import {
  formatLength,
  runCodeCheck,
  type CheckResult,
  type ModelObject,
  type Point,
} from '@ezdraft/geometry';
import { NOT_DRAWN, RULE_NEEDS } from '@ezdraft/geometry/code-check';
import { describe, expect, it } from 'vitest';
import { roomObj, uid, F1 } from '../../../../../packages/geometry/src/rooms/test-utils/fixtures';
import { checkDetail } from '../../../editor/check/CheckResultsPanel';
import { en } from '../../../server/messages/catalogs/en';
import { createT } from '../../messages/t';
import { notCheckedRuleIds } from '../not-checked';
import { appRuleRegistry } from '../registry';

const FBC8 = 'fbc8_nec2020';
const FBC9 = 'fbc9_nec2023';
const registry = appRuleRegistry();
const run = (objects: ModelObject[], edition = FBC9): CheckResult[] =>
  runCodeCheck({ model: { objects }, edition, registry, verifiedRuleIds: new Set(), project: {} });
const of = (results: CheckResult[], id: string) => results.filter((r) => r.ruleId === id);
const t = createT('en', en) as unknown as Parameters<typeof checkDetail>[0];

const RING: Point[] = [
  { x: 0, y: 0 },
  { x: 200, y: 0 },
  { x: 200, y: 240 },
  { x: 0, y: 240 },
];
const ROOM = roomObj(uid(10), RING, 'Spa room') as ModelObject;
const SPA = uid(20);
const D1 = uid(30);

function pool(
  kind: 'pool' | 'spa',
  o: { integralGfci?: boolean | null; indoor?: boolean } = {},
): ModelObject {
  return {
    id: kind === 'spa' ? SPA : uid(21),
    type: 'pool',
    data: {
      geometry: {
        boundary: [
          { x: 60, y: 0 },
          { x: 120, y: 0 },
          { x: 120, y: 60 },
          { x: 60, y: 60 },
        ],
      },
      status: 'new',
      level: F1,
      attributes: {
        kind,
        indoor: o.indoor ?? true,
        selfContained: false,
        integralGfci: o.integralGfci === undefined ? true : o.integralGfci,
        rimHeight: null,
      },
    },
  } as ModelObject;
}
const dev = (kind: string, y: number, protection?: 'gfci'): ModelObject =>
  ({
    id: D1,
    type: 'device',
    data: {
      geometry: { point: { x: 90, y } },
      status: 'new',
      level: F1,
      attributes: { kind, ...(protection ? { protection } : {}) },
    },
  }) as ModelObject;

describe('EZD-660 pool and spa rules in the app', () => {
  it('NE4-104 to NE4-114 are no longer listed as not checked, at either edition', () => {
    for (const edition of [FBC8, FBC9])
      for (let n = 104; n <= 114; n++)
        expect(notCheckedRuleIds(edition), `NE4-${n}`).not.toContain(`NE4-${n}`);
  });

  it('AC-1: NE4-105 warns for an indoor spa with no receptacle 6 ft to 10 ft away, and passes with one at 8 ft', () => {
    const [r] = of(run([ROOM, pool('spa')]), 'NE4-105');
    expect(r).toMatchObject({ status: 'fail', objectId: SPA, severity: 'warning' });
    expect(checkDetail(t, r!, 'Spa')).toBe(
      'No receptacle 6 ft to 10 ft from the inside wall of Spa',
    );
    expect(of(run([ROOM, pool('spa'), dev('receptacle_duplex', 156, 'gfci')]), 'NE4-105')).toEqual(
      [],
    );
  });

  it('AC-2: NE4-106 warns at 5 ft and at 8 ft without GFCI, and passes at 8 ft with GFCI', () => {
    const [near] = of(run([ROOM, pool('spa'), dev('receptacle_duplex', 120, 'gfci')]), 'NE4-106');
    expect(near).toMatchObject({
      status: 'fail',
      objectId: D1,
      values: { measured: 60, required: 72 },
    });
    expect(checkDetail(t, near!, 'Receptacle')).toBe(
      t('office.check.measured', {
        measured: formatLength(60, 16),
        required: formatLength(72, 16),
      }),
    );
    expect(of(run([ROOM, pool('spa'), dev('receptacle_duplex', 156)]), 'NE4-106')).toEqual([
      expect.objectContaining({ status: 'fail', values: { measure: 'gfci' } }),
    ]);
    expect(of(run([ROOM, pool('spa'), dev('receptacle_duplex', 156, 'gfci')]), 'NE4-106')).toEqual(
      [],
    );
  });

  it('AC-3: NE4-108 warns for a switch 4 ft away and passes at 5 ft; NE4-111 to 113 come with a pool only', () => {
    expect(of(run([ROOM, pool('spa'), dev('switch_single', 108)]), 'NE4-108')).toEqual([
      expect.objectContaining({
        status: 'fail',
        values: { measure: 'spa_distance', measured: 48, required: 60 },
      }),
    ]);
    expect(of(run([ROOM, pool('spa'), dev('switch_single', 120)]), 'NE4-108')).toEqual([]);
    const withPool = run([ROOM, pool('pool', { indoor: false })]);
    const without = run([ROOM, pool('spa')]);
    for (const id of ['NE4-111', 'NE4-112', 'NE4-113']) {
      expect(of(withPool, id), id).toEqual([expect.objectContaining({ status: 'reminder' })]);
      expect(of(without, id), id).toEqual([]);
    }
  });

  it('NE4-110 reads the spa’s own Listed integral GFCI, and names it when not set', () => {
    expect(RULE_NEEDS['NE4-110']).not.toBe(NOT_DRAWN);
    expect(RULE_NEEDS['NE4-110']).toEqual(['spa_integral_gfci']);
    const [r] = of(run([pool('spa', { integralGfci: null })]), 'NE4-110');
    expect(r).toMatchObject({
      status: 'cannot_check',
      need: 'Listed integral GFCI',
      type: 'needs_data',
    });
    expect(checkDetail(t, r!, 'Spa')).toBe('Listed integral GFCI not set in Spa');
    expect(en['office.check_detail.ne4_110.fail']).toBe(
      'The outlet supplying {object} needs GFCI protection',
    );
  });
});
