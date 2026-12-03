// EZD-623 slot · Code rules: Energy Conservation (1 of 1): the field slot's own test file (EZD-2063, AC-EZD-2063-1). EZD-623 adds the tests of its fields and
// reads here; no shared test checks what this slot holds. These checks hold whether the slot is empty or filled.
import { describe, expect, it } from 'vitest';
import type { ModelObject } from '../../schema';
import { AUTOMATIC_RULE_READS, CODE_FIELDS, fieldsForRule, objectCodeFields } from '../needs-fields';
import { FIELDS } from './fbc-energy';

describe('EZD-623 field slot', () => {
  it('is EZD-623\'s', () => {
    expect(FIELDS.ticket).toBe('EZD-623');
  });

  it('its fields and reads are taken in by needs-fields.ts, and every read names a declared field', () => {
    const keys = new Set(CODE_FIELDS.map((f) => f.key));
    for (const field of FIELDS.fields) expect(CODE_FIELDS, field.key).toContainEqual(field);
    for (const [ruleId, read] of Object.entries(FIELDS.reads)) {
      expect(AUTOMATIC_RULE_READS[ruleId], ruleId).toEqual(read);
      for (const key of read) expect(keys.has(key), `${ruleId} reads ${key}`).toBe(true);
    }
  });

  it('EZD-623 a duct run carries its typed length (EN-023, EN-024; Settled "Duct triggers"), shown in its Code section', () => {
    expect(FIELDS.fields).toEqual([{ key: 'duct_length', place: [{ type: 'duct_run' }], input: { kind: 'number', unit: 'ft' } }]);
    const run = { id: 'd', type: 'duct_run', data: { attributes: { kind: 'supply' } } } as unknown as ModelObject;
    expect(objectCodeFields(run).map((f) => f.key)).toContain('duct_length');
  });

  it('EZD-623 EN-061 reads EN-041\'s efficacy and lamp type; EN-023 and EN-024 ask for the duct length', () => {
    expect(FIELDS.reads).toEqual({ 'EN-061': ['efficacy', 'lamp_type'] });
    expect(fieldsForRule('EN-024').map((f) => f.key)).toEqual(['duct_location', 'duct_length']);
    expect(fieldsForRule('EN-023').map((f) => f.key)).toContain('duct_length');
  });
});
