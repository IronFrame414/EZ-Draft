// EZD-630 (vault/build/assumptions/EZD-630.md Settled "Which circuit an appliance or HVAC unit is on"): an electric
// utility point may name its circuit and protection; both optional, so a stored point without them stays valid.
import { describe, expect, it } from 'vitest';
import { utilityPointDataSchema } from './utility-point';

const CIRCUIT = '00000000-0000-4000-8000-000000000101';
const base = (attributes: Record<string, unknown>) => ({
  geometry: { point: { x: 0, y: 0 } },
  status: 'new',
  level: '11111111-1111-4111-8111-111111111111',
  attributes: { kind: 'electric', volts: 240, amps: 30, servesObjectId: null, ...attributes },
});
const ok = (d: unknown) => utilityPointDataSchema.safeParse(d).success;

describe('EZD-630 electric utility point circuit and protection', () => {
  it('a stored point without them stays valid', () => {
    expect(ok(base({}))).toBe(true);
  });

  it('an electric point takes a circuit and a protection, each nullable', () => {
    expect(ok(base({ circuit: CIRCUIT, protection: 'gfci' }))).toBe(true);
    expect(ok(base({ circuit: null, protection: null }))).toBe(true);
    expect(ok(base({ protection: 'tamper' }))).toBe(false);
    expect(ok(base({ circuit: 'not-a-uuid' }))).toBe(false);
  });

  it('a gas, water or drain point takes neither', () => {
    const gas = { kind: 'gas', volts: null, amps: null };
    expect(ok(base(gas))).toBe(true);
    expect(ok(base({ ...gas, circuit: CIRCUIT }))).toBe(false);
    expect(ok(base({ ...gas, protection: 'gfci' }))).toBe(false);
  });
});
