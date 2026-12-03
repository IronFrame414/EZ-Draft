// EZD-635 slot · Code rules: NEC Art. 240-410 (2 of 4): the field slot's own test file (EZD-2063, AC-EZD-2063-1). EZD-635 adds the tests of its fields and
// reads here; no shared test checks what this slot holds. These checks hold whether the slot is empty or filled.
import { describe, expect, it } from 'vitest';
import type { ModelObject } from '../../schema';
import { AUTOMATIC_RULE_READS, CODE_FIELDS, objectCodeFields } from '../needs-fields';
import { FIELDS } from './nec-240-410-2';

describe('EZD-635 field slot', () => {
  it('is EZD-635\'s', () => {
    expect(FIELDS.ticket).toBe('EZD-635');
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

// EZD-635 (assumptions EZD-635 Settled rows 1 and 2): the box material on every box device (NE3-067's fill reads it
// through NE3-068), and the fan-rated box on a ceiling light (NE3-082); NE3-099 reads the circuit's wiring method.
describe('EZD-635 fields', () => {
  const obj = (type: string, kind: string): ModelObject =>
    ({ id: 'x', type, data: { attributes: { kind } } }) as unknown as ModelObject;
  const keys = (o: ModelObject) => objectCodeFields(o).map((f) => f.key);

  it('declares the box material and the ceiling light’s fan-rated box, and the reads of NE3-068, NE3-082, NE3-099', () => {
    expect(FIELDS.fields.map((f) => [f.key, f.input])).toEqual([
      ['box_material', { kind: 'select', options: ['nonmetallic', 'metal'] }],
      ['light_fan_rated_box', { kind: 'yes_no' }],
    ]);
    expect(FIELDS.reads).toEqual({
      'NE3-068': ['box_material'],
      'NE3-082': ['light_fan_rated_box'],
      'NE3-099': ['wiring_method'],
    });
  });

  it('the inspector shows the box material on box devices and the fan-rated box on ceiling lights only', () => {
    expect(keys(obj('device', 'receptacle_duplex'))).toContain('box_material');
    expect(keys(obj('device', 'recessed_light'))).toEqual(expect.arrayContaining(['box_material', 'light_fan_rated_box']));
    expect(keys(obj('device', 'receptacle_duplex'))).not.toContain('light_fan_rated_box');
    expect(keys(obj('device', 'data'))).not.toContain('box_material');
  });
});
