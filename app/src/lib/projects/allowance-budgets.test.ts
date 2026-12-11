// EZD-1618 (Q-0793: the amount over or under per budgeted category; AC-EZD-1618-2 "$3,000.00 Tile budget and chosen
// tile items totalling $3,250.00 ... Over by $250.00; with $3,500.00 ... Under by $250.00"). Expected values are the
// AC's amounts in cents.
import { describe, expect, it } from 'vitest';
import { budgetChanges, budgetStatus, budgetText, parseBudgetText, toCents } from './allowance-budgets';

describe('EZD-1618 allowance budgets', () => {
  it('AC-EZD-1618-2: over and under by $250.00, and on budget', () => {
    expect(budgetStatus(325000, 300000)).toEqual({ kind: 'over', cents: 25000 });
    expect(budgetStatus(325000, 350000)).toEqual({ kind: 'under', cents: 25000 });
    expect(budgetStatus(300000, 300000)).toEqual({ kind: 'on' });
  });

  it('reads a typed budget in dollars; empty clears it; anything else is refused', () => {
    expect(parseBudgetText('3000')).toEqual({ ok: true, amount: 3000 });
    expect(parseBudgetText(' $3,000.50 ')).toEqual({ ok: true, amount: 3000.5 });
    expect(parseBudgetText('')).toEqual({ ok: true, amount: null });
    expect(parseBudgetText('0')).toEqual({ ok: true, amount: 0 });
    for (const bad of ['-5', 'abc', '3000.555', '1e3', '10000000000']) expect(parseBudgetText(bad)).toEqual({ ok: false });
  });

  it('cents from a numeric string or number; the dialog text has two decimals', () => {
    expect(toCents('3000.00')).toBe(300000);
    expect(toCents(0.29)).toBe(29);
    expect(budgetText(3000)).toBe('3000.00');
    expect(budgetText(null)).toBe('');
  });

  it('lists only changed budgets, and the ids of texts that are not amounts', () => {
    const rows = [
      { id: 'tile', name: 'Tile', budgetAmount: 3000 },
      { id: 'cab', name: 'Cabinets', budgetAmount: null },
      { id: 'top', name: 'Countertops', budgetAmount: 1200 },
    ];
    expect(budgetChanges(rows, { tile: '3,000.00', cab: '500', top: '' })).toEqual({
      ok: true,
      changes: [
        { allowanceCategoryId: 'cab', budgetAmount: 500 },
        { allowanceCategoryId: 'top', budgetAmount: null },
      ],
    });
    expect(budgetChanges(rows, { tile: 'lots', cab: '' })).toEqual({ ok: false, invalid: ['tile'] });
  });
});
