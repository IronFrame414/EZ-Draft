// EZD-625 slot · Code rules: Mechanical (2 of 2): the field slot's own test file (EZD-2063, AC-EZD-2063-1). EZD-625 adds the tests of its fields and
// reads here; no shared test checks what this slot holds. These checks hold whether the slot is empty or filled.
import { describe, expect, it } from 'vitest';
import { AUTOMATIC_RULE_READS, CODE_FIELDS } from '../needs-fields';
import { FIELDS } from './fbc-mechanical-2';

describe('EZD-625 field slot', () => {
  it('is EZD-625\'s', () => {
    expect(FIELDS.ticket).toBe('EZD-625');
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

describe('EZD-625 fields and reads', () => {
  it('adds the cooking surface height on a range or cooktop (inches), read by M-100; M-071 reads the fan airflow', () => {
    expect(FIELDS.fields.map((f) => [f.key, f.place, f.input])).toEqual([
      ['cooking_surface_height', [{ type: 'fixture', kinds: ['range', 'cooktop'] }], { kind: 'number', unit: 'in' }],
    ]);
    expect(FIELDS.reads).toEqual({ 'M-071': ['fan_cfm'], 'M-100': ['cooking_surface_height'] });
  });
});
