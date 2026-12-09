// EZD-1702 (11 Performance "DXF size limits"; AC-EZD-1702-1; vault/build/assumptions/EZD-1702.md Settled): the two
// Defaults values, the rule that reads them, the raw entity count and the browser's readers of a refusal. Expected
// numbers come from the settled row (50 MB, the sources cap Q-0514 = 52,428,800 bytes; 150,000 entities, 11 Budgets),
// and the entity counts from the fixtures' hand-written expected files and the benchmark's declaration (1,500 units of
// 100 entities), never from running the code.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { checkDxfEntities, countDxfEntities, readDxf } from '../../server/jobs/polycam-dxf/read-dxf';
import { generateBenchmarkDxf } from '../../server/references/benchmark-dxf';
import { SOURCE_MAX_BYTES } from '../storage/source-file-kinds';
import { checkValue } from './values';
import { DEFAULTS_REGISTRY, STORABLE_KEYS, defaultRow } from './registry';
import {
  DxfEntityLimitError,
  dxfLimitsOf,
  dxfTooLarge,
  dxfTooLargeLimit,
  dxfTooManyEntities,
  entityRefusalOf,
} from './dxf-limits';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const fixture = (name: string) => readFileSync(path.join(repo, 'fixtures/synthetic', name), 'utf8');
const expectedCount = (name: string) =>
  (JSON.parse(fixture(`${name}.expected.json`)) as { entityCount: number }).entityCount;

describe('EZD-1702 DXF limits in Defaults', () => {
  it('has the two company rows with the settled starting values', () => {
    expect(defaultRow('dxf_max_mb')).toMatchObject({
      group: 'integrations',
      type: 'count',
      unit: 'MB',
      default: 50,
      perProject: false,
    });
    expect(defaultRow('dxf_max_entities')).toMatchObject({
      group: 'integrations',
      type: 'count',
      default: 150000,
      perProject: false,
    });
    expect(STORABLE_KEYS).toEqual(expect.arrayContaining(['dxf_max_mb', 'dxf_max_entities']));
    expect(DEFAULTS_REGISTRY.filter((r) => r.key.startsWith('dxf_max_'))).toHaveLength(2);
  });

  it('keeps the largest file at or under the sources cap (Q-0514, the hard ceiling)', () => {
    const row = defaultRow('dxf_max_mb')!;
    expect(checkValue(row, 50).ok).toBe(true);
    expect(checkValue(row, 1).ok).toBe(true);
    expect(checkValue(row, 51).ok).toBe(false);
    expect(checkValue(row, 0).ok).toBe(false);
    expect(checkValue(row, 1.5).ok).toBe(false);
    expect(dxfLimitsOf({}).maxBytes).toBe(SOURCE_MAX_BYTES);
  });

  it('takes the fixture values (1 MB, one under the benchmark count) and refuses a bad entity limit', () => {
    const row = defaultRow('dxf_max_entities')!;
    expect(checkValue(row, 149999).ok).toBe(true);
    expect(checkValue(row, 0).ok).toBe(false);
    expect(checkValue(row, '150000').ok).toBe(false);
  });

  it('reads the stored values, and the defaults for missing or bad ones', () => {
    expect(dxfLimitsOf({})).toEqual({ maxMb: 50, maxBytes: 52428800, maxEntities: 150000 });
    expect(dxfLimitsOf({ dxf_max_mb: 1, dxf_max_entities: 149999 })).toEqual({
      maxMb: 1,
      maxBytes: 1048576,
      maxEntities: 149999,
    });
    expect(dxfLimitsOf({ dxf_max_mb: 80, dxf_max_entities: -3 })).toEqual({
      maxMb: 50,
      maxBytes: 52428800,
      maxEntities: 150000,
    });
  });

  it('allows the limit itself and refuses one over it', () => {
    const limits = dxfLimitsOf({ dxf_max_mb: 1, dxf_max_entities: 10 });
    expect(dxfTooLarge(1048576, limits)).toBe(false);
    // The settled fixture: a 1.1 MB file against 1 MB.
    expect(dxfTooLarge(Math.round(1.1 * 1048576), limits)).toBe(true);
    expect(dxfTooManyEntities(10, limits)).toBe(false);
    expect(dxfTooManyEntities(11, limits)).toBe(true);
  });
});

describe('EZD-1702 entity count', () => {
  it('counts the fixtures as their expected files declare', () => {
    expect(countDxfEntities(fixture('room-12x10.dxf'))).toBe(expectedCount('room-12x10.dxf'));
    // Model space and both layouts; the second layout's entities sit in its *Paper_Space0 block.
    expect(countDxfEntities(fixture('architect-plan.dxf'))).toBe(expectedCount('architect-plan.dxf'));
  });

  it('counts the benchmark reference as 150,000 (1,500 units of 100)', () => {
    expect(countDxfEntities(generateBenchmarkDxf())).toBe(150000);
  });

  it('refuses a drawing over the limit with its count and the limit, and lets the limit itself through', () => {
    const text = fixture('room-12x10.dxf');
    expect(() => checkDxfEntities(text, 22)).not.toThrow();
    expect(() => checkDxfEntities(text, 21)).toThrow(DxfEntityLimitError);
    try {
      checkDxfEntities(text, 21);
    } catch (e) {
      expect(e).toMatchObject({ code: 'too_many_entities', entities: 22, limit: 21 });
    }
    const bytes = new TextEncoder().encode(text);
    expect(() => readDxf(bytes, { maxEntities: 21 })).toThrow(DxfEntityLimitError);
    expect(readDxf(bytes, { maxEntities: 22 }).lines.length).toBeGreaterThan(0);
  });
});

describe('EZD-1702 browser readers', () => {
  const answer = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

  it('reads the limit of a dxf_too_large refusal, and nothing else', async () => {
    expect(
      await dxfTooLargeLimit(
        answer(400, { error: { code: 'dxf_too_large', message_key: 'error.invalid_input', params: { limit: 1 } } }),
      ),
    ).toBe(1);
    expect(await dxfTooLargeLimit(answer(400, { error: { code: 'invalid_input' } }))).toBeNull();
    expect(await dxfTooLargeLimit(answer(500, { error: { code: 'dxf_too_large', params: { limit: 1 } } }))).toBeNull();
  });

  it('reads the reference job refusal', () => {
    expect(entityRefusalOf({ refused: 'too_many_entities', entities: 150000, limit: 149999 })).toEqual({
      entities: 150000,
      limit: 149999,
    });
    expect(entityRefusalOf({ referenceDrawingId: 'x', status: 'ready' })).toBeNull();
    expect(entityRefusalOf(null)).toBeNull();
  });
});
