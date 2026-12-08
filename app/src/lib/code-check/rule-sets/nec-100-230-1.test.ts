// EZD-630 slot · Code rules: NEC Art. 100-230 (1 of 4): the slot's own test file (EZD-2063, AC-EZD-2063-1). EZD-630 adds the tests of its rules here or in a
// file of its own; no shared test checks what this slot holds. These checks hold whether the slot is empty or filled.
import type { RuleSet } from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { CODE_EDITIONS } from '../../code-edition/editions';
import { NOT_CHECKED } from '../not-checked/nec-100-230-1';
import { slot } from './nec-100-230-1';
import { NOT_CHECKED_IDS as GEOMETRY_NOT_CHECKED } from '@ezdraft/geometry/code-check/rules/nec-100-230-1';
import { checkDetail, detailKey } from '../../../editor/check/CheckResultsPanel';
import { createRuleRegistry, runCodeCheck, type CheckResult } from '@ezdraft/geometry';
import { createT } from '../../messages/t';
import { en } from '../../../server/messages/catalogs/en';
import { CODE_RULE_SETS, appRuleRegistry } from '../registry';

const sets = slot.ruleSets(CODE_EDITIONS);
const idsOf = (list: readonly RuleSet[], edition: string) =>
  list.filter((s) => s.edition === edition).flatMap((s) => s.rules.map((r) => r.id));

describe('EZD-630 rule set slot', () => {
  it('is EZD-630\'s, and so is its not-checked list', () => {
    expect(slot.ticket).toBe('EZD-630');
    expect(NOT_CHECKED.ticket).toBe('EZD-630');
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

// EZD-630: the rules themselves are tested in packages/geometry/src/code-check/rules/nec-100-230-1/nec-100-230-1.test.ts.
// Here: the slot's not-checked list is the rules' own, every rule runs in the app's full registry with no clash, and the
// Check panel text the rules use is in the catalog.
describe('EZD-630 NEC Art. 100-230 (1 of 4) in the app', () => {
  // EZD-670 (Q-0791): NE2-005 runs on Sunroom rooms, so it leaves the list.
  it('the not-checked list is NE2-004 and NE2-040, as the rules say', () => {
    expect([...NOT_CHECKED.ruleIds].sort()).toEqual([...GEOMETRY_NOT_CHECKED].sort());
    expect(NOT_CHECKED.ruleIds).toEqual(['NE2-004', 'NE2-040']);
    expect(NOT_CHECKED.ninthEditionOnly).toBeUndefined();
  });

  it('the app registry holds NE2-001 to NE2-047 (NE2-005 and NE2-024 at the 9th Edition only)', () => {
    const reg = appRuleRegistry(CODE_RULE_SETS);
    const range = (edition: string) =>
      reg.ruleIds(edition).filter((id) => /^NE2-0([0-3]\d|4[0-7])$/.test(id) && id !== 'NE2-000');
    expect(range('fbc9_nec2023')).toHaveLength(47);
    expect(range('fbc8_nec2020')).toHaveLength(45);
    expect(range('fbc8_nec2020')).not.toContain('NE2-024');
  });

  it('labels its code fields and gives the Check panel lines the rules need (wording for Josh)', () => {
    expect(en['office.code_object.field.panel_width']).toBe('Panel width');
    expect(en['office.code_object.field.panel_depth']).toBe('Panel depth');
    expect(en['office.code_object.field.shares_neutral_with']).toBe('Shares a neutral with');
    for (const id of ['NE2-019', 'NE2-020', 'NE2-021', 'NE2-025', 'NE2-027'])
      expect(en[detailKey(id, 'cannot_check') as keyof typeof en], id).toBe('Panel not placed on the plan');
    expect(en[detailKey('NE2-006', 'fail') as keyof typeof en]).toBe('{object} is treated as a bathroom for NEC rules');
    expect(en[detailKey('NE2-007', 'fail') as keyof typeof en]).toBe('{object} is treated as a kitchen for NEC rules');
    expect(en[detailKey('NE2-010', 'fail') as keyof typeof en]).toBe('{object} is treated as a laundry area for NEC rules');
  });
});

// EZD-630 (Settled "Panel position": a panel not placed gives "Panel not placed on the plan" for NE2-019 to 028;
// Settled "Which circuit an appliance or HVAC unit is on": no electric point gives "{appliance} has no electric point").
describe('EZD-630 Check panel lines for one need', () => {
  const t = createT('en', en) as unknown as Parameters<typeof checkDetail>[0];
  const F1 = '11111111-1111-4111-8111-111111111111';
  const objects = [
    // A New panel where New circuit puts it, on no wall: not placed.
    {
      id: '00000000-0000-4000-8000-000000000200',
      type: 'panel',
      data: {
        geometry: { point: { x: 0, y: 0 } },
        status: 'new',
        level: F1,
        attributes: { name: 'Panel A', parentPanel: null, serviceSize: 200, mainBreaker: 200, spaces: 40 },
      },
    },
    // A New outdoor condenser marked not listed, with no electric point.
    {
      id: '00000000-0000-4000-8000-000000000500',
      type: 'hvac',
      data: {
        geometry: { center: { x: 300, y: 0 }, axis: { x: 1, y: 0 } },
        status: 'new',
        level: F1,
        attributes: { kind: 'condenser', width: 30, depth: 30 },
        code: { listed_hvac: false },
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
  const of = (id: string) => results.find((r) => r.ruleId === id && r.status === 'cannot_check');

  it('NE2-022 and NE2-028 say "Panel not placed on the plan" for a panel on no wall', () => {
    for (const id of ['NE2-022', 'NE2-028']) {
      const r = of(id);
      expect(r?.need, id).toBe('Panel position');
      expect(checkDetail(t, r!, 'Panel A'), id).toBe('Panel not placed on the plan');
    }
  });

  it('their other values keep the usual line: Ceiling height not set in Panel A', () => {
    const r = { ...of('NE2-022')!, need: 'Ceiling height' } as CheckResult;
    expect(checkDetail(t, r, 'Panel A')).toBe('Ceiling height not set in Panel A');
  });

  it('NE2-003 says "{object} has no electric point" for a condenser with none', () => {
    const r = of('NE2-003');
    expect(r?.need).toBe('Electric point');
    expect(checkDetail(t, r!, 'Condenser')).toBe('Condenser has no electric point');
    expect(detailKey('NE2-003', 'cannot_check', 'Electric point')).toBe('office.check_detail.ne2_003.cannot_check.electric_point');
  });
});
