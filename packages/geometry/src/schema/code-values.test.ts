// EZD-620: any object may carry `data.code`, its code data values by field key (code-check/needs-fields.ts). It is
// read beside the type's own schema, so a stored object with or without it stays valid and the version stays.
import { describe, expect, it } from 'vitest';
import { CURRENT_SCHEMA_VERSION, parseStoredObject, type StoredObject } from './index';

const LEVEL = '00000000-0000-4000-8000-00000000a001';
const device = (code?: unknown): StoredObject => ({
  id: '00000000-0000-4000-8000-00000000c001',
  type: 'device',
  schema_version: CURRENT_SCHEMA_VERSION,
  data: {
    geometry: { point: { x: 1, y: 2 } },
    status: 'new',
    level: LEVEL,
    attributes: { kind: 'recessed_light' },
    ...(code === undefined ? {} : { code }),
  },
});

describe('EZD-620 data.code on any object', () => {
  it('an object without code values is read as before', () => {
    const r = parseStoredObject(device());
    expect(r.ok).toBe(true);
    if (r.ok) expect('code' in r.object.data).toBe(false);
  });

  it('yes/no, number and text values are kept', () => {
    const code = { ic_rated: true, luminaire_weight: 4.5, product_approval: 'FL12345' };
    const r = parseStoredObject(device(code));
    expect(r.ok && r.object.data.code).toEqual(code);
  });

  it('refuses a bad key, a non-scalar value, a long text and a bad object body', () => {
    expect(parseStoredObject(device({ 'Bad Key': true })).ok).toBe(false);
    expect(parseStoredObject(device({ ic_rated: { x: 1 } })).ok).toBe(false);
    expect(parseStoredObject(device({ product_approval: 'x'.repeat(201) })).ok).toBe(false);
    expect(parseStoredObject(device([true])).ok).toBe(false);
    const bad = device({ ic_rated: true });
    (bad.data as { attributes: { kind: string } }).attributes.kind = 'nope';
    expect(parseStoredObject(bad).ok).toBe(false);
  });
});
