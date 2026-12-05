// EZD-634 slot · Code rules: NEC Art. 240-410 (1 of 4): the slot's own test file (EZD-2063, AC-EZD-2063-1). EZD-634 adds the tests of its rules here or in a
// file of its own; no shared test checks what this slot holds. These checks hold whether the slot is empty or filled.
import type { RuleSet } from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { CODE_EDITIONS } from '../../code-edition/editions';
import { NOT_CHECKED } from '../not-checked/nec-240-410-1';
import { slot } from './nec-240-410-1';

const sets = slot.ruleSets(CODE_EDITIONS);
const idsOf = (list: readonly RuleSet[], edition: string) =>
  list.filter((s) => s.edition === edition).flatMap((s) => s.rules.map((r) => r.id));

describe('EZD-634 rule set slot', () => {
  it('is EZD-634\'s, and so is its not-checked list', () => {
    expect(slot.ticket).toBe('EZD-634');
    expect(NOT_CHECKED.ticket).toBe('EZD-634');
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

// ---------------------------------------------------------------------------------------------------------------
// EZD-634: the rules themselves are tested in packages/geometry/src/code-check/rules/nec-240-410-1/nec-240-410-1.test.ts.
// Here: the app registers every id of the range at both editions, the not-checked list matches the rules', and the
// Check panel lines read as the Settled wording (EZD-630 "Checklist texts", "Panel not placed on the plan").
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { NOT_CHECKED_IDS as GEOMETRY_NOT_CHECKED } from '@ezdraft/geometry/code-check/rules/nec-240-410-1';
import type { CheckResult } from '@ezdraft/geometry';
import { checkDetail } from '../../../editor/check/CheckResultsPanel';
import { createT } from '../../messages/t';
import { en } from '../../../server/messages/catalogs/en';
import { appRuleRegistry } from '../registry';

type CatalogRule = { id: string };
const RANGE = (
  JSON.parse(readFileSync(path.resolve(__dirname, '../../../../../vault/spec/code-rules.json'), 'utf8')) as CatalogRule[]
).filter((r) => /^NE3-\d{3}$/.test(r.id) && Number(r.id.slice(4)) >= 1 && Number(r.id.slice(4)) <= 56);

const result = (ruleId: string, status: CheckResult['status'], extra: Partial<CheckResult> = {}): CheckResult => ({
  ruleId,
  code: 'NEC',
  edition: 'fbc9_nec2023',
  section: null,
  url: null,
  type: 'automatic',
  status,
  severity: 'warning',
  objectId: '00000000-0000-4000-8000-000000000001',
  objectType: 'panel',
  unverified: true,
  ...extra,
});

describe('EZD-634 NEC Art. 240-410 (1 of 4) in the app', () => {
  it('the app registry holds every catalog id NE3-001 to NE3-056 at both editions (AC-EZD-634-4)', () => {
    expect(RANGE).toHaveLength(56);
    const registry = appRuleRegistry();
    for (const edition of CODE_EDITIONS) {
      const ids = new Set(registry.ruleIds(edition));
      expect(RANGE.map((r) => r.id).filter((id) => !ids.has(id)), edition).toEqual([]);
    }
  });

  it('the not-checked list is NE3-018 and NE3-043, as the rules say', () => {
    // EZD-646 (Q-0789): NE3-012 runs on the stair.
    expect(NOT_CHECKED.ruleIds).toEqual(['NE3-018', 'NE3-043']);
    expect([...NOT_CHECKED.ruleIds].sort()).toEqual([...GEOMETRY_NOT_CHECKED].sort());
  });

  it('the Check panel shows the Checklist sizes in the Settled wording', () => {
    const t = createT('en', en) as unknown as Parameters<typeof checkDetail>[0];
    expect(checkDetail(t, result('NE3-024', 'fail', { values: { measure: 'gec', n: '4', s: 200 } }), 'Panel A')).toBe(
      'Grounding electrode conductor: 4 AWG copper for a 200 A service',
    );
    expect(checkDetail(t, result('NE3-031', 'fail', { values: { measure: 'egc', n: '10', b: 40 } }), 'C')).toBe(
      'Equipment ground: 10 AWG copper for a 40 A breaker',
    );
    expect(checkDetail(t, result('NE3-027', 'fail', { values: { measure: 'water_bond', n: '4', s: 200 } }), 'Panel A')).toBe(
      'Water pipe bonding jumper: 4 AWG copper for a 200 A service',
    );
    expect(checkDetail(t, result('NE3-056', 'fail', { values: { measure: 'ambient', t: 120 } }), 'C')).toBe(
      'Attic at 120 °F: correct the wire ampacity (Table 310.15(B)(1))',
    );
  });

  it('a panel not on a wall, and a range with no electric point, read as the other NEC rules do', () => {
    const t = createT('en', en) as unknown as Parameters<typeof checkDetail>[0];
    for (const id of ['NE3-007', 'NE3-010', 'NE3-011'])
      expect(checkDetail(t, result(id, 'cannot_check', { need: 'Panel position' }), 'Panel A'), id).toBe(
        'Panel not placed on the plan',
      );
    expect(checkDetail(t, result('NE3-034', 'cannot_check', { need: 'Electric point' }), 'Range')).toBe(
      'Range has no electric point',
    );
    expect(checkDetail(t, result('NE3-016', 'cannot_check', { need: 'Neutral isolated' }), 'Panel B')).toBe(
      'Neutral isolated not set in Panel B',
    );
  });
});
