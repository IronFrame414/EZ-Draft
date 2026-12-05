// EZD-633 slot · Code rules: NEC Art. 100-230 (4 of 4): the field slot's own test file (EZD-2063, AC-EZD-2063-1). EZD-633 adds the tests of its fields and
// reads here; no shared test checks what this slot holds. These checks hold whether the slot is empty or filled.
import { describe, expect, it } from 'vitest';
import { AUTOMATIC_RULE_READS, CODE_FIELDS } from '../needs-fields';
import { FIELDS } from './nec-100-230-4';

describe('EZD-633 field slot', () => {
  it('is EZD-633\'s', () => {
    expect(FIELDS.ticket).toBe('EZD-633');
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

// EZD-633: no new field; NE2-126 reads Equipment location, and the feeder and service rules keep EZD-630's reads.
describe('EZD-633 field reads', () => {
  it('NE2-126 reads Equipment location; NE2-127, 128 read Fed from circuit and NE2-160 the service conductors', () => {
    expect(FIELDS.fields).toEqual([]);
    expect(AUTOMATIC_RULE_READS['NE2-126']).toEqual(['equipment_location']);
    expect(AUTOMATIC_RULE_READS['NE2-127']).toEqual(['fed_from_circuit']);
    expect(AUTOMATIC_RULE_READS['NE2-128']).toEqual(['fed_from_circuit']);
    expect(AUTOMATIC_RULE_READS['NE2-160']).toEqual(['service_conductors', 'service_conductor_material']);
  });
});
