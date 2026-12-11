// EZD-1618 (Q-0793; assumptions EZD-1618 Settled "Allowance budgets (Q-0793)"): a project's allowance budgets, read and
// written with the member's session client (RLS: tenant and project scope; the API gate). The route checks See sell
// prices before calling either.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AllowanceBudgetChange, AllowanceBudgetsAnswer } from '../../lib/projects/allowance-budgets';
import type { Database } from '../db/database.types';

type Db = SupabaseClient<Database>;

/** The company's allowance categories by name with this project's budgets; null when the project is not visible. */
export async function loadAllowanceBudgets(client: Db, projectId: string): Promise<AllowanceBudgetsAnswer | null> {
  const [project, categories, budgets] = await Promise.all([
    client.from('project').select('id').eq('id', projectId).maybeSingle(),
    client.from('allowance_category').select('id, name'),
    client.from('allowance_budget').select('allowance_category_id, budget_amount').eq('project_id', projectId),
  ]);
  for (const r of [project, categories, budgets]) if (r.error) throw r.error;
  if (project.data === null) return null;
  const amount = new Map((budgets.data ?? []).map((b) => [b.allowance_category_id, Number(b.budget_amount)]));
  return {
    categories: (categories.data ?? [])
      .map((c) => ({ id: c.id, name: c.name, budgetAmount: amount.get(c.id) ?? null }))
      .sort((a, b) => a.name.localeCompare(b.name, 'en-US')),
  };
}

export type SaveBudgetsResult = { ok: true } | { ok: false; code: 'project_not_found' | 'category_unavailable' };

/** Writes each change: an amount upserts the row, null deletes it. */
export async function saveAllowanceBudgets(
  client: Db,
  projectId: string,
  appUserId: string,
  changes: readonly AllowanceBudgetChange[],
): Promise<SaveBudgetsResult> {
  const project = await client.from('project').select('id, tenant_id').eq('id', projectId).maybeSingle();
  if (project.error) throw project.error;
  if (project.data === null) return { ok: false, code: 'project_not_found' };
  const tenantId = project.data.tenant_id;
  const set = changes.filter((c) => c.budgetAmount !== null);
  const cleared = changes.filter((c) => c.budgetAmount === null).map((c) => c.allowanceCategoryId);
  if (set.length > 0) {
    const { error } = await client.from('allowance_budget').upsert(
      set.map((c) => ({
        tenant_id: tenantId,
        project_id: projectId,
        allowance_category_id: c.allowanceCategoryId,
        budget_amount: c.budgetAmount as number,
        updated_by: appUserId,
      })),
      { onConflict: 'project_id,allowance_category_id' },
    );
    // 23503: a category that is not the company's (the composite foreign key).
    if (error?.code === '23503') return { ok: false, code: 'category_unavailable' };
    if (error) throw error;
  }
  if (cleared.length > 0) {
    const { error } = await client
      .from('allowance_budget')
      .delete()
      .eq('project_id', projectId)
      .in('allowance_category_id', cleared);
    if (error) throw error;
  }
  return { ok: true };
}
