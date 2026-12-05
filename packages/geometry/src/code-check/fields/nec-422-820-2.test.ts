// EZD-639 slot · Code rules: NEC Art. 422-820 (2 of 2): the field slot's own test file (EZD-2063, AC-EZD-2063-1). EZD-639 adds the tests of its fields and
// reads here; no shared test checks what this slot holds. These checks hold whether the slot is empty or filled.
import { describe, expect, it } from 'vitest';
import { AUTOMATIC_RULE_READS, CODE_FIELDS, objectCodeFields } from '../needs-fields';
import { FIELDS } from './nec-422-820-2';

describe('EZD-639 field slot', () => {
  it("is EZD-639's", () => {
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

describe('EZD-639 Hydromassage (jetted) on a tub (EZD-630 Settled "Values the Automatic rules read")', () => {
  it('is a yes or no field on tubs, read by NE4-098 and NE4-099', () => {
    expect(FIELDS.fields).toEqual([
      {
        key: 'hydromassage',
        place: [{ type: 'fixture', kinds: ['tub'] }],
        input: { kind: 'yes_no' },
      },
    ]);
    expect(FIELDS.reads).toEqual({ 'NE4-098': ['hydromassage'], 'NE4-099': ['hydromassage'] });
  });

  it('the inspector shows it on a tub and not on a toilet', () => {
    const fixture = (kind: string) =>
      ({ id: 'a', type: 'fixture', data: { attributes: { kind } } }) as unknown as Parameters<
        typeof objectCodeFields
      >[0];
    expect(objectCodeFields(fixture('tub')).map((f) => f.key)).toContain('hydromassage');
    expect(objectCodeFields(fixture('toilet')).map((f) => f.key)).not.toContain('hydromassage');
  });
});
