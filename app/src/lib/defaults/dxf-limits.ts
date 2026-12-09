// EZD-1702 (11 Performance "DXF size limits are set after testing real architect files"; R24 Still open;
// vault/build/assumptions/EZD-1702.md Settled): the two Defaults values that bound every DXF the app parses, and the
// rule that reads them. The largest file starts at the sources bucket's cap (50 MB, Q-0514), which stays the hard
// ceiling; the most entities starts at the benchmark's 150,000 (11 Budgets). Josh changes both in Settings > Defaults.
// Browser and server; no imports, so the registry and the jobs can both use it.

export const DXF_MAX_MB_KEY = 'dxf_max_mb';
export const DXF_MAX_ENTITIES_KEY = 'dxf_max_entities';

// 1 MB = 1,048,576 bytes, the unit SOURCE_MAX_BYTES (52,428,800 = 50 MB) is counted in.
export const BYTES_PER_MB = 1_048_576;

export const DXF_MAX_MB_DEFAULT = 50;
export const DXF_MAX_MB_MIN = 1;
// The sources bucket's cap (SOURCE_MAX_BYTES): a company can lower the limit, never raise it past the bucket.
export const DXF_MAX_MB_MAX = 50;

export const DXF_MAX_ENTITIES_DEFAULT = 150_000;
export const DXF_MAX_ENTITIES_MIN = 1;
export const DXF_MAX_ENTITIES_MAX = 1_000_000;

export type DxfLimits = { maxMb: number; maxBytes: number; maxEntities: number };

const wholeIn = (v: unknown, min: number, max: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;

/** The company's DXF limits from its stored Defaults (tenant.defaults); a missing or bad value is the default. */
export function dxfLimitsOf(stored: Readonly<Record<string, unknown>>): DxfLimits {
  const mb = stored[DXF_MAX_MB_KEY];
  const entities = stored[DXF_MAX_ENTITIES_KEY];
  const maxMb = wholeIn(mb, DXF_MAX_MB_MIN, DXF_MAX_MB_MAX) ? mb : DXF_MAX_MB_DEFAULT;
  const maxEntities = wholeIn(entities, DXF_MAX_ENTITIES_MIN, DXF_MAX_ENTITIES_MAX)
    ? entities
    : DXF_MAX_ENTITIES_DEFAULT;
  return { maxMb, maxBytes: maxMb * BYTES_PER_MB, maxEntities };
}

/** True when a DXF of this many bytes is over the limit. */
export const dxfTooLarge = (size: number, limits: DxfLimits): boolean => size > limits.maxBytes;

/** True when a DXF with this many entities is over the limit (the limit itself is allowed). */
export const dxfTooManyEntities = (count: number, limits: DxfLimits): boolean => count > limits.maxEntities;

/** Thrown by a DXF reader when the drawing has more entities than the company allows. */
export class DxfEntityLimitError extends Error {
  readonly code = 'too_many_entities';
  constructor(
    readonly entities: number,
    readonly limit: number,
  ) {
    super('too_many_entities');
    this.name = 'DxfEntityLimitError';
  }
}

/**
 * The limit in MB of a start-upload answer that refused a DXF as too large (400 `dxf_too_large`, the routes'
 * `params.limit`), else null. Reads the body, so call it only on a non-201 answer.
 */
export async function dxfTooLargeLimit(res: Response): Promise<number | null> {
  if (res.status !== 400) return null;
  const body = (await res.json().catch(() => null)) as {
    error?: { code?: unknown; params?: { limit?: unknown } };
  } | null;
  const limit = body?.error?.params?.limit;
  return body?.error?.code === 'dxf_too_large' && typeof limit === 'number' ? limit : null;
}

/** Thrown in the browser when the server refused a DXF as larger than the company's limit (MB). */
export class DxfTooLargeRefusal extends Error {
  readonly code = 'dxf_too_large';
  constructor(readonly limit: number) {
    super('dxf_too_large');
    this.name = 'DxfTooLargeRefusal';
  }
}

/** EZD-1702: the reference_convert job's refusal (result `{ refused: 'too_many_entities', entities, limit }`), else null. */
export function entityRefusalOf(result: unknown): { entities: number; limit: number } | null {
  if (typeof result !== 'object' || result === null) return null;
  const r = result as { refused?: unknown; entities?: unknown; limit?: unknown };
  return r.refused === 'too_many_entities' && typeof r.entities === 'number' && typeof r.limit === 'number'
    ? { entities: r.entities, limit: r.limit }
    : null;
}
