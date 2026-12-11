// EZD-1618 (Q-0793: "a budget per allowance category for each project with the amount over or under"; a category with
// no budget shows items and total only; assumptions EZD-1618 Settled "Allowance budgets (Q-0793)" and "Wording for Josh
// to confirm"): the shapes shared by the Project settings Allowances section, its route and the selections PDF.
// Amounts travel as dollars (numeric(12,2)) under the key budgetAmount (the column budget_amount); comparisons are
// made in whole cents.

/** One allowance category of the company with this project's budget in dollars (null: no budget). */
export type AllowanceBudgetRow = { id: string; name: string; budgetAmount: number | null };

export type AllowanceBudgetsAnswer = { categories: AllowanceBudgetRow[] };

/** One change: a budget in dollars, or null to clear it. */
export type AllowanceBudgetChange = { allowanceCategoryId: string; budgetAmount: number | null };

/** numeric(12,2): at most 9,999,999,999.99. */
export const ALLOWANCE_BUDGET_MAX = 9_999_999_999.99;

/** A budget typed in the dialog: "" clears it; "3000", "3,000.5", "$3,000.00" are dollars; anything else is null. */
export function parseBudgetText(text: string): { ok: true; amount: number | null } | { ok: false } {
  const t = text.trim().replace(/^\$/, '').replace(/,/g, '').trim();
  if (t === '') return { ok: true, amount: null };
  if (!/^\d+(\.\d{1,2})?$/.test(t) && !/^\.\d{1,2}$/.test(t)) return { ok: false };
  const amount = Number(t);
  if (!Number.isFinite(amount) || amount > ALLOWANCE_BUDGET_MAX) return { ok: false };
  return { ok: true, amount: Math.round(amount * 100) / 100 };
}

/** The dialog's text for a stored budget: "3000.00", or "" with none. */
export const budgetText = (amount: number | null): string => (amount === null ? '' : amount.toFixed(2));

/** Whole cents from dollars (a numeric arrives as a number or a string). */
export const toCents = (dollars: number | string): number => Math.round(Number(dollars) * 100);

export type BudgetStatus = { kind: 'over' | 'under'; cents: number } | { kind: 'on' };

/** Over or under: the category's total against its budget, both in cents. */
export function budgetStatus(totalCents: number, budgetCents: number): BudgetStatus {
  if (totalCents > budgetCents) return { kind: 'over', cents: totalCents - budgetCents };
  if (totalCents < budgetCents) return { kind: 'under', cents: budgetCents - totalCents };
  return { kind: 'on' };
}

/** The changes between the stored rows and the dialog's texts; null when a text is not an amount. */
export function budgetChanges(
  rows: readonly AllowanceBudgetRow[],
  texts: Readonly<Record<string, string>>,
): { ok: true; changes: AllowanceBudgetChange[] } | { ok: false; invalid: string[] } {
  const changes: AllowanceBudgetChange[] = [];
  const invalid: string[] = [];
  for (const row of rows) {
    const text = texts[row.id];
    if (text === undefined) continue;
    const parsed = parseBudgetText(text);
    if (!parsed.ok) {
      invalid.push(row.id);
      continue;
    }
    const before = row.budgetAmount === null ? null : toCents(row.budgetAmount);
    const after = parsed.amount === null ? null : toCents(parsed.amount);
    if (before !== after) changes.push({ allowanceCategoryId: row.id, budgetAmount: parsed.amount });
  }
  return invalid.length > 0 ? { ok: false, invalid } : { ok: true, changes };
}
