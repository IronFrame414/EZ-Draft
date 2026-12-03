// EZD-639 slot · Code rules: NEC Art. 422-820 (2 of 2): the field slot's own test file (EZD-2063, AC-EZD-2063-1). EZD-639 adds the tests of its fields and
// reads here; no shared test checks what this slot holds. These checks hold whether the slot is empty or filled.
import { describe, expect, it } from 'vitest';
import { AUTOMATIC_RULE_READS, CODE_FIELDS } from '../needs-fields';
import { FIELDS } from './nec-422-820-2';

describe('EZD-639 field slot', () => {
  it('is EZD-639\'s', () => {
    expect(FIELDS.ticket).toBe('EZD-639');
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
