// EZD-1710 (S15g; 09c Code check engine; R26 R19; vault/build/assumptions/EZD-1710.md Settled rows): the server side
// of the code rule list, Mark verified and Edit rule. Reads run under the member's session (RLS: the catalog and
// their own company's reviews); writes go through mark_code_rule_verified and edit_code_rule
// (20261207100000_code_rule_review.sql), which check settings_code_edition again.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { RuleSet } from '@ezdraft/geometry';
import { CODE_RULE_SETS } from '../../lib/code-check/registry';
import {
  buildRuleList,
  registeredRuleIds,
  type CatalogRuleRow,
  type ReviewRow,
  type RuleListRow,
} from '../../lib/code-check/rule-list';
import { en } from '../messages/catalogs/en';
import type { Database } from '../db/database.types';

type Client = SupabaseClient<Database>;

// The API returns at most 1,000 rows a call and the catalog alone holds 1,248 rules.
const PAGE = 1000;

const CATALOG_COLUMNS =
  'rule_id, rule_group, code, section_fbc8_nec2020, section_fbc9_nec2023, title, applies_to, check_text, rule_type, needs, source, url, note';

async function loadCatalogRows(client: Client): Promise<CatalogRuleRow[]> {
  const rows: CatalogRuleRow[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await client
      .from('code_rule')
      .select(CATALOG_COLUMNS)
      .order('rule_id')
      .order('id')
      .range(from, from + PAGE - 1);
    if (error) throw error;
    rows.push(...data);
    if (data.length < PAGE) break;
  }
  return rows;
}

type ReviewQueryRow = {
  rule_id: string;
  verified_at: string | null;
  note: string | null;
  section_next_override: string | null;
  verifier: { name: string | null } | null;
};

export async function loadRuleReviews(client: Client): Promise<ReviewRow[]> {
  const rows: ReviewRow[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await client
      .from('code_rule_review')
      .select('rule_id, verified_at, note, section_next_override, verifier:app_user!code_rule_review_verified_by_fkey(name)')
      .order('id')
      .range(from, from + PAGE - 1);
    if (error) throw error;
    const page = data as unknown as ReviewQueryRow[];
    rows.push(
      ...page.map((r) => ({
        rule_id: r.rule_id,
        verified_at: r.verified_at,
        verified_by_name: r.verifier?.name ?? null,
        note: r.note,
        section_next_override: r.section_next_override,
      })),
    );
    if (page.length < PAGE) break;
  }
  return rows;
}

// A company rule's name: the Check panel's own (office.check.rule.<id>, else its list name office.check_panel.rule.<id>,
// which EZD-2034's C-01 to C-10 use), else its id.
export function companyRuleTitle(ruleId: string): string {
  const id = ruleId.toLowerCase().replace(/-/g, '_');
  for (const key of [`office.check.rule.${id}`, `office.check_panel.rule.${id}`]) {
    const name: unknown = (en as Record<string, unknown>)[key];
    if (typeof name === 'string') return name;
  }
  return ruleId;
}

export async function loadCodeRuleList(
  client: Client,
  sets: readonly RuleSet[] = CODE_RULE_SETS,
): Promise<RuleListRow[]> {
  const [catalog, reviews] = await Promise.all([loadCatalogRows(client), loadRuleReviews(client)]);
  return buildRuleList({ sets, catalog, reviews, companyTitle: companyRuleTitle });
}

export function isRegisteredRule(ruleId: string, sets: readonly RuleSet[] = CODE_RULE_SETS): boolean {
  return registeredRuleIds(sets).has(ruleId);
}

export type ReviewOutcome =
  | { ok: true; review: { ruleId: string; verifiedAt: string | null; note: string | null; sectionNext: string | null } }
  | { ok: false; code: 'permission_denied' | 'invalid_input' };

type ReviewRpcRow = Database['public']['Tables']['code_rule_review']['Row'];

function outcome(data: ReviewRpcRow[] | null, error: { code?: string } | null): ReviewOutcome {
  if (error) {
    if (error.code === '42501') return { ok: false, code: 'permission_denied' };
    if (error.code === '22023') return { ok: false, code: 'invalid_input' };
    throw error;
  }
  const row = data?.[0];
  if (!row) throw new Error('code_rule_review_no_row');
  return {
    ok: true,
    review: {
      ruleId: row.rule_id,
      verifiedAt: row.verified_at,
      note: row.note,
      sectionNext: row.section_next_override,
    },
  };
}

// Mark verified: who (the signed-in person) and when (now), with the optional note.
export async function markRuleVerified(client: Client, input: { ruleId: string; note: string }): Promise<ReviewOutcome> {
  const { data, error } = await client.rpc('mark_code_rule_verified', { p_rule_id: input.ruleId, p_note: input.note });
  return outcome(data, error);
}

// Edit rule: the typed 9th Edition section ('' is the catalog's) and the note. A changed section clears the
// verification (Settled "Editing a verified rule's section").
export async function editRule(
  client: Client,
  input: { ruleId: string; sectionNext: string; note: string },
): Promise<ReviewOutcome> {
  const { data, error } = await client.rpc('edit_code_rule', {
    p_rule_id: input.ruleId,
    p_section_next: input.sectionNext,
    p_note: input.note,
  });
  return outcome(data, error);
}
