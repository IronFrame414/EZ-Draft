// EZD-1602 (vault/build/assumptions/EZD-1602.md Settled "Pointers owed to EZD-1602 by earlier tickets": (a) a countertop
// cutout over a fixture with a catalog item reads install_specs.cutout W × D; (b) the load calc's catalog step reads
// the linked item's install_specs volts and amps; S09:54 "load calc reads ratings from catalog specs first, then
// standard defaults"): the install specs the plan reads from the company catalog, by item id. Read from
// GET /api/catalog?view=specs (View projects; no money). Browser and server.
// The page keeps one copy (`sharedCatalogSpecs`); until it answers, or when it fails, the map is empty and linked
// objects read as unlinked (the fixture's own W × D, the appliance default).

/** One item's specs; a field is absent when not on record. */
export type CatalogSpec = {
  cutout?: { width: number | null; depth: number | null };
  volts?: 120 | 240;
  amps?: number;
  /** EZD-2179: a tile item's SF per box (09i Floor tile "the catalog item's coverage per box"). */
  boxCoverage?: number;
};
export type CatalogSpecs = Readonly<Record<string, CatalogSpec>>;

export const CATALOG_SPECS_URL = '/api/catalog?view=specs';

const finitePos = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;
const lenOrNull = (v: unknown): number | null => (finitePos(v) ? v : null);

/** The specs the plan reads from an install_specs value; null when it holds none of them. */
export function catalogSpecOf(raw: unknown): CatalogSpec | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const out: CatalogSpec = {};
  if (typeof o.cutout === 'object' && o.cutout !== null) {
    const c = o.cutout as Record<string, unknown>;
    const cut = { width: lenOrNull(c.width), depth: lenOrNull(c.depth) };
    if (cut.width !== null || cut.depth !== null) out.cutout = cut;
  }
  if (o.volts === 120 || o.volts === 240) out.volts = o.volts;
  if (finitePos(o.amps)) out.amps = o.amps;
  if (finitePos(o.boxCoverage)) out.boxCoverage = o.boxCoverage;
  return Object.keys(out).length === 0 ? null : out;
}

const lower = (s: string) => s.toLowerCase();

/** The linked item's spec; null for no link or an item with none. */
export function specFor(
  specs: CatalogSpecs,
  itemId: string | null | undefined,
): CatalogSpec | null {
  if (typeof itemId !== 'string' || itemId === '') return null;
  return specs[lower(itemId)] ?? null;
}

/** The key the load calc's defaults map holds an item's rating under (VA = volts × amps). */
export const catalogRatingKey = (itemId: string) => `catalog:${lower(itemId)}`;

/** The ratings of the items with both volts and amps, keyed for the load calc's defaults map. */
export function catalogRatings(specs: CatalogSpecs): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [id, s] of Object.entries(specs)) {
    if (s.volts !== undefined && s.amps !== undefined) out[catalogRatingKey(id)] = s.volts * s.amps;
  }
  return out;
}

/** EZD-2179: SF per box of each item that has one, by lower-case id, for the takeoff's tile box counts. */
export function tileBoxCoverage(specs: CatalogSpecs): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [id, s] of Object.entries(specs)) if (s.boxCoverage !== undefined) out[lower(id)] = s.boxCoverage;
  return out;
}

export type CatalogSpecsSource = {
  get(): CatalogSpecs;
  subscribe(listener: () => void): () => void;
  /** Reads the specs (one read at a time); resolves to the map, the last one known on a failed read. */
  load(): Promise<CatalogSpecs>;
};

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;
const EMPTY: CatalogSpecs = Object.freeze({});

export function createCatalogSpecs(fetchImpl: Fetch): CatalogSpecsSource {
  let current: CatalogSpecs = EMPTY;
  let reading: Promise<CatalogSpecs> | null = null;
  const listeners = new Set<() => void>();
  const read = async (): Promise<CatalogSpecs> => {
    try {
      const res = await fetchImpl(CATALOG_SPECS_URL, {
        cache: 'no-store',
        credentials: 'same-origin',
      });
      if (!res.ok) return current;
      const body = (await res.json()) as { specs?: unknown };
      if (typeof body.specs !== 'object' || body.specs === null) return current;
      const next: Record<string, CatalogSpec> = {};
      for (const [id, raw] of Object.entries(body.specs as Record<string, unknown>)) {
        const s = catalogSpecOf(raw);
        if (s !== null) next[lower(id)] = s;
      }
      if (JSON.stringify(next) !== JSON.stringify(current)) {
        current = Object.freeze(next);
        for (const l of listeners) l();
      }
    } catch {
      /* the last map known stays */
    }
    return current;
  };
  return {
    get: () => current,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    load() {
      reading ??= read().finally(() => {
        reading = null;
      });
      return reading;
    },
  };
}

/** The page's one copy. */
export const sharedCatalogSpecs: CatalogSpecsSource = createCatalogSpecs((input, init) =>
  fetch(input, init),
);
