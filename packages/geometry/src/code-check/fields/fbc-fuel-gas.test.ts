// EZD-626 slot · Code rules: Fuel gas (1 of 1): the field slot's own test file (EZD-2063, AC-EZD-2063-1). EZD-626 adds the tests of its fields and
// reads here; no shared test checks what this slot holds. These checks hold whether the slot is empty or filled.
import { describe, expect, it } from 'vitest';
import type { ModelObject } from '../../schema';
import { AUTOMATIC_RULE_READS, CODE_FIELDS, objectCodeFields } from '../needs-fields';
import { FIELDS } from './fbc-fuel-gas';

describe('EZD-626 field slot', () => {
  it('is EZD-626\'s', () => {
    expect(FIELDS.ticket).toBe('EZD-626');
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

describe('EZD-626 fields and reads', () => {
  it('adds the protection above a range or cooktop, read by G-090 with the cooking surface height; G-075 reads the dryer type and termination', () => {
    expect(FIELDS.fields.map((f) => [f.key, f.place, f.input])).toEqual([
      [
        'cooking_top_protection',
        [{ type: 'fixture', kinds: ['range', 'cooktop'] }],
        { kind: 'select', options: ['none', 'millboard', 'metal_hood', 'listed_appliance_above'] },
      ],
    ]);
    expect(FIELDS.reads).toEqual({
      'G-075': ['dryer_type', 'exhaust_termination'],
      'G-090': ['cooking_surface_height', 'cooking_top_protection'],
    });
  });

  it('the inspector shows the protection on a range and a cooktop, and not on a dryer', () => {
    const unit = (kind: string) =>
      ({
        id: '00000000-0000-4000-8000-000000000001',
        type: 'fixture',
        data: {
          geometry: { center: { x: 0, y: 0 }, axis: { x: 1, y: 0 } },
          status: 'new',
          level: 'f1',
          attributes: { kind, width: 30, depth: 26 },
        },
      }) as unknown as ModelObject;
    const keys = (kind: string) => objectCodeFields(unit(kind)).map((f) => f.key);
    expect(keys('range')).toContain('cooking_top_protection');
    expect(keys('cooktop')).toContain('cooking_top_protection');
    expect(keys('dryer')).not.toContain('cooking_top_protection');
  });
});
