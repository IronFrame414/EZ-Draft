// EZD-1710 (S15g; 09c Code check engine; R26 R19, R34; vault/build/assumptions/EZD-1710.md Settled rows): the
// Settings > Code edition rule list, pure. Every rule the engine registry holds is one row: the catalog's wording
// where code_rule has the rule, the company's review (code_rule_review) for its verified state, note and typed 9th
// Edition section. The registry is passed in (server only); this file imports no rule set, so the page's own code
// stays small (CLAUDE.md rule 11). Also the AC-EZD-1710-2 section check (rulesMissingSection).
import type { RuleSet } from '@ezdraft/geometry';

export const EDITION_8 = 'fbc8_nec2020';
export const EDITION_9 = 'fbc9_nec2023';

export type RuleType = 'automatic' | 'needs_data' | 'reminder';
export type RuleSource = 'code_text' | 'published_summary' | 'unverified' | 'company';

// A code_rule row as the list reads it.
export type CatalogRuleRow = {
  rule_id: string;
  rule_group: string;
  code: string;
  section_fbc8_nec2020: string | null;
  section_fbc9_nec2023: string | null;
  title: string;
  applies_to: string;
  check_text: string;
  rule_type: string;
  needs: string | null;
  source: string;
  url: string | null;
  note: string | null;
};

// A code_rule_review row as the list reads it, with the verifier's name.
export type ReviewRow = {
  rule_id: string;
  verified_at: string | null;
  verified_by_name: string | null;
  note: string | null;
  section_next_override: string | null;
};

export type RuleListRow = {
  id: string;
  // The catalog group, or null for a company rule (its chip is Company).
  group: string | null;
  code: string;
  title: string;
  // The editions the rule is registered for.
  editions: string[];
  sectionNow: string | null;
  // The 9th Edition section: the company's typed one, else the catalog's.
  sectionNext: string | null;
  sectionNextCatalog: string | null;
  type: RuleType;
  source: RuleSource;
  url: string | null;
  check: string;
  appliesTo: string;
  needs: string | null;
  catalogNote: string | null;
  verifiedAt: string | null;
  verifiedByName: string | null;
  reviewNote: string | null;
};

export const COMPANY_CODE = 'company';

const asType = (t: string): RuleType => (t === 'needs_data' || t === 'reminder' ? t : 'automatic');
const asSource = (s: string): RuleSource =>
  s === 'code_text' || s === 'published_summary' || s === 'unverified' ? s : 'company';
const text = (s: string | null | undefined): string | null => (s === null || s === undefined || s === '' ? null : s);

// AC-EZD-1710-2 (Settled "AC-2 with rules that have no 8th Edition section"): every code rule registered for an
// edition has a section for that edition. Company rules carry no code book section and are not checked.
export function rulesMissingSection(sets: readonly RuleSet[]): { ruleId: string; edition: string }[] {
  const out: { ruleId: string; edition: string }[] = [];
  for (const set of sets)
    for (const rule of set.rules)
      if (rule.code !== COMPANY_CODE && (rule.sections[set.edition] ?? '').trim() === '')
        out.push({ ruleId: rule.id, edition: set.edition });
  return out;
}

// The rule ids per edition, as the registry holds them.
export function ruleCountsByEdition(sets: readonly RuleSet[]): Record<string, number> {
  const ids: Record<string, Set<string>> = {};
  for (const set of sets) for (const rule of set.rules) (ids[set.edition] ??= new Set()).add(rule.id);
  return Object.fromEntries(Object.entries(ids).map(([e, s]) => [e, s.size]));
}

