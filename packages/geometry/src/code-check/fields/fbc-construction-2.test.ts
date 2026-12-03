// EZD-622 slot · Code rules: Florida construction chapters (2 of 2): the field slot's own test file (EZD-2063, AC-EZD-2063-1). EZD-622 adds the tests of its fields and
// reads here; no shared test checks what this slot holds. These checks hold whether the slot is empty or filled.
import { describe, expect, it } from 'vitest';
import { AUTOMATIC_RULE_READS, CODE_FIELDS } from '../needs-fields';
import { FIELDS } from './fbc-construction-2';

describe('EZD-622 field slot', () => {
  it('is EZD-622\'s', () => {
    expect(FIELDS.ticket).toBe('EZD-622');
  });

  it('its fields and reads are taken in by needs-fields.ts, and every read names a declared field', () => {
    const keys = new Set(CODE_FIELDS.map((f) => f.key));
    for (const field of FIELDS.fields) expect(CODE_FIELDS, field.key).toContainEqual(field);
    for (const [ruleId, read] of Object.entries(FIELDS.reads)) {
      expect(AUTOMATIC_RULE_READS[ruleId], ruleId).toEqual(read);
      for (const key of read) expect(keys.has(key), `${ruleId} reads ${key}`).toBe(true);
    }
  });

  it('EZD-622 RC-062, RC-064 and RC-071 read the backer type and the equipment location; RC-064 can pass on each of its four listed backers', () => {
    expect(FIELDS.reads).toEqual({
      'RC-062': ['backer_type'],
      'RC-064': ['backer_type'],
      'RC-071': ['equipment_location'],
    });
    const backer = CODE_FIELDS.find((f) => f.key === 'backer_type');
    const options = backer?.input?.kind === 'select' ? backer.input.options : [];
    for (const o of ['glass_mat_gypsum', 'fiber_reinforced_gypsum', 'fiber_cement', 'cement_board']) {
      expect(options, o).toContain(o);
    }
  });
});
