// EZD-1618 AC-EZD-1618-2 (Q-0793: "a budget per allowance category for each project with the amount over or under";
// "a category with no budget shows items and total only"; assumptions EZD-1618 Settled wording "Budget", "Over by
// {amount}", "Under by {amount}", "On budget"). Fixture: a Tile budget of $3,000.00 (then $3,500.00) and chosen tile
// items of $1,250.00 and $2,000.00 (total $3,250.00, the AC's); Cabinets has no budget.
import sharp from 'sharp';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, it } from 'vitest';
import { allowanceSummaryGroups } from '../handlers/selections-pdf';
import { budgetLine, writeSelectionsPdf, type AllowanceSummaryGroup } from './selections-pdf';

type Run = { str: string; x: number };

async function lastPage(groups: AllowanceSummaryGroup[]): Promise<{ text: string; runs: Run[] }> {
  const signature = new Uint8Array(
    await sharp({ create: { width: 80, height: 30, channels: 3, background: { r: 0, g: 0, b: 0 } } }).png().toBuffer(),
  );
  const bytes = await writeSelectionsPdf({
    title: 'Selections',
    company: { name: 'Worth Properties', licenseNo: null, logo: null },
    projectName: 'Golfview Bath',
    versionLabel: 'Version 1',
    renders: [],
    products: [],
    open: [],
    signature: { printedName: 'Jo Hendricks', image: signature, date: 'Dec 10, 2026', time: '3:00 PM' },
    allowanceSummary: groups,
  });
  const pdf = await getDocument({ data: bytes, disableFontFace: true, useSystemFonts: false }).promise;
  const page = await pdf.getPage(pdf.numPages);
  const runs = ((await page.getTextContent()).items as { str?: string; transform?: number[] }[])
    .filter((i) => (i.str ?? '').trim() !== '')
    .map((i) => ({ str: (i.str ?? '').trim(), x: i.transform?.[4] ?? NaN }));
  return { text: runs.map((r) => r.str).join(' ').replace(/\s+/g, ' '), runs };
}

// The x of the first run that is `str`.
const xOf = (runs: Run[], str: string): number => {
  const run = runs.find((r) => r.str === str);
  if (run === undefined) throw new Error(`no text run ${str}`);
  return run.x;
};

const tile = (budgetCents?: number): AllowanceSummaryGroup => ({
  category: 'Tile',
  items: [
    { name: 'Floor tile', cents: 125000 },
    { name: 'Wall tile', cents: 200000 },
  ],
  ...(budgetCents === undefined ? {} : { budgetCents }),
});
const cabinets: AllowanceSummaryGroup = { category: 'Cabinets', items: [{ name: 'Shaker Door', cents: 45000 }] };

describe('EZD-1618 allowance budget on the selections PDF', () => {
  it('AC-EZD-1618-2: Budget $3,000.00 (in the Budget column) and "Over by $250.00"', async () => {
    const { text, runs } = await lastPage([cabinets, tile(300000)]);
    expect(text).toMatch(/Price Budget/);
    expect(text).toMatch(/Tile.*Total \$3,250\.00 \$3,000\.00 Over by \$250\.00/);
    // The budget sits under the Budget header, the total under Price.
    expect(Math.abs(xOf(runs, '$3,000.00') - xOf(runs, 'Budget'))).toBeLessThan(1);
    expect(Math.abs(xOf(runs, '$3,250.00') - xOf(runs, 'Price'))).toBeLessThan(1);
    expect(xOf(runs, 'Budget')).toBeGreaterThan(xOf(runs, 'Price'));
    // Cabinets has no budget: its Total row has no amount in the Budget column.
    expect(text).toMatch(/Cabinets Shaker Door \$450\.00 Total \$450\.00 Tile/);
  });

  it('AC-EZD-1618-2: with $3,500.00, "Under by $250.00"', async () => {
    const { text, runs } = await lastPage([tile(350000)]);
    expect(text).toMatch(/Total \$3,250\.00 \$3,500\.00 Under by \$250\.00/);
    expect(Math.abs(xOf(runs, '$3,500.00') - xOf(runs, 'Budget'))).toBeLessThan(1);
  });

  it('a category with no budget shows items and total only', async () => {
    const { text } = await lastPage([cabinets]);
    expect(text).toMatch(/Cabinets Shaker Door \$450\.00 Total \$450\.00$/);
    expect(text).not.toContain('Budget');
    expect(text).not.toMatch(/Over by|Under by|On budget/);
  });

  it('the line under a budgeted category', () => {
    expect(budgetLine(325000, 300000)).toBe('Over by $250.00');
    expect(budgetLine(325000, 350000)).toBe('Under by $250.00');
    expect(budgetLine(300000, 300000)).toBe('On budget');
  });

  it("groups take the project's budget by allowance name, ignoring case; a budgeted category with no item is listed", () => {
    const groups = allowanceSummaryGroups({
      items: [
        { id: 'a1', name: 'Wall tile', category: 'tile', allowanceCategory: 'Tile', sell: 2000 },
        { id: 'a2', name: 'Floor tile', category: 'tile', allowanceCategory: 'tile', sell: 1250 },
        { id: 'a3', name: 'Shaker Door', category: 'cabinets', allowanceCategory: 'Cabinets', sell: 450 },
      ],
      categoryAllowance: new Map(),
      snapshotSell: new Map(),
      budgets: new Map([
        ['TILE', 300000],
        ['Lighting', 80000],
      ]),
    });
    expect(groups).toEqual([
      { category: 'Cabinets', items: [{ name: 'Shaker Door', cents: 45000 }] },
      { category: 'Lighting', items: [], budgetCents: 80000 },
      {
        category: 'Tile',
        items: [
          { name: 'Floor tile', cents: 125000 },
          { name: 'Wall tile', cents: 200000 },
        ],
        budgetCents: 300000,
      },
    ]);
  });
});
