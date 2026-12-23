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

// EZD-3034 (AC-EZD-3034-4: "a utility_point with sourceCabinetId parses, and every committed sample of earlier schema
// versions still parses"; build spec Device table "sourceCabinetId | id or empty"): the appliance a created point came
// from, on any kind of point, optional and nullable.
describe('EZD-3034 utility point sourceCabinetId', () => {
  const SOURCE = '00000000-0000-4000-8000-000000000201';
  const water = { kind: 'water', volts: null, amps: null };

  it('AC-EZD-3034-4: a water, drain, gas or electric point with sourceCabinetId parses; null and absent too', () => {
    expect(ok(base({ ...water, sourceCabinetId: SOURCE }))).toBe(true);
    expect(ok(base({ kind: 'drain', volts: null, amps: null, sourceCabinetId: SOURCE }))).toBe(
      true,
    );
    expect(ok(base({ kind: 'gas', volts: null, amps: null, sourceCabinetId: SOURCE }))).toBe(true);
    expect(ok(base({ sourceCabinetId: SOURCE }))).toBe(true);
    expect(ok(base({ ...water, sourceCabinetId: null }))).toBe(true);
    expect(ok(base(water))).toBe(true);
  });

  it('AC-EZD-3034-4: a sourceCabinetId that is not a uuid is refused', () => {
    expect(ok(base({ ...water, sourceCabinetId: 'dishwasher' }))).toBe(false);
  });

  it('AC-EZD-3034-4: every committed sample (earlier versions and the current one) still parses', async () => {
    const { readFileSync, readdirSync } = await import('node:fs');
    const path = await import('node:path');
    const { fileURLToPath } = await import('node:url');
    const { CURRENT_SCHEMA_VERSION, parseModelDocument } = await import('.');
    const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'samples');
    const files = readdirSync(dir).filter((f) => /^v\d+\.json$/.test(f));
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) {
      const doc = JSON.parse(readFileSync(path.join(dir, f), 'utf8')) as {
        objects: { schema_version: number }[];
      };
      expect(doc.objects.every((o) => o.schema_version <= CURRENT_SCHEMA_VERSION)).toBe(true);
      expect(parseModelDocument(doc).ok, f).toBe(true);
    }
  });
});
