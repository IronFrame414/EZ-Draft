// EZD-1710 (AC-EZD-1710-1, AC-EZD-1710-2; 09c "1,248 rules"; vault/build/assumptions/EZD-1710.md Settled "AC-1 every
// registered rule", "AC-2 with rules that have no 8th Edition section", "Filter chips and columns"): the rule list
// and the section check. The catalog count, 1,248, comes from 09c; the 7 rules with no 8th Edition section from the
// catalog file (vault/spec/code-rules.json, section_now empty).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { CodeRule, RuleSet } from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { CODE_RULE_SETS } from './registry';
import {
  buildRuleList,
  filterRules,
  matchesSearch,
  ruleCounts,
  ruleCountsByEdition,
  ruleGroups,
  rulesMissingSection,
  sourceLabel,
  type CatalogRuleRow,
  type ReviewRow,
  type RuleListRow,
} from './rule-list';

const F8 = 'fbc8_nec2020';
const F9 = 'fbc9_nec2023';

type CatalogJson = {
  id: string;
  group: string;
  code: string;
  section_now: string;
  section_next: string;
  title: string;
  applies_to: string;
  check: string;
  type: string;
  needs: string;
  source: string;
  url: string;
  note: string;
};
const CATALOG = JSON.parse(
  readFileSync(path.resolve(__dirname, '../../../../vault/spec/code-rules.json'), 'utf8'),
) as CatalogJson[];

const TYPE: Record<string, string> = { Automatic: 'automatic', 'Needs data': 'needs_data', Reminder: 'reminder' };
const SOURCE: Record<string, string> = {
  'Code text': 'code_text',
  'Published summary': 'published_summary',
  Unverified: 'unverified',
};
const catalogRows: CatalogRuleRow[] = CATALOG.map((r) => ({
  rule_id: r.id,
  rule_group: r.group,
  code: r.code,
  section_fbc8_nec2020: r.section_now || null,
  section_fbc9_nec2023: r.section_next || null,
  title: r.title,
  applies_to: r.applies_to,
  check_text: r.check,
  rule_type: TYPE[r.type] ?? r.type,
  needs: r.needs || null,
  source: SOURCE[r.source] ?? r.source,
  url: r.url || null,
  note: r.note || null,
}));

const rule = (id: string, code: string, sections: Record<string, string>): CodeRule => ({
  id,
  code,
  type: 'reminder',
  trigger: 'new_work',
  sections,
  url: null,
  appliesTo: ['room'],
});

describe('AC-EZD-1710-2 a rule registered for an edition has a section for that edition', () => {
  it('fails for a planted code rule with no section for its edition, not for one that has it', () => {
    const sets: RuleSet[] = [
      { code: 'FBC-R', edition: F9, rules: [rule('T-1', 'FBC-R', { [F9]: 'R304.1' }), rule('T-2', 'FBC-R', { [F8]: 'R304.1' })] },
      { code: 'NEC', edition: F8, rules: [rule('T-3', 'NEC', { [F8]: ' ' })] },
    ];
    expect(rulesMissingSection(sets)).toEqual([
      { ruleId: 'T-2', edition: F9 },
      { ruleId: 'T-3', edition: F8 },
    ]);
  });

  it('a company rule carries no code section and is not checked', () => {
    expect(rulesMissingSection([{ code: 'company', edition: F9, rules: [rule('C-1', 'company', {})] }])).toEqual([]);
  });

  it('every rule the app registers has its section for each edition it is registered in', () => {
    expect(rulesMissingSection(CODE_RULE_SETS)).toEqual([]);
  });

  it('the 7 catalog rules with no 8th Edition section are not registered for the 8th Edition', () => {
    const noNow = CATALOG.filter((r) => r.section_now === '').map((r) => r.id);
    expect(noNow).toHaveLength(7);
    const eighth = new Set(CODE_RULE_SETS.filter((s) => s.edition === F8).flatMap((s) => s.rules.map((r) => r.id)));
    expect(noNow.filter((id) => eighth.has(id))).toEqual([]);
  });
});

describe('AC-EZD-1710-1 the list shows every registered rule', () => {
  const rows = buildRuleList({ sets: CODE_RULE_SETS, catalog: catalogRows, reviews: [], companyTitle: (id) => `Name ${id}` });
  const registered = new Set(CODE_RULE_SETS.flatMap((s) => s.rules.map((r) => r.id)));

  it('one row per registered rule id, no more and no fewer', () => {
    expect(new Set(rows.map((r) => r.id))).toEqual(registered);
    expect(rows).toHaveLength(registered.size);
  });

  it('holds the 1,248 catalog rules (09c) and every company rule', () => {
    expect(CATALOG).toHaveLength(1248);
    expect(rows.filter((r) => r.code !== 'company')).toHaveLength(1248);
    const company = CODE_RULE_SETS.flatMap((s) => s.rules.filter((r) => r.code === 'company').map((r) => r.id));
    expect(rows.filter((r) => r.code === 'company').map((r) => r.id).sort()).toEqual([...new Set(company)].sort());
  });

  it('catalog rules come first in catalog order, company rules last', () => {
    const firstCompany = rows.findIndex((r) => r.code === 'company');
    expect(rows.slice(firstCompany).every((r) => r.code === 'company')).toBe(true);
    expect(rows.slice(0, firstCompany).map((r) => r.id)).toEqual(CATALOG.map((r) => r.id));
  });

  it("a catalog row reads the catalog's wording; a company rule takes its own name", () => {
    const r049 = rows.find((r) => r.id === 'R3-049')!;
    expect(r049).toMatchObject({
      title: 'Minimum room area',
      code: 'FBC-R',
      sectionNow: 'R304.1',
      sectionNext: 'R304.1',
      type: 'automatic',
      check: 'Floor area at least 70 sq ft.',
      verifiedAt: null,
    });
    expect(r049.editions).toEqual([F8, F9]);
    const bc = rows.find((r) => r.id === 'BC-001')!;
    expect(bc).toMatchObject({ title: 'Name BC-001', code: 'company', group: null, source: 'company' });
  });

  it('the per-edition count is the ids registered for that edition', () => {
    const counts = ruleCountsByEdition(CODE_RULE_SETS);
    for (const e of [F8, F9]) {
      const ids = new Set(CODE_RULE_SETS.filter((s) => s.edition === e).flatMap((s) => s.rules.map((r) => r.id)));
      expect(counts[e]).toBe(ids.size);
    }
    // R3-014 has no 8th Edition section (catalog), so the 9th Edition registers more rules.
    expect(counts[F9]!).toBeGreaterThan(counts[F8]!);
  });
});

