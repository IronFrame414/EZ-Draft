// EZD-629 slot · Code rules: Plumbing (3 of 3): the field slot's own test file (EZD-2063, AC-EZD-2063-1). EZD-629 adds the tests of its fields and
// reads here; no shared test checks what this slot holds. These checks hold whether the slot is empty or filled.
import { describe, expect, it } from 'vitest';
import { AUTOMATIC_RULE_READS, CODE_FIELDS, RULE_NEEDS } from '../needs-fields';
import { FIELDS } from './fbc-plumbing-3';

describe('EZD-629 field slot', () => {
  it('is EZD-629\'s', () => {
    expect(FIELDS.ticket).toBe('EZD-629');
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

describe('EZD-629 fields', () => {
  it('adds no field: every value its Needs data rules name is declared already (EZD-620)', () => {
    expect(FIELDS.fields).toEqual([]);
    const keys = new Set(CODE_FIELDS.map((f) => f.key));
    for (const id of ['P-114', 'P-116', 'P-122', 'P-139', 'P-140', 'P-141', 'P-152', 'P-164', 'P-174']) {
      const need = RULE_NEEDS[id];
      expect(Array.isArray(need), id).toBe(true);
      for (const key of need as readonly string[]) expect(keys.has(key), `${id} ${key}`).toBe(true);
    }
  });
});
