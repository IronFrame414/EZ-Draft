// EZD-628 slot · Code rules: Plumbing (2 of 3): the field slot's own test file (EZD-2063, AC-EZD-2063-1). EZD-628 adds the tests of its fields and
// reads here; no shared test checks what this slot holds. These checks hold whether the slot is empty or filled.
import { describe, expect, it } from 'vitest';
import { AUTOMATIC_RULE_READS, CODE_FIELDS } from '../needs-fields';
import { FIELDS } from './fbc-plumbing-2';

describe('EZD-628 field slot', () => {
  it('is EZD-628\'s', () => {
    expect(FIELDS.ticket).toBe('EZD-628');
  });

  it('its fields and reads are taken in by needs-fields.ts, and every read names a declared field', () => {
    const keys = new Set(CODE_FIELDS.map((f) => f.key));
    for (const field of FIELDS.fields) expect(CODE_FIELDS, field.key).toContainEqual(field);
    for (const [ruleId, read] of Object.entries(FIELDS.reads)) {
      expect(AUTOMATIC_RULE_READS[ruleId], ruleId).toEqual(read);
      for (const key of read) expect(keys.has(key), `${ruleId} reads ${key}`).toBe(true);
    }
  });
});

// EZD-628: no new field (EZD-620 declared every Needs data field of P-053 to P-108); the Automatic rules' reads.
describe('EZD-628 Plumbing (2 of 3) fields', () => {
  it('adds no field and declares the reads of P-077 (Water supply) and P-080 (M-106\'s fuel and direct-vent)', () => {
    expect(FIELDS.fields).toEqual([]);
    expect(FIELDS.reads).toEqual({ 'P-077': ['water_supply'], 'P-080': ['fuel', 'direct_vent'] });
  });
});
