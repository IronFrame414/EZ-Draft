// EZD-616 slot · Code rules: Florida Residential Ch. 3 (3 of 4): the field slot's own test file (EZD-2063, AC-EZD-2063-1). EZD-616 adds the tests of its fields and
// reads here; no shared test checks what this slot holds. These checks hold whether the slot is empty or filled.
import { describe, expect, it } from 'vitest';
import { AUTOMATIC_RULE_READS, CODE_FIELDS } from '../needs-fields';
import { FIELDS } from './fbc-residential-ch3-3';

describe('EZD-616 field slot', () => {
  it('is EZD-616\'s', () => {
    expect(FIELDS.ticket).toBe('EZD-616');
  });

  it('its fields and reads are taken in by needs-fields.ts, and every read names a declared field', () => {
    const keys = new Set(CODE_FIELDS.map((f) => f.key));
    for (const field of FIELDS.fields) expect(CODE_FIELDS, field.key).toContainEqual(field);
    for (const [ruleId, read] of Object.entries(FIELDS.reads)) {
      expect(AUTOMATIC_RULE_READS[ruleId], ruleId).toEqual(read);
      for (const key of read) expect(keys.has(key), `${ruleId} reads ${key}`).toBe(true);
    }
  });

  // EZD-616 Settled rows "Exterior wall and exterior opening" and "Values that Automatic rules read but no needs string
  // names": the per-wall Exterior wall value, an escape window's net clear height and width, a door's clear width and
  // height and the Required egress door tick. Grade-floor opening: assumptions EZD-616 Open (R3-082's 5.0 sq ft).
  it('EZD-616 declares the wall, window and door values its Automatic rules read, on those objects only', () => {
    const places = Object.fromEntries(
      FIELDS.fields.map((f) => [f.key, (f.place as readonly { type: string; kinds?: readonly string[] }[]).map((t) => [t.type, ...(t.kinds ?? [])].join(':'))]),
    );
    expect(places).toEqual({
      exterior_wall: ['wall'],
      net_clear_height: ['opening:window'],
      net_clear_width: ['opening:window'],
      grade_floor_opening: ['opening:window'],
      clear_width: ['opening:door'],
      clear_height: ['opening:door'],
      required_egress_door: ['opening:door'],
    });
    expect(Object.keys(FIELDS.reads).sort()).toEqual(['R3-080', 'R3-082', 'R3-083', 'R3-084', 'R3-087', 'R3-089', 'R3-090']);
  });
});
