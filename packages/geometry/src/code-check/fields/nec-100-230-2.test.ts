// EZD-631 slot · Code rules: NEC Art. 100-230 (2 of 4): the field slot's own test file (EZD-2063, AC-EZD-2063-1). EZD-631 adds the tests of its fields and
// reads here; no shared test checks what this slot holds. These checks hold whether the slot is empty or filled.
import { describe, expect, it } from 'vitest';
import { AUTOMATIC_RULE_READS, CODE_FIELDS } from '../needs-fields';
import { FIELDS } from './nec-100-230-2';

describe('EZD-631 field slot', () => {
  it('is EZD-631\'s', () => {
    expect(FIELDS.ticket).toBe('EZD-631');
  });

  it('its fields and reads are taken in by needs-fields.ts, and every read names a declared field', () => {
    const keys = new Set(CODE_FIELDS.map((f) => f.key));
    for (const field of FIELDS.fields) expect(CODE_FIELDS, field.key).toContainEqual(field);
    for (const [ruleId, read] of Object.entries(FIELDS.reads)) {
      expect(AUTOMATIC_RULE_READS[ruleId], ruleId).toEqual(read);
      for (const key of read) expect(keys.has(key), `${ruleId} reads ${key}`).toBe(true);
    }
  });

  // EZD-631 (EZD-630 Settled "Values the Automatic rules read that no needs string names": "EZD-631 Vehicle bays").
  it('adds Vehicle bays, a whole number on a room, read by NE2-066; NE2-080 reads the receptacle rating', () => {
    expect(FIELDS.fields).toEqual([{ key: 'vehicle_bays', place: [{ type: 'room' }], input: { kind: 'number', unit: 'count', integer: true } }]);
    expect(AUTOMATIC_RULE_READS['NE2-066']).toEqual(['vehicle_bays']);
    expect(AUTOMATIC_RULE_READS['NE2-080']).toEqual(['receptacle_amps']);
  });
});
