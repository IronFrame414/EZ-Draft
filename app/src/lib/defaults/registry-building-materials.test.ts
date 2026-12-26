// EZD-3106 (2.5D build spec "Takeoff > Building materials": "Waste factors and spacings are editable defaults in
// settings", drywall "plus waste (default 12%)", studs "length ÷ 16"", paint "coats (default 2) ÷ coverage (default
// 350 SF per gallon)", flooring "default 10% plank, 15% tile on a diagonal"; AC-EZD-3106-1 to -4;
// vault/build/assumptions/EZD-3106.md): the six Defaults rows, their values when nothing is entered, their ranges,
// a company's saved value, and the words of the two new rows, sent by Settings only so no page budget grows.
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { MessageKey } from '../../server/messages/catalog';
import { pageMessages } from '../../server/messages/page-messages';
import { DEFAULTS_REGISTRY, PER_PROJECT_KEYS, STORABLE_KEYS, defaultRow } from './registry';
import { checkValue, effectiveValue, parseFormValue } from './values';

const SIX = ['waste_drywall', 'waste_lvp', 'waste_tile_diagonal', 'stud_spacing', 'paint_coats', 'paint_coverage'];
const row = (k: string) => defaultRow(k)!;
const parse = (k: string, text: string) => parseFormValue(row(k), text);

describe('EZD-3106 waste factors and spacings in Defaults', () => {
  it('AC-EZD-3106-1: a company that has entered nothing reads 12, 10, 15, 16, 2 and 350', () => {
    expect(SIX.map((k) => effectiveValue(k, {}))).toEqual([12, 10, 15, 16, 2, 350]);
    for (const k of SIX) expect(STORABLE_KEYS, k).toContain(k);
  });

  it('the two new rows: diagonal tile waste in Waste factors, stud spacing in Walls, company only', () => {
    expect(row('waste_tile_diagonal')).toMatchObject({ group: 'waste', type: 'percent', unit: '%' });
    expect(row('stud_spacing')).toMatchObject({ group: 'walls', type: 'length_choice', unit: 'in' });
    expect(row('stud_spacing').lengths).toEqual([12, 16, 24]);
    expect(PER_PROJECT_KEYS).not.toContain('waste_tile_diagonal');
    expect(PER_PROJECT_KEYS).not.toContain('stud_spacing');
    // The waste rows stay in their order, with the diagonal tile row after them and before the pattern rows.
    const waste = DEFAULTS_REGISTRY.filter((r) => r.group === 'waste').map((r) => r.key);
    expect(waste.slice(0, 8)).toEqual([
      'waste_tile',
      'waste_lvp',
      'waste_drywall',
      'waste_paint',
      'waste_trim',
      'waste_countertop',
      'waste_tile_diagonal',
      'pattern_straight',
    ]);
  });

  it('AC-EZD-3106-2: each can be changed; a value outside its range is refused with its message', () => {
    expect(parse('waste_drywall', '0')).toEqual({ ok: true, value: 0 });
    expect(parse('waste_lvp', '8%')).toEqual({ ok: true, value: 8 });
    expect(parse('waste_tile_diagonal', '20')).toEqual({ ok: true, value: 20 });
    expect(parse('stud_spacing', '24')).toEqual({ ok: true, value: 24 });
    expect(parse('stud_spacing', '12"')).toEqual({ ok: true, value: 12 });
    expect(parse('paint_coats', '3')).toEqual({ ok: true, value: 3 });
    expect(parse('paint_coverage', '400')).toEqual({ ok: true, value: 400 });

    const refused: [string, string, string][] = [
      ['waste_drywall', '101', 'office.defaults.error.percent'],
      ['waste_lvp', '-1', 'office.defaults.error.percent'],
      ['waste_tile_diagonal', '100.5', 'office.defaults.error.percent'],
      ['stud_spacing', '15', 'office.defaults.error.choice'],
      ['stud_spacing', '0', 'office.defaults.error.choice'],
      ['paint_coats', '6', 'office.defaults.error.paint_coats'],
      ['paint_coverage', '99', 'office.defaults.error.paint_coverage'],
    ];
    for (const [k, text, messageKey] of refused) {
      expect(parse(k, text), `${k} ${text}`).toEqual({ ok: false, messageKey });
    }
    expect(checkValue(row('stud_spacing'), 19.2).ok).toBe(false);
  });

  it("AC-EZD-3106-3: a company's saved value is kept; tile, paint, trim and countertop waste still read as not entered", () => {
    const stored = {
      waste_drywall: 0,
      waste_lvp: 8,
      waste_tile_diagonal: 20,
      stud_spacing: 24,
      paint_coats: 3,
      paint_coverage: 400,
    };
    expect(SIX.map((k) => effectiveValue(k, stored))).toEqual([0, 8, 20, 24, 3, 400]);
    for (const k of ['waste_tile', 'waste_paint', 'waste_trim', 'waste_countertop']) {
      expect(effectiveValue(k, {}), k).toBeNull();
      expect(effectiveValue(k, stored), k).toBeNull();
    }
    for (const k of ['pattern_straight', 'pattern_diagonal', 'pattern_herringbone']) {
      expect(effectiveValue(k, {}), k).toBeNull();
    }
  });
});

// AC-EZD-3106-4 (CLAUDE.md rule 11 "Never raise a budget to pass"; "a page sends only its own messages"): the new
// rows' words are office.takeoff_defaults.*, which Settings sends and the projects and editor pages do not, so
// office.defaults.* (sent by the project pages) gains nothing; and the Settings pages' download budget is still the
// spec's 300 KB (11 Budgets Download size; Q-0586).
describe('EZD-3106 the Defaults page budget is not raised', () => {
  const WORDS: Record<string, string> = {
    'office.takeoff_defaults.row.waste_tile_diagonal': 'Tile on a diagonal',
    'office.takeoff_defaults.row.stud_spacing': 'Stud spacing',
    'office.takeoff_defaults.error.stud_spacing': 'Pick 12", 16" or 24"',
  };

  it('Settings holds the two rows and the stud spacing refusal', () => {
    const m = pageMessages('settings') as Readonly<Record<string, unknown>>;
    for (const [k, text] of Object.entries(WORDS)) expect(m[k as MessageKey], k).toBe(text);
  });

  it('the projects and editor pages hold none of them, and no office.defaults message for the new rows', () => {
    for (const page of ['projects', 'office_entry', 'editor'] as const) {
      const m = pageMessages(page) as Readonly<Record<string, unknown>>;
      for (const k of Object.keys(WORDS)) expect(m[k as MessageKey], `${page} ${k}`).toBeUndefined();
      const own = Object.keys(m).filter(
        (k) => k.endsWith('.waste_tile_diagonal') || k.endsWith('.stud_spacing'),
      );
      expect(own.filter((k) => k.startsWith('office.defaults.')), page).toEqual([]);
    }
  });

  it('the Settings pages keep the 300 KB download budget', async () => {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const budgets = (await import(
      pathToFileURL(path.join(here, '../../../../scripts/perf/budgets.mjs')).href
    )) as { BUDGETS: Readonly<Record<string, { value: number }>> };
    // 300 KB, a kilobyte being 1,000 bytes there (scripts/perf/budgets.mjs KB_BYTES).
    expect(budgets.BUDGETS['download.projects-settings']?.value).toBe(300_000);
  });
});
