// EZD-638 slot · Code rules: NEC Art. 422-820 (1 of 2): the field slot's own test file (EZD-2063, AC-EZD-2063-1). EZD-638 adds the tests of its fields and
// reads here; no shared test checks what this slot holds. These checks hold whether the slot is empty or filled.
import { describe, expect, it } from 'vitest';
import { AUTOMATIC_RULE_READS, CODE_FIELDS } from '../needs-fields';
import { FIELDS } from './nec-422-820-1';

describe('EZD-638 field slot', () => {
  it('is EZD-638\'s', () => {
    expect(FIELDS.ticket).toBe('EZD-638');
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

// EZD-638: its Needs data rules read fields needs-fields.ts already declares, each on the objects the rule looks at.
describe('EZD-638 fields its rules read', () => {
  const place = (key: string) => {
    const f = CODE_FIELDS.find((x) => x.key === key);
    expect(f, key).toBeDefined();
    return JSON.stringify(f!.place);
  };
  it('adds no field of its own', () => {
    expect(FIELDS.fields).toEqual([]);
    expect(FIELDS.reads).toEqual({});
  });
  it('disconnect method on appliances and air handlers, MCA and MOCP on A/C units, GFCI location on receptacles and dishwashers', () => {
    for (const k of ['air_handler', 'water_heater', 'disposal']) expect(place('disconnect_method')).toContain(k);
    for (const k of ['mca', 'mocp']) expect(place(k)).toContain('condenser');
    for (const k of ['receptacle_duplex', 'dishwasher']) expect(place('gfci_location')).toContain(k);
    expect(place('accessible')).toContain('receptacle_duplex');
    expect(place('fan_rated_box')).toContain('ceiling_fan');
    for (const k of ['nameplate_amps', 'nameplate_watts', 'nameplate_volts', 'max_breaker']) expect(place(k)).toContain('dishwasher');
    expect(place('cord_connected')).toContain('disposal');
  });
});
