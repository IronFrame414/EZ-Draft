// EZD-1611c (09i Takeoff rules: "ACT tile ... | Waste 5%", "ACT mains ... | Mains at 4 ft", "Hanger wire | One per 4 ft
// along each main | 4 ft spacing"; vault/build/assumptions/EZD-1611c.md Settled "ACT lines"): the Defaults rows "ACT
// waste" (percent, 5), "ACT main spacing" and "Hanger wire spacing" (lengths, 48"), under Ceilings after ACT minimum
// border, company only and stored as numbers.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { DEFAULTS_REGISTRY, PER_PROJECT_KEYS, STORABLE_KEYS, defaultRow } from './registry';
import { effectiveValue, parseFormValue } from './values';

const migrations = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../../supabase/migrations',
);
const KEYS = ['act_waste', 'act_main_spacing', 'hanger_wire_spacing'] as const;

describe('EZD-1611c ACT takeoff Defaults rows', () => {
  it('sit under Ceilings after ACT minimum border with the formulas table numbers', () => {
    const keys = DEFAULTS_REGISTRY.filter((r) => r.group === 'ceilings').map((r) => r.key);
    const at = keys.indexOf('act_min_border');
    expect(keys.slice(at + 1, at + 4)).toEqual([...KEYS]);
    expect(defaultRow('act_waste')).toMatchObject({
      type: 'percent',
      label: 'office.defaults.row.act_waste',
    });
    expect(defaultRow('act_main_spacing')).toMatchObject({ type: 'length', unit: 'in' });
    expect(defaultRow('hanger_wire_spacing')).toMatchObject({ type: 'length', unit: 'in' });
    expect(effectiveValue('act_waste', {})).toBe(5);
    expect(effectiveValue('act_main_spacing', {})).toBe(48);
    expect(effectiveValue('hanger_wire_spacing', {})).toBe(48);
    expect(effectiveValue('act_waste', { act_waste: 8 })).toBe(8);
    for (const k of KEYS) {
      expect(STORABLE_KEYS, k).toContain(k);
      expect(PER_PROJECT_KEYS, k).not.toContain(k);
    }
    expect(parseFormValue(defaultRow('act_waste')!, '10%')).toEqual({ ok: true, value: 10 });
    expect(parseFormValue(defaultRow('act_waste')!, 'ten').ok).toBe(false);
  });

  it('the newest key-type definition stores them as numbers', () => {
    const newest = readdirSync(migrations)
      .filter((f) => f.endsWith('.sql'))
      .sort()
      .map((f) => readFileSync(path.join(migrations, f), 'utf8'))
      .filter((sql) => sql.includes('function private.defaults_key_type'))
      .at(-1)!;
    const numbers = newest.slice(0, newest.indexOf("then 'number'"));
    for (const k of KEYS) expect(numbers).toContain(`'${k}'`);
  });
});
