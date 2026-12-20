// EZD-3028 (2.5D model build spec "Model data > Catalog item"; 20261220090000_catalog_item_utility_data.sql): the write
// input of a catalog item's electrical and plumbing data, shared by POST /api/catalog (Add product) and PATCH
// /api/catalog/[id] (item detail), as EZD-3027's view data. The limits are the database checks', so a value the database
// would refuse is answered 400 invalid_input before it is written. Both fields are optional and nullable.
import { z } from 'zod';
import {
  CATALOG_VOLTS,
  UTILITY_DATA_COLUMNS,
  type CatalogUtilityData,
} from '../../lib/catalog/utility-data';
import type { Json } from '../db/database.types';

const electrical = z.strictObject({
  va: z.number().finite().nonnegative(),
  volts: z.union([z.literal(CATALOG_VOLTS[0]), z.literal(CATALOG_VOLTS[1])]),
  dedicated: z.boolean(),
});

const plumbing = z.strictObject({
  fixtureUnits: z.number().finite().nonnegative(),
  supplySize: z.number().finite().positive(),
  drainSize: z.number().finite().positive(),
});

export const utilityDataFields = {
  electrical: electrical.nullable().optional(),
  plumbing: plumbing.nullable().optional(),
};

export type UtilityDataEdit = Partial<CatalogUtilityData>;

/** The columns of the utility data fields that are present (undefined fields are left as they are). */
export function utilityDataColumns(edit: UtilityDataEdit): Record<string, Json> {
  const out: Record<string, Json> = {};
  for (const [key, column] of Object.entries(UTILITY_DATA_COLUMNS) as [
    keyof CatalogUtilityData,
    string,
  ][]) {
    const value = edit[key];
    if (value !== undefined) out[column] = value as Json;
  }
  return out;
}

export const UTILITY_DATA_SELECT = Object.values(UTILITY_DATA_COLUMNS).join(', ');
