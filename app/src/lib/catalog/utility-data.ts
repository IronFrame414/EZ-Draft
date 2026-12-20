// EZD-3028 (2.5D model build spec "Model data > Catalog item": "Electrical data (VA, voltage, dedicated circuit),
// plumbing data (fixture units, supply and drain sizes)"; 20261220090000_catalog_item_utility_data.sql): the electrical
// and plumbing data a catalog item carries, as the server reads and writes it. Each is null when the item has none.
// Nothing reads the values yet (the load calc is EZD-3033, the plumbing uses EZD-3034).

// The volts a utility point takes: the same values as UTILITY_VOLTS in packages/geometry/src/schema/utility-point.ts
// (that module is not on the geometry package's exports), and the database check's.
export const CATALOG_VOLTS = [120, 240] as const;
export type CatalogVolts = (typeof CATALOG_VOLTS)[number];

export type CatalogElectrical = {
  /** Volt-amperes, 0 or more. */
  va: number;
  volts: CatalogVolts;
  /** On a dedicated circuit. */
  dedicated: boolean;
};

export type CatalogPlumbing = {
  /** Fixture units, 0 or more. */
  fixtureUnits: number;
  /** Supply size, inches, positive. */
  supplySize: number;
  /** Drain size, inches, positive. */
  drainSize: number;
};

export type CatalogUtilityData = {
  electrical: CatalogElectrical | null;
  plumbing: CatalogPlumbing | null;
};

// Field → column, for the reads and the writes.
export const UTILITY_DATA_COLUMNS = {
  electrical: 'electrical',
  plumbing: 'plumbing',
} as const satisfies Record<keyof CatalogUtilityData, string>;

export type UtilityDataRow = { electrical?: unknown; plumbing?: unknown };

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function electricalOf(v: unknown): CatalogElectrical | null {
  if (!isObject(v)) return null;
  const { va, volts, dedicated } = v;
  if (!isNumber(va) || typeof dedicated !== 'boolean') return null;
  if (!(CATALOG_VOLTS as readonly unknown[]).includes(volts)) return null;
  return { va, volts: volts as CatalogVolts, dedicated };
}

function plumbingOf(v: unknown): CatalogPlumbing | null {
  if (!isObject(v)) return null;
  const { fixtureUnits, supplySize, drainSize } = v;
  if (!isNumber(fixtureUnits) || !isNumber(supplySize) || !isNumber(drainSize)) return null;
  return { fixtureUnits, supplySize, drainSize };
}

/** The electrical and plumbing data of a stored row (the database checks hold every value; anything else reads as null). */
export function utilityDataOf(row: UtilityDataRow): CatalogUtilityData {
  return { electrical: electricalOf(row.electrical), plumbing: plumbingOf(row.plumbing) };
}
