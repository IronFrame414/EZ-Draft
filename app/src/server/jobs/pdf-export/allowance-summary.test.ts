// EZD-1609 (assumptions EZD-1609 Settled "Optional allowance summary": per allowance category, the chosen and placed
// items with their sell price, "the project price snapshot when one exists, else the catalog sell"; "Category to
// allowance category": "An item with no allowance category of its own falls under its category's"). Expected values are
// the fixture's own amounts in cents.
import { describe, expect, it } from 'vitest';
import { allowanceSummaryGroups } from '../handlers/selections-pdf';
import { dollars } from './selections-pdf';

describe('EZD-1609 allowance summary groups', () => {
  it("groups by the item's allowance category, else its category's; snapshot sell wins; no allowance is left out", () => {
    const groups = allowanceSummaryGroups({
      items: [
        { id: 'A1', name: 'Wall 30', category: 'cabinets', allowanceCategory: null, sell: 310 },
        { id: 'a2', name: 'Base 36', category: 'cabinets', allowanceCategory: null, sell: 420.5 },
        { id: 'a3', name: 'Quartz top', category: 'countertops', allowanceCategory: 'countertops ', sell: 2000 },
        { id: 'a4', name: 'Farm Sink', category: 'plumbing_fixtures', allowanceCategory: null, sell: 700 },
        { id: 'a5', name: 'Pull 5in', category: 'hardware', allowanceCategory: 'Countertops', sell: null },
      ],
      categoryAllowance: new Map([['cabinets', 'Cabinets']]),
      snapshotSell: new Map([
        ['a1', 295],
        ['a3', 1850],
      ]),
    });
    expect(groups).toEqual([
      {
        category: 'Cabinets',
        items: [
          { name: 'Base 36', cents: 42050 },
          { name: 'Wall 30', cents: 29500 },
        ],
      },
      {
        category: 'countertops',
        items: [
          { name: 'Pull 5in', cents: null },
          { name: 'Quartz top', cents: 185000 },
        ],
      },
    ]);
  });

  it('prints dollars with cents and thousands', () => {
    expect(dollars(185000)).toBe('$1,850.00');
    expect(dollars(42050)).toBe('$420.50');
    expect(dollars(0)).toBe('$0.00');
  });
});
