// EZD-637 slot · Code rules: NEC Art. 240-410 (4 of 4): the field slot's own test file (EZD-2063, AC-EZD-2063-1). EZD-637 adds the tests of its fields and
// reads here; no shared test checks what this slot holds. These checks hold whether the slot is empty or filled.
import { describe, expect, it } from 'vitest';
import { AUTOMATIC_RULE_READS, CODE_FIELDS, fieldsForRule } from '../needs-fields';
import { FIELDS } from './nec-240-410-4';

describe('EZD-637 field slot', () => {
  it('is EZD-637\'s', () => {
    expect(FIELDS.ticket).toBe('EZD-637');
  });

  it('its fields and reads are taken in by needs-fields.ts, and every read names a declared field', () => {
    const keys = new Set(CODE_FIELDS.map((f) => f.key));
    for (const field of FIELDS.fields) expect(CODE_FIELDS, field.key).toContainEqual(field);
    for (const [ruleId, read] of Object.entries(FIELDS.reads)) {
      expect(AUTOMATIC_RULE_READS[ruleId], ruleId).toEqual(read);
      for (const key of read) expect(keys.has(key), `${ruleId} reads ${key}`).toBe(true);
    }
  });

  // EZD-637 (assumptions EZD-630 Settled "Values the Automatic rules read", wording row): Mounting on a light, Surface or
  // Recessed; Luminaire type gains Track and Cord-connected; NE3-161 keeps its reads in EZD-630's slot.
  it('EZD-637: declares Mounting on lights and the reads of its Automatic rules', () => {
    expect(FIELDS.fields).toEqual([
      { key: 'mounting', place: [{ type: 'device', kinds: ['recessed_light'] }], input: { kind: 'select', options: ['surface', 'recessed'] } },
    ]);
    expect(Object.keys(FIELDS.reads).sort()).toEqual(['NE3-156', 'NE3-171', 'NE3-176', 'NE3-177', 'NE3-190', 'NE3-194']);
    expect(AUTOMATIC_RULE_READS['NE3-161']).toEqual(['bus_rating', 'fed_from_circuit']);
    expect(FIELDS.reads['NE3-161']).toBeUndefined();
  });

  it('EZD-637: Luminaire type offers Enclosed, Open lamp, Pendant, Track and Cord-connected', () => {
    const type = CODE_FIELDS.find((f) => f.key === 'luminaire_type');
    expect(type?.input).toEqual({ kind: 'select', options: ['enclosed', 'open_lamp', 'pendant', 'track', 'cord_connected'] });
    expect(fieldsForRule('NE3-177').map((f) => f.key)).toEqual(['mounting', 'lamp_type']);
  });
});
