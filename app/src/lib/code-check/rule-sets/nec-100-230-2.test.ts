// EZD-631 slot · Code rules: NEC Art. 100-230 (2 of 4): the slot's own test file (EZD-2063, AC-EZD-2063-1). EZD-631 adds the tests of its rules here or in a
// file of its own; no shared test checks what this slot holds. These checks hold whether the slot is empty or filled.
import type { RuleSet } from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { CODE_EDITIONS } from '../../code-edition/editions';
import { NOT_CHECKED } from '../not-checked/nec-100-230-2';
import { slot } from './nec-100-230-2';
import { NOT_CHECKED_IDS as GEOMETRY_NOT_CHECKED } from '@ezdraft/geometry/code-check/rules/nec-100-230-2';
import { checkDetail, detailKey } from '../../../editor/check/CheckResultsPanel';
import { createRuleRegistry, runCodeCheck } from '@ezdraft/geometry';
import { createT } from '../../messages/t';
import { en } from '../../../server/messages/catalogs/en';
import { CODE_RULE_SETS, appRuleRegistry } from '../registry';

const sets = slot.ruleSets(CODE_EDITIONS);
const idsOf = (list: readonly RuleSet[], edition: string) =>
  list.filter((s) => s.edition === edition).flatMap((s) => s.rules.map((r) => r.id));

describe('EZD-631 rule set slot', () => {
  it('is EZD-631\'s, and so is its not-checked list', () => {
    expect(slot.ticket).toBe('EZD-631');
    expect(NOT_CHECKED.ticket).toBe('EZD-631');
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

// EZD-631: the rules themselves are tested in packages/geometry/src/code-check/rules/nec-100-230-2/nec-100-230-2.test.ts.
// Here: the slot's not-checked list is the rules' own, every rule runs in the app's full registry with no clash, and the
// Check panel text the rules use is in the catalog.
describe('EZD-631 NEC Art. 100-230 (2 of 4) in the app', () => {
  it('the not-checked list is NE2-048, 049, 053 and 058, as the rules say', () => {
    expect([...NOT_CHECKED.ruleIds].sort()).toEqual([...GEOMETRY_NOT_CHECKED].sort());
    expect(NOT_CHECKED.ruleIds).toEqual(['NE2-048', 'NE2-049', 'NE2-053', 'NE2-058']);
  });

  it('the app registry holds NE2-048 to NE2-082 (NE2-051 at the 9th Edition only)', () => {
    const reg = appRuleRegistry(CODE_RULE_SETS);
    const range = (edition: string) => reg.ruleIds(edition).filter((id) => /^NE2-0(4[89]|[5-7]\d|8[0-2])$/.test(id));
    expect(range('fbc9_nec2023')).toHaveLength(35);
    expect(range('fbc8_nec2020')).toHaveLength(34);
    expect(range('fbc8_nec2020')).not.toContain('NE2-051');
  });

  it('labels Vehicle bays and gives the Check panel lines the rules need (wording for Josh)', () => {
    expect(en['office.code_object.field.vehicle_bays']).toBe('Vehicle bays');
    for (const id of ['NE2-059', 'NE2-061', 'NE2-074'])
      expect(en[detailKey(id, 'cannot_check', 'Electric point') as keyof typeof en], id).toBe('{object} has no electric point');
    expect(en[detailKey('NE2-072', 'fail') as keyof typeof en]).toBe('Voltage drop {percent}% (advisory; the NEC recommends 3%)');
  });

  it('a dishwasher with no electric point says "Dishwasher has no electric point"', () => {
    const t = createT('en', en) as unknown as Parameters<typeof checkDetail>[0];
    const objects = [
      {
        id: '00000000-0000-4000-8000-000000000600',
        type: 'fixture',
        data: {
          geometry: { center: { x: 0, y: 0 }, axis: { x: 1, y: 0 } },
          status: 'new',
          level: '11111111-1111-4111-8111-111111111111',
          attributes: { kind: 'dishwasher', width: 24, depth: 24 },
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
    const r = results.find((x) => x.ruleId === 'NE2-059');
    expect(r).toMatchObject({ status: 'cannot_check', need: 'Electric point' });
    expect(checkDetail(t, r!, 'Dishwasher')).toBe('Dishwasher has no electric point');
  });
});
