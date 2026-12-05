// EZD-632 slot · Code rules: NEC Art. 100-230 (3 of 4): the field slot's own test file (EZD-2063, AC-EZD-2063-1). EZD-632 adds the tests of its fields and
// reads here; no shared test checks what this slot holds. These checks hold whether the slot is empty or filled.
import { describe, expect, it } from 'vitest';
import { AUTOMATIC_RULE_READS, CODE_FIELDS } from '../needs-fields';
import { FIELDS } from './nec-100-230-3';

describe('EZD-632 field slot', () => {
  it('is EZD-632\'s', () => {
    expect(FIELDS.ticket).toBe('EZD-632');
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

// EZD-632: no new field; the garage rules read Vehicle bays and NE2-116 reads Equipment location.
describe('EZD-632 field reads', () => {
  it('NE2-110 and NE2-111 read Vehicle bays; NE2-116 reads Equipment location; no field is added', () => {
    expect(FIELDS.fields).toEqual([]);
    expect(AUTOMATIC_RULE_READS['NE2-110']).toEqual(['vehicle_bays']);
    expect(AUTOMATIC_RULE_READS['NE2-111']).toEqual(['vehicle_bays']);
    expect(AUTOMATIC_RULE_READS['NE2-116']).toEqual(['equipment_location']);
  });
});
