// EZD-637 slot · Code rules: NEC Art. 240-410 (4 of 4): the slot's own test file (EZD-2063, AC-EZD-2063-1). EZD-637 adds the tests of its rules here or in a
// file of its own; no shared test checks what this slot holds. These checks hold whether the slot is empty or filled.
import type { RuleSet } from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { CODE_EDITIONS } from '../../code-edition/editions';
import { NOT_CHECKED } from '../not-checked/nec-240-410-4';
import { slot } from './nec-240-410-4';

const sets = slot.ruleSets(CODE_EDITIONS);
const idsOf = (list: readonly RuleSet[], edition: string) =>
  list.filter((s) => s.edition === edition).flatMap((s) => s.rules.map((r) => r.id));

describe('EZD-637 rule set slot', () => {
  it('is EZD-637\'s, and so is its not-checked list', () => {
    expect(slot.ticket).toBe('EZD-637');
    expect(NOT_CHECKED.ticket).toBe('EZD-637');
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
// EZD-637: the rules themselves are tested in packages/geometry/src/code-check/rules/nec-240-410-4/nec-240-410-4.test.ts.
// Here: the app registers every id of the range (NE3-160 and NE3-197 at the 9th Edition only), the not-checked list
// matches the rules', and the Check panel lines read as recorded in vault/build/assumptions/EZD-637.md.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { NOT_CHECKED_IDS as GEOMETRY_NOT_CHECKED } from '@ezdraft/geometry/code-check/rules/nec-240-410-4';
import type { CheckResult } from '@ezdraft/geometry';
import { checkDetail } from '../../../editor/check/CheckResultsPanel';
import { createT } from '../../messages/t';
import { en } from '../../../server/messages/catalogs/en';
import { appRuleRegistry } from '../registry';

type CatalogRule = { id: string };
const RANGE = (
  JSON.parse(readFileSync(path.resolve(__dirname, '../../../../../vault/spec/code-rules.json'), 'utf8')) as CatalogRule[]
).filter((r) => /^NE3-\d{3}$/.test(r.id) && Number(r.id.slice(4)) >= 154 && Number(r.id.slice(4)) <= 198);
const NINTH_ONLY = ['NE3-160', 'NE3-197'];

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

describe('EZD-637 NEC Art. 240-410 (4 of 4) in the app', () => {
  it('the app registry holds every catalog id NE3-154 to NE3-198; NE3-160 and NE3-197 at the 9th Edition only (AC-EZD-637-4)', () => {
    expect(RANGE).toHaveLength(45);
    const registry = appRuleRegistry();
    for (const edition of CODE_EDITIONS) {
      const ids = new Set(registry.ruleIds(edition));
      const expected = RANGE.map((r) => r.id).filter((id) => edition === 'fbc9_nec2023' || !NINTH_ONLY.includes(id));
      expect(expected.filter((id) => !ids.has(id)), edition).toEqual([]);
      if (edition !== 'fbc9_nec2023') for (const id of NINTH_ONLY) expect(ids.has(id), `${edition} ${id}`).toBe(false);
    }
    expect(idsOf(sets, 'fbc9_nec2023')).toHaveLength(45);
    expect(idsOf(sets, 'fbc8_nec2020')).toHaveLength(43);
  });

  it('the not-checked list is NE3-173, 185, 193, 196 and 197 (2023 only), as the rules say', () => {
    expect(NOT_CHECKED.ruleIds).toEqual(['NE3-173', 'NE3-185', 'NE3-193', 'NE3-196', 'NE3-197']);
    expect(NOT_CHECKED.ruleIds).toEqual(GEOMETRY_NOT_CHECKED);
    expect(NOT_CHECKED.ninthEditionOnly).toEqual(['NE3-197']);
  });

  it('the Check panel shows the panel and light Checklist lines in the recorded wording', () => {
    const t = createT('en', en) as unknown as Parameters<typeof checkDetail>[0];
    const line = (id: string, values: CheckResult['values'], object = 'Panel A') => checkDetail(t, result(id, 'fail', { values }), object);
    expect(line('NE3-161', { measure: 'bus_rating', bus: 100, breaker: 125 })).toBe('Bus rating 100 A is under the 125 A breaker that protects it');
    expect(line('NE3-162', { measure: 'hold_down' })).toBe('Back-fed breaker: secure it with a hold-down kit');
    expect(line('NE3-164', { measure: 'separate_bars' })).toBe('Subpanel: grounds on a bonded ground bar, neutrals on an isolated bar');
    expect(line('NE3-167', { measure: 'spaces', used: 21, spaces: 20 })).toBe('21 spaces used, 20 in the panel');
    expect(line('NE3-178', { measure: 'storage_space' }, 'A1')).toBe('A1 is inside the closet storage space');
    expect(line('NE3-180', { measure: 'screw_shell', weight: 7, limit: 6 }, 'A1')).toBe(
      'Over 6 lb: hang it from the box or the structure, not a lampholder screw shell',
    );
    expect(line('NE3-181', { measure: 'act_fastening' }, 'A1')).toBe('Fasten the light to the ceiling grid with listed clips, screws or bolts');
    expect(line('NE3-188', { measure: 'non_ic_clearance' }, 'A1')).toBe(
      'Not IC-rated: keep the recessed parts 1/2 in. from combustible material',
    );
    // A missing value reads as the other code rules do.
    expect(checkDetail(t, result('NE3-177', 'cannot_check', { need: 'Mounting' }), 'A1')).toBe('Mounting not set in A1');
  });

  it('the new Mounting field and the Track and Cord-connected choices have labels', () => {
    const labels = en as Record<string, unknown>;
    expect(labels['office.code_object.field.mounting']).toBe('Mounting');
    expect(labels['office.code_object.option.surface']).toBe('Surface');
    expect(labels['office.code_object.option.recessed']).toBe('Recessed');
    expect(labels['office.code_object.option.track']).toBe('Track');
    expect(labels['office.code_object.option.cord_connected']).toBe('Cord-connected');
  });
});