describe('EZD-1710 the company review on a row', () => {
  const sets: RuleSet[] = [
    { code: 'FBC-R', edition: F8, rules: [rule('R3-049', 'FBC-R', { [F8]: 'R304.1' })] },
    { code: 'FBC-R', edition: F9, rules: [rule('R3-049', 'FBC-R', { [F9]: 'R304.1' }), rule('R3-014', 'FBC-R', { [F9]: 'R302.3.2' })] },
  ];
  const catalog = catalogRows.filter((r) => r.rule_id === 'R3-049' || r.rule_id === 'R3-014');
  const review: ReviewRow = {
    rule_id: 'R3-049',
    verified_at: '2026-10-11T15:00:00Z',
    verified_by_name: 'Josh Bishop',
    note: '9th ed. p. 3-12',
    section_next_override: 'R304.1.1',
  };

  it("a verified rule shows who and when, and the typed 9th Edition section wins over the catalog's", () => {
    const rows = buildRuleList({ sets, catalog, reviews: [review], companyTitle: (id) => id });
    expect(rows.find((r) => r.id === 'R3-049')).toMatchObject({
      verifiedAt: '2026-10-11T15:00:00Z',
      verifiedByName: 'Josh Bishop',
      reviewNote: '9th ed. p. 3-12',
      sectionNext: 'R304.1.1',
      sectionNextCatalog: 'R304.1',
    });
    expect(ruleCounts(rows)).toEqual({ total: 2, verified: 1, draft: 1 });
  });

  it('Source reads the code and its editions', () => {
    const rows = buildRuleList({ sets, catalog, reviews: [], companyTitle: (id) => id });
    expect(sourceLabel(rows.find((r) => r.id === 'R3-049')!)).toEqual({ key: 'both', code: 'FBC-R', editions: '8th / 9th' });
    expect(sourceLabel(rows.find((r) => r.id === 'R3-014')!)).toEqual({ key: 'only', code: 'FBC-R', editions: '9th' });
    expect(sourceLabel({ code: 'NEC', editions: [F9] })).toEqual({ key: 'only', code: 'NEC', editions: '2023' });
    expect(sourceLabel({ code: 'NEC', editions: [F8, F9] })).toEqual({ key: 'both', code: 'NEC', editions: '2020 / 2023' });
    expect(sourceLabel({ code: 'company', editions: [F8, F9] })).toEqual({ key: 'company' });
  });
});

describe('EZD-1710 chips and search', () => {
  const row = (over: Partial<RuleListRow>): RuleListRow => ({
    id: 'X',
    group: 'G1',
    code: 'FBC-R',
    title: 'T',
    editions: [F9],
    sectionNow: null,
    sectionNext: null,
    sectionNextCatalog: null,
    type: 'automatic',
    source: 'code_text',
    url: null,
    check: '',
    appliesTo: '',
    needs: null,
    catalogNote: null,
    verifiedAt: null,
    verifiedByName: null,
    reviewNote: null,
    ...over,
  });
  const rows = [
    row({ id: 'R3-049', title: 'Minimum room area', sectionNext: 'R304.1', verifiedAt: '2026-10-11T00:00:00Z' }),
    row({ id: 'NE1-001', group: 'G2', code: 'NEC', title: 'Receptacle spacing', sectionNext: '210.52(A)', source: 'unverified' }),
    row({ id: 'BC-001', group: null, code: 'company', title: 'Side clearance', source: 'company' }),
  ];
  const ids = (rs: RuleListRow[]) => rs.map((r) => r.id);

  it('All, a group, Company, Needs check first and Draft', () => {
    expect(ids(filterRules(rows, { kind: 'all' }, ''))).toEqual(['R3-049', 'NE1-001', 'BC-001']);
    expect(ids(filterRules(rows, { kind: 'group', group: 'G2' }, ''))).toEqual(['NE1-001']);
    expect(ids(filterRules(rows, { kind: 'company' }, ''))).toEqual(['BC-001']);
    expect(ids(filterRules(rows, { kind: 'needs_check' }, ''))).toEqual(['NE1-001']);
    expect(ids(filterRules(rows, { kind: 'draft' }, ''))).toEqual(['NE1-001', 'BC-001']);
    expect(ruleGroups(rows)).toEqual(['G1', 'G2']);
  });

  it('search matches id, title or section, any case', () => {
    expect(matchesSearch(rows[0]!, 'r3-049')).toBe(true);
    expect(matchesSearch(rows[0]!, 'room AREA')).toBe(true);
    expect(matchesSearch(rows[1]!, '210.52')).toBe(true);
    expect(ids(filterRules(rows, { kind: 'all' }, 'clearance'))).toEqual(['BC-001']);
    expect(ids(filterRules(rows, { kind: 'company' }, 'room'))).toEqual([]);
  });
});
