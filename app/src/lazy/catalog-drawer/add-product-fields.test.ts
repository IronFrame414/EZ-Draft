// EZD-1605 (AC-EZD-1605-1 "Add to catalog stays disabled until each amber and red field is confirmed"; S09 Decision 3
// "Green fields count as confirmed ... Amber and red fields each need a tap (or an edit)"; Decision 4 "Sell price =
// Cost x (1 + markup)"; Validation "Dimension fields accept the plan doc length formats ... fractions to 1/16"";
// vault/build/assumptions/EZD-1605.md Settled rows). Expected values: the EZD-1603 recording's read (size amber, lead
// time red, the other six green; cost $289.00), the Settled worked example (cost 100.00, markup 35 → 135.00), the lead
// time rule ("Ships in 2–4 days" → 4, weeks × 7, "In stock" → 0) and Q-0561 lengths (2 1/4" = 2.25).
import { describe, expect, it } from 'vitest';
import type { CatalogRead } from '../../lib/catalog/catalog-read';
import {
  canAdd,
  confirmRow,
  draftSellCents,
  editCategory,
  editField,
  fieldProblem,
  hasApplianceRows,
  initialDraft,
  leadDays,
  newItem,
  parseMoneyCents,
  parseSize,
  parseTwo,
  rowLevel,
  rowsToConfirm,
  sellCents,
  type MoneyView,
} from './add-product-fields';

const READ: CatalogRead = {
  id: 'r1',
  mode: 'link',
  sourceUrl: 'https://www.larkspur.example/kitchen/faucets/pull-down-kitchen-faucet-7594-mb',
  fields: {
    name: 'Pull-down kitchen faucet, 1 handle',
    brand: 'Larkspur',
    model: '7594-MB',
    width: 2.25,
    depth: 9.75,
    height: 17.5,
    finish: 'Matte black',
    leadTime: 'Ships in 2–4 days',
    category: 'plumbing_fixtures',
    subcategory: 'faucet',
  },
  confidence: {
    name: { level: 'high', reason: null },
    brand: { level: 'high', reason: null },
    model: { level: 'high', reason: null },
    size: { level: 'check', reason: 'Depth read as spout reach' },
    finish: { level: 'high', reason: null },
    price: { level: 'high', reason: null },
    leadTime: { level: 'guess', reason: 'From banner, not spec table' },
    category: { level: 'high', reason: null },
  },
  thumbUrl: null,
  pageCost: 289,
};

const ALL: MoneyView = { cost: true, sell: true };
const NONE: MoneyView = { cost: false, sell: false };

