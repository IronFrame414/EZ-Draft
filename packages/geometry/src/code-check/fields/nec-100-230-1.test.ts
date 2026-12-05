// EZD-630 slot · Code rules: NEC Art. 100-230 (1 of 4): the field slot's own test file (EZD-2063, AC-EZD-2063-1). EZD-630 adds the tests of its fields and
// reads here; no shared test checks what this slot holds. These checks hold whether the slot is empty or filled.
import { describe, expect, it } from 'vitest';
import { AUTOMATIC_RULE_READS, CODE_FIELDS } from '../needs-fields';
import { FIELDS } from './nec-100-230-1';

describe('EZD-630 field slot', () => {
  it('is EZD-630\'s', () => {
    expect(FIELDS.ticket).toBe('EZD-630');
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

// EZD-630 (vault/build/assumptions/EZD-630.md Settled "Values the Automatic rules read that no needs string names"):
// the panel, circuit fields this ticket adds, each optional on its object.
describe('EZD-630 panel and circuit fields', () => {
  const field = (key: string) => FIELDS.fields.find((f) => f.key === key);
  it('Panel width, Panel depth and Bus rating are numbers on a panel', () => {
    expect(field('panel_width')).toMatchObject({ input: { kind: 'number', unit: 'in' } });
    expect(field('panel_depth')).toMatchObject({ input: { kind: 'number', unit: 'in' } });
    expect(field('bus_rating')).toMatchObject({ input: { kind: 'number', unit: 'amps' } });
    for (const k of ['panel_width', 'panel_depth', 'bus_rating']) expect(field(k)?.place, k).toEqual([{ type: 'panel' }]);
  });

  it('Fed from circuit and Service conductors are typed; their material is Copper or Aluminum', () => {
    expect(field('fed_from_circuit')).toMatchObject({ input: { kind: 'text' } });
    expect(field('service_conductors')).toMatchObject({ input: { kind: 'text' } });
    expect(field('service_conductor_material')).toMatchObject({ input: { kind: 'select', options: ['copper', 'aluminum'] } });
  });

  it('Shares a neutral with is typed on a circuit', () => {
    expect(field('shares_neutral_with')).toMatchObject({ input: { kind: 'text' } });
  });
});
