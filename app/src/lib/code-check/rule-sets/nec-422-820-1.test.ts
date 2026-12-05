// EZD-638 slot · Code rules: NEC Art. 422-820 (1 of 2): the slot's own test file (EZD-2063, AC-EZD-2063-1). EZD-638 adds the tests of its rules here or in a
// file of its own; no shared test checks what this slot holds. These checks hold whether the slot is empty or filled.
import type { RuleSet } from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { CODE_EDITIONS } from '../../code-edition/editions';
import { NOT_CHECKED } from '../not-checked/nec-422-820-1';
import { slot } from './nec-422-820-1';
import { NOT_CHECKED_IDS as GEOMETRY_NOT_CHECKED } from '@ezdraft/geometry/code-check/rules/nec-422-820-1';
import { checkDetail, detailKey } from '../../../editor/check/CheckResultsPanel';
import { createRuleRegistry, runCodeCheck, type CheckResult } from '@ezdraft/geometry';
import { createT } from '../../messages/t';
import { en } from '../../../server/messages/catalogs/en';
import { CODE_RULE_SETS, appRuleRegistry } from '../registry';

const sets = slot.ruleSets(CODE_EDITIONS);
const idsOf = (list: readonly RuleSet[], edition: string) =>
  list.filter((s) => s.edition === edition).flatMap((s) => s.rules.map((r) => r.id));

describe('EZD-638 rule set slot', () => {
  it('is EZD-638\'s, and so is its not-checked list', () => {
    expect(slot.ticket).toBe('EZD-638');
    expect(NOT_CHECKED.ticket).toBe('EZD-638');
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

// EZD-638: the rules themselves are tested in packages/geometry/src/code-check/rules/nec-422-820-1/nec-422-820-1.test.ts.
// Here: the slot's not-checked list is the rules' own, every rule runs in the app's full registry with no clash, and the
// Check panel lines the rules use are in the catalog.
describe('EZD-638 NEC Art. 422-820 (1 of 2) in the app', () => {
  it('the not-checked list is the rules\' own, with NE4-055 at the 9th Edition only', () => {
    expect([...NOT_CHECKED.ruleIds].sort()).toEqual([...GEOMETRY_NOT_CHECKED].sort());
    expect(NOT_CHECKED.ninthEditionOnly).toEqual(['NE4-055']);
  });

  it('the app registry holds NE4-007 to NE4-062 (NE4-030, 055 and 062 at the 9th Edition only)', () => {
    const reg = appRuleRegistry(CODE_RULE_SETS);
    const range = (edition: string) =>
      reg.ruleIds(edition).filter((id) => /^NE4-\d{3}$/.test(id) && Number(id.slice(4)) >= 7 && Number(id.slice(4)) <= 62);
    expect(range('fbc9_nec2023')).toHaveLength(56);
    expect(range('fbc8_nec2020')).toHaveLength(53);
    for (const id of ['NE4-030', 'NE4-055', 'NE4-062']) expect(range('fbc8_nec2020')).not.toContain(id);
  });

  const t = createT('en', en) as unknown as Parameters<typeof checkDetail>[0];
  const F1 = '11111111-1111-4111-8111-111111111111';
  const run = (objects: unknown[]) =>
    runCodeCheck({
      model: { objects } as never,
      edition: 'fbc9_nec2023',
      registry: createRuleRegistry(slot.ruleSets(['fbc9_nec2023'])),
      verifiedRuleIds: new Set(),
      project: {},
    });

  it('an air handler with no electric point reads "Air handler has no electric point" (NE4-020, 048 and 061 alike)', () => {
    const results = run([
      {
        id: '00000000-0000-4000-8000-000000000500',
        type: 'hvac',
        data: {
          geometry: { center: { x: 300, y: 0 }, axis: { x: 1, y: 0 } },
          status: 'new',
          level: F1,
          attributes: { kind: 'air_handler', width: 24, depth: 24 },
          code: { mca: 25, mocp: 40, disconnect_method: 'in_sight_panel' },
        },
      },
    ]);
    for (const id of ['NE4-020', 'NE4-048', 'NE4-061']) {
      const r = results.find((x) => x.ruleId === id && x.status === 'cannot_check');
      expect(r?.need, id).toBe('Electric point');
      expect(checkDetail(t, r!, 'Air handler'), id).toBe('Air handler has no electric point');
    }
  });

  it('every rule that reads an electric point has the line, and the in-sight disconnects name an unplaced panel', () => {
    for (const id of ['NE4-011', 'NE4-014', 'NE4-015', 'NE4-016', 'NE4-018', 'NE4-020', 'NE4-021', 'NE4-037', 'NE4-038', 'NE4-043', 'NE4-048', 'NE4-061'])
      expect(en[detailKey(id, 'cannot_check', 'Electric point') as keyof typeof en], id).toBe('{object} has no electric point');
    for (const id of ['NE4-037', 'NE4-038', 'NE4-048'])
      expect(en[detailKey(id, 'cannot_check', 'Panel position') as keyof typeof en], id).toBe('Panel not placed on the plan');
  });

  it('other values keep the usual line: Nameplate amps not set in Dishwasher', () => {
    const r = { ruleId: 'NE4-014', status: 'cannot_check', need: 'Nameplate amps', code: 'NEC' } as CheckResult;
    expect(checkDetail(t, r, 'Dishwasher')).toBe('Nameplate amps not set in Dishwasher');
  });
});