describe('EZD-1605 field confirmation', () => {
  it('starts from the read: the board values and its levels', () => {
    const d = initialDraft(READ);
    expect(d.values.size).toBe('2 1/4 × 9 3/4 × 17 1/2');
    expect(d.values.price).toBe('$289.00');
    expect(d.values.sourceUrl).toBe(READ.sourceUrl);
    expect(rowLevel(d, 'size')).toBe('check');
    expect(rowLevel(d, 'leadTime')).toBe('guess');
    expect(rowLevel(d, 'name')).toBe('high');
  });

  it('AC-EZD-1605-1: Add stays disabled until each amber and red field is confirmed', () => {
    let d = initialDraft(READ);
    expect(rowsToConfirm(d, ALL)).toEqual(['size', 'leadTime']);
    expect(canAdd(d, ALL)).toBe(false);
    d = confirmRow(d, 'size');
    expect(rowsToConfirm(d, ALL)).toEqual(['leadTime']);
    expect(canAdd(d, ALL)).toBe(false);
    d = confirmRow(d, 'leadTime');
    expect(rowsToConfirm(d, ALL)).toEqual([]);
    expect(canAdd(d, ALL)).toBe(true);
  });

  it('an edit confirms its row; green rows need nothing', () => {
    let d = initialDraft(READ);
    d = editField(d, 'leadTime', 'Ships in 1–2 weeks');
    d = editField(d, 'size', '2 1/4 × 9 × 17 1/2');
    expect(rowsToConfirm(d, ALL)).toEqual([]);
    expect(canAdd(d, ALL)).toBe(true);
  });

  it('a red row that was a guess for every field blocks Add, and the read with no confidence counts as a guess', () => {
    const d = initialDraft({ ...READ, confidence: {} });
    expect(rowsToConfirm(d, ALL)).toEqual(['name', 'brand', 'model', 'size', 'finish', 'price', 'leadTime', 'category']);
    expect(canAdd(d, ALL)).toBe(false);
  });

  it('an empty field has no dot and needs no confirm', () => {
    const d = editField(initialDraft(READ), 'finish', '');
    expect(rowLevel(d, 'finish')).toBeNull();
    const blank = initialDraft({ ...READ, fields: { ...READ.fields, leadTime: null } });
    expect(rowLevel(blank, 'leadTime')).toBeNull();
    // A value typed into a row the read left empty has no dot either.
    expect(rowLevel(editField(blank, 'leadTime', 'In stock'), 'leadTime')).toBeNull();
    expect(rowsToConfirm(blank, ALL)).toEqual(['size']);
  });

  it('a hidden Price row needs no confirm (no See company costs)', () => {
    const d = initialDraft({ ...READ, pageCost: undefined, confidence: { ...READ.confidence, price: { level: 'guess', reason: null } } });
    expect(rowsToConfirm(confirmRow(confirmRow(d, 'size'), 'leadTime'), NONE)).toEqual([]);
  });

  it('Name and Category are required', () => {
    const ok = confirmRow(confirmRow(initialDraft(READ), 'size'), 'leadTime');
    expect(canAdd(editField(ok, 'name', '  '), ALL)).toBe(false);
    expect(canAdd(editCategory(ok, null), ALL)).toBe(false);
    // A new category confirms the row and clears the sub-category.
    const moved = editCategory(ok, 'appliances');
    expect(moved.values.subcategory).toBe('');
    expect(canAdd(moved, ALL)).toBe(true);
  });

  it('a value that cannot be read blocks Add', () => {
    const ok = confirmRow(confirmRow(initialDraft(READ), 'size'), 'leadTime');
    expect(fieldProblem(editField(ok, 'size', '2 1/4 × 9'), 'size')).toBe('length');
    expect(canAdd(editField(ok, 'size', 'wide'), ALL)).toBe(false);
    expect(canAdd(editField(ok, 'price', '$2x9'), ALL)).toBe(false);
    expect(canAdd(editField(ok, 'markup', '-5'), ALL)).toBe(false);
    expect(canAdd(editField(ok, 'roughIn', '8 x'), ALL)).toBe(true);
    expect(canAdd(editField(ok, 'roughIn', '8 x deep'), ALL)).toBe(false);
  });

  it('lengths take the Q-0561 formats and fractions to 1/16"', () => {
    expect(parseSize('2 1/4 × 9 3/4 × 17 1/2')).toEqual([2.25, 9.75, 17.5]);
    expect(parseSize(`36" x 2' x 34 1/2"`)).toEqual([36, 24, 34.5]);
    expect(parseSize('30 × — × 36')).toEqual([30, null, 36]);
    expect(parseSize(`1'6.5" x 1 x 1`)).toEqual([18.5, 1, 1]);
    expect(parseSize('')).toEqual([null, null, null]);
    expect(parseTwo('22 × 16 1/16')).toEqual([22, 16.0625]);
  });

  it('S09 Decision 4: sell = cost × (1 + markup), half up to the cent; no markup is "—"', () => {
    expect(sellCents(10000, 35)).toBe(13500);
    expect(sellCents(28900, 35)).toBe(39015);
    // 0.25 × 1.1 = 0.275 → 0.28 (half up).
    expect(sellCents(25, 10)).toBe(28);
    let d = editField(initialDraft(READ), 'price', '100.00');
    expect(draftSellCents(d)).toBeNull();
    d = editField(d, 'markup', '35');
    expect(draftSellCents(d)).toBe(13500);
    expect(parseMoneyCents('$1,250.00')).toBe(125000);
    expect(parseMoneyCents('289.5')).toBe(28950);
  });

  it('lead time days: upper end of a range, weeks × 7, In stock 0, else none', () => {
    expect(leadDays('Ships in 2–4 days')).toBe(4);
    expect(leadDays('2-3 weeks')).toBe(21);
    expect(leadDays('Ships in 5 business days')).toBe(5);
    expect(leadDays('In stock')).toBe(0);
    expect(leadDays('Call for availability')).toBeNull();
  });

  it('appliance rows: Appliances, and Plumbing fixtures of a fixture kind', () => {
    expect(hasApplianceRows('appliances', '')).toBe(true);
    expect(hasApplianceRows('plumbing_fixtures', 'disposal')).toBe(true);
    expect(hasApplianceRows('plumbing_fixtures', 'water_heater')).toBe(true);
    expect(hasApplianceRows('plumbing_fixtures', 'faucet')).toBe(false);
    expect(hasApplianceRows('lighting', '')).toBe(false);
  });

  it('the item to save: decimal inches, lead days, install specs; money only when seen', () => {
    let d = confirmRow(confirmRow(initialDraft(READ), 'size'), 'leadTime');
    d = editField(d, 'markup', '35');
    d = editField(d, 'roughIn', '8 × 4');
    const all = newItem(d, ALL, READ.confidence)!;
    expect(all).toMatchObject({
      name: 'Pull-down kitchen faucet, 1 handle',
      category: 'plumbing_fixtures',
      subcategory: 'faucet',
      width: 2.25,
      depth: 9.75,
      height: 17.5,
      unitCost: 289,
      markupPct: 35,
      sellPrice: 390.15,
      leadTimeText: 'Ships in 2–4 days',
      leadTimeDays: 4,
      installSpecs: { roughIn: { width: 8, depth: 4 } },
    });
    const none = newItem(d, NONE, READ.confidence)!;
    expect('unitCost' in none).toBe(false);
    expect('sellPrice' in none).toBe(false);
    expect('markupPct' in none).toBe(false);
    expect(newItem(initialDraft(READ), ALL, READ.confidence)).toBeNull();
  });

  it('a disposal saves its volts, amps and utilities', () => {
    let d = editCategory(confirmRow(confirmRow(initialDraft(READ), 'size'), 'leadTime'), 'plumbing_fixtures');
    d = editField(d, 'subcategory', 'disposal');
    d = { ...editField(d, 'amps', '7.5'), volts: '120', utilities: { gas: false, water: false, drain: true } };
    expect(newItem(d, ALL, {})!.installSpecs).toEqual({ volts: 120, amps: 7.5, gas: false, water: false, drain: true });
    expect(canAdd(editField(d, 'amps', '0'), ALL)).toBe(false);
  });
});