// Every registered rule, once. A rule with no catalog row (a company rule) takes its title from
// `companyTitle` (the Check panel's own name for it) and its type from the registry.
export function buildRuleList(input: {
  sets: readonly RuleSet[];
  catalog: readonly CatalogRuleRow[];
  reviews: readonly ReviewRow[];
  companyTitle: (ruleId: string) => string;
}): RuleListRow[] {
  const catalog = new Map(input.catalog.map((r) => [r.rule_id, r]));
  const reviews = new Map(input.reviews.map((r) => [r.rule_id, r]));
  const rows = new Map<string, RuleListRow>();
  for (const set of input.sets) {
    for (const rule of set.rules) {
      const seen = rows.get(rule.id);
      if (seen) {
        if (!seen.editions.includes(set.edition)) seen.editions.push(set.edition);
        continue;
      }
      const c = catalog.get(rule.id);
      const review = reviews.get(rule.id);
      const sectionNextCatalog = c ? text(c.section_fbc9_nec2023) : text(rule.sections[EDITION_9]);
      rows.set(rule.id, {
        id: rule.id,
        group: c ? c.rule_group : null,
        code: c ? c.code : rule.code,
        title: c ? c.title : input.companyTitle(rule.id),
        editions: [set.edition],
        sectionNow: c ? text(c.section_fbc8_nec2020) : text(rule.sections[EDITION_8]),
        sectionNext: text(review?.section_next_override) ?? sectionNextCatalog,
        sectionNextCatalog,
        type: asType(c ? c.rule_type : rule.type),
        source: c ? asSource(c.source) : 'company',
        url: c ? c.url : rule.url,
        check: c ? c.check_text : '',
        appliesTo: c ? c.applies_to : '',
        needs: c ? text(c.needs) : null,
        catalogNote: c ? text(c.note) : null,
        verifiedAt: review?.verified_at ?? null,
        verifiedByName: review?.verified_by_name ?? null,
        reviewNote: text(review?.note),
      });
    }
  }
  for (const row of rows.values()) row.editions.sort();
  // Catalog rules in the catalog rows' order (by id), then the company rules in registry order, as on the board.
  const at = new Map(input.catalog.map((r, i) => [r.rule_id, i]));
  const all = [...rows.values()];
  return [
    ...all.filter((r) => at.has(r.id)).sort((a, b) => at.get(a.id)! - at.get(b.id)!),
    ...all.filter((r) => !at.has(r.id)),
  ];
}

// Filter chips (Settled "Filter chips and columns").
export type RuleFilter =
  | { kind: 'all' }
  | { kind: 'group'; group: string }
  | { kind: 'company' }
  | { kind: 'needs_check' }
  | { kind: 'draft' };

export const isCompanyRule = (r: Pick<RuleListRow, 'code'>): boolean => r.code === COMPANY_CODE;
export const isVerified = (r: Pick<RuleListRow, 'verifiedAt'>): boolean => r.verifiedAt !== null;

export function matchesFilter(r: RuleListRow, f: RuleFilter): boolean {
  switch (f.kind) {
    case 'all':
      return true;
    case 'group':
      return r.group === f.group;
    case 'company':
      return isCompanyRule(r);
    case 'needs_check':
      return r.source === 'unverified';
    case 'draft':
      return !isVerified(r);
  }
}

// The search box: id, title or section (either edition), any case.
export function matchesSearch(r: RuleListRow, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (q === '') return true;
  return [r.id, r.title, r.sectionNow ?? '', r.sectionNext ?? ''].some((s) => s.toLowerCase().includes(q));
}

export function filterRules(rows: readonly RuleListRow[], f: RuleFilter, query: string): RuleListRow[] {
  return rows.filter((r) => matchesFilter(r, f) && matchesSearch(r, query));
}

// The catalog groups in first-seen order.
export function ruleGroups(rows: readonly RuleListRow[]): string[] {
  const out: string[] = [];
  for (const r of rows) if (r.group !== null && !out.includes(r.group)) out.push(r.group);
  return out;
}

export function ruleCounts(rows: readonly RuleListRow[]): { total: number; verified: number; draft: number } {
  const verified = rows.filter(isVerified).length;
  return { total: rows.length, verified, draft: rows.length - verified };
}

// The Source column (Settled "Filter chips and columns"): the code and its editions, e.g. "FBC-R 8th / 9th",
// "NEC 2023 only". Company rules read as the company key.
export type SourceLabel =
  | { key: 'company' }
  | { key: 'both' | 'only'; code: string; editions: string };

export function sourceLabel(r: Pick<RuleListRow, 'code' | 'editions'>): SourceLabel {
  if (r.code === COMPANY_CODE) return { key: 'company' };
  const nec = r.code === 'NEC';
  const name = (e: string) => (e === EDITION_8 ? (nec ? '2020' : '8th') : nec ? '2023' : '9th');
  const has8 = r.editions.includes(EDITION_8);
  const has9 = r.editions.includes(EDITION_9);
  if (has8 && has9) return { key: 'both', code: r.code, editions: `${name(EDITION_8)} / ${name(EDITION_9)}` };
  return { key: 'only', code: r.code, editions: name(has9 ? EDITION_9 : EDITION_8) };
}

// A registered rule id, so the API refuses ids the engine does not hold.
export function registeredRuleIds(sets: readonly RuleSet[]): Set<string> {
  return new Set(sets.flatMap((s) => s.rules.map((r) => r.id)));
}

// A date as the board shows it (Date "10/11/2026"), in the browser's time zone.
export function numericDate(iso: string, timeZone?: string): string {
  return new Intl.DateTimeFormat('en-US', { timeZone, month: 'numeric', day: 'numeric', year: 'numeric' }).format(
    new Date(iso),
  );
}
