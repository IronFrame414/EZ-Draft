// EZD-634 slot · Code rules: NEC Art. 240-410 (1 of 4): the field slot's own test file (EZD-2063, AC-EZD-2063-1). EZD-634 adds the tests of its fields and
// reads here; no shared test checks what this slot holds. These checks hold whether the slot is empty or filled.
import { describe, expect, it } from 'vitest';
import { AUTOMATIC_RULE_READS, CODE_FIELDS } from '../needs-fields';
import { FIELDS } from './nec-240-410-1';

describe('EZD-634 field slot', () => {
  it('is EZD-634\'s', () => {
    expect(FIELDS.ticket).toBe('EZD-634');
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

// EZD-634: the slot adds no field. Every value its rules read is declared already: the Needs data rules' fields in
// ../needs-fields.ts RULE_NEEDS, and NE3-055's Service conductors and material in ./nec-100-230-1.ts, where EZD-630
// declared them for this rule (a read given twice throws).
describe('EZD-634 reads', () => {
  it('declares none of its own; NE3-055 still reads the service conductor fields EZD-630 gave it', () => {
    expect(FIELDS.fields).toEqual([]);
    expect(FIELDS.reads).toEqual({});
    expect(AUTOMATIC_RULE_READS['NE3-055']).toEqual(['service_conductors', 'service_conductor_material']);
  });
});
