// EZD-632 slot · Code rules: NEC Art. 100-230 (3 of 4): the slot's own test file (EZD-2063, AC-EZD-2063-1). EZD-632 adds the tests of its rules here or in a
// file of its own; no shared test checks what this slot holds. These checks hold whether the slot is empty or filled.
import type { RuleSet } from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { CODE_EDITIONS } from '../../code-edition/editions';
import { NOT_CHECKED } from '../not-checked/nec-100-230-3';
import { slot } from './nec-100-230-3';
import { NOT_CHECKED_IDS as GEOMETRY_NOT_CHECKED } from '@ezdraft/geometry/code-check/rules/nec-100-230-3';
import { checkDetail, detailKey } from '../../../editor/check/CheckResultsPanel';
import { createRuleRegistry, runCodeCheck } from '@ezdraft/geometry';
import { createT } from '../../messages/t';
import { en } from '../../../server/messages/catalogs/en';
import { CODE_RULE_SETS, appRuleRegistry } from '../registry';

const sets = slot.ruleSets(CODE_EDITIONS);
const idsOf = (list: readonly RuleSet[], edition: string) =>
  list.filter((s) => s.edition === edition).flatMap((s) => s.rules.map((r) => r.id));

describe('EZD-632 rule set slot', () => {
  it('is EZD-632\'s, and so is its not-checked list', () => {
    expect(slot.ticket).toBe('EZD-632');
    expect(NOT_CHECKED.ticket).toBe('EZD-632');
  });

  it('gives sets only for the editions asked, each rule under its set\'s code and each rule id once per edition', () => {
    for (const set of sets) {
      expect(CODE_EDITIONS).toContain(set.edition);
      for (const rule of set.rules) expect(rule.code, rule.id).toBe(set.code);
    }
    for (const edition of CODE_EDITIONS) {
      const ids = idsOf(sets, edition);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it('every not-checked id is one of its own rules, for each edition it is listed for', () => {
    const ninthOnly = new Set(NOT_CHECKED.ninthEditionOnly ?? []);
    for (const edition of CODE_EDITIONS) {
      const ids = new Set(idsOf(sets, edition));
      const listed = NOT_CHECKED.ruleIds.filter((id) => edition === 'fbc9_nec2023' || !ninthOnly.has(id));
      expect(listed.filter((id) => !ids.has(id))).toEqual([]);
    }
  });
});

// EZD-632: the rules themselves are tested in packages/geometry/src/code-check/rules/nec-100-230-3/nec-100-230-3.test.ts.
// Here: the slot's not-checked list is the rules' own, every rule runs in the app's full registry with no clash, and the
// Check panel line the rules use is in the catalog.
describe('EZD-632 NEC Art. 100-230 (3 of 4) in the app', () => {
  // EZD-670 (Q-0791): NE2-108 and NE2-115 run on Porch or lanai and Foyer rooms, so they leave the list.
  it('the not-checked list is NE2-107, 112 and 113, as the rules say', () => {
    expect([...NOT_CHECKED.ruleIds].sort()).toEqual([...GEOMETRY_NOT_CHECKED].sort());
    expect(NOT_CHECKED.ruleIds).toEqual(['NE2-107', 'NE2-112', 'NE2-113']);
  });

  it('the app registry holds NE2-083 to NE2-116 (NE2-083 at the 9th Edition only)', () => {
    const reg = appRuleRegistry(CODE_RULE_SETS);
    const range = (edition: string) => reg.ruleIds(edition).filter((id) => /^NE2-(08[3-9]|09\d|10\d|11[0-6])$/.test(id));
    expect(range('fbc9_nec2023')).toHaveLength(34);
    expect(range('fbc8_nec2020')).toHaveLength(33);
    expect(range('fbc8_nec2020')).not.toContain('NE2-083');
  });

  it('an island with no receptacle at the 9th Edition reads "Provide for a future receptacle at the island" (wording row)', () => {
    expect(en[detailKey('NE2-103', 'reminder') as keyof typeof en]).toBe('Provide for a future receptacle at the island');
    const t = createT('en', en) as unknown as Parameters<typeof checkDetail>[0];
    const level = '11111111-1111-4111-8111-111111111111';
    const pt = (x: number, y: number) => ({ x, y });
    const objects = [
      {
        id: '00000000-0000-4000-8000-000000000300',
        type: 'room',
        data: {
          geometry: { boundary: [pt(0, 0), pt(240, 0), pt(240, 120), pt(0, 120)] },
          status: 'new',
          level,
          attributes: { name: 'Kitchen', floorLevel: 0, photos: [], roomType: 'kitchen', floorFinish: '', ceilingType: null, ceiling: null },
          closureOverride: null,
        },
      },
      {
        id: '00000000-0000-4000-8000-000000000650',
        type: 'countertop_piece',
        data: {
          geometry: { outline: [pt(100, 30), pt(140, 30), pt(140, 66), pt(100, 66)] },
          status: 'new',
          level,
          attributes: {
            label: 'A',
            name: '',
            materialItemId: null,
            thickness: 1.5,
            edges: [0, 1, 2, 3].map(() => ({ kind: 'exposed', overhang: 1.5, backsplashHeight: null, profileId: null })),
          },
        },
      },
    ];
    const results = runCodeCheck({
      model: { objects } as never,
      edition: 'fbc9_nec2023',
      registry: createRuleRegistry(slot.ruleSets(['fbc9_nec2023'])),
      verifiedRuleIds: new Set(),
      project: {},
    });
    const r = results.find((x) => x.ruleId === 'NE2-103');
    expect(r).toMatchObject({ status: 'reminder' });
    expect(checkDetail(t, r!, 'Countertop A')).toBe('Provide for a future receptacle at the island');
    // At the 8th Edition the same island warns under NE2-100 (it needs a receptacle) instead.
    const eighth = runCodeCheck({
      model: { objects } as never,
      edition: 'fbc8_nec2020',
      registry: createRuleRegistry(slot.ruleSets(['fbc8_nec2020'])),
      verifiedRuleIds: new Set(),
      project: {},
    });
    expect(eighth.filter((x) => x.ruleId === 'NE2-100' || x.ruleId === 'NE2-103').map((x) => [x.ruleId, x.status])).toEqual([['NE2-100', 'fail']]);
  });
});
