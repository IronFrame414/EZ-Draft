// EZD-3027 (AC-EZD-3027-4 "The catalog write input refuses an unknown sheet role in plan_symbols with the existing
// invalid input error"): the write input of a catalog item's view data, shared by POST /api/catalog (Add product) and
// PATCH /api/catalog/[id] (item detail). The limits are the database checks' (20261219150000_catalog_item_view_data.sql),
// so a value the database would refuse is answered 400 invalid_input before it is written. Every field is optional:
// a client that sends none (the drawer today) saves as before.
import { z } from 'zod';
import {
  DISCIPLINES,
  LAYERS,
  MESH_PATH_MAX,
  SHEET_ROLES,
  SYMBOL_ID_MAX,
  VIEW_DATA_COLUMNS,
  type CatalogViewData,
} from '../../lib/catalog/view-data';
import type { Json } from '../db/database.types';

const symbolId = z.string().trim().min(1).max(SYMBOL_ID_MAX);

const shape = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('box') }),
  z.strictObject({ kind: z.literal('mesh'), path: z.string().trim().min(1).max(MESH_PATH_MAX) }),
]);

// A strict object: a key that is not one of the sheet roles is refused.
const planSymbols = z.strictObject(
  Object.fromEntries(SHEET_ROLES.map((role) => [role, symbolId.optional()])) as Record<
    (typeof SHEET_ROLES)[number],
    z.ZodOptional<typeof symbolId>
  >,
);

export const viewDataFields = {
  shape: shape.nullable().optional(),
  planSymbols: planSymbols.nullable().optional(),
  elevationSymbol: symbolId.nullable().optional(),
  mountingHeight: z.number().positive().finite().nullable().optional(),
  discipline: z.enum(DISCIPLINES).nullable().optional(),
  layer: z.enum(LAYERS).nullable().optional(),
};

export type ViewDataEdit = Partial<CatalogViewData>;

/** The columns of the view data fields that are present (undefined fields are left as they are). */
export function viewDataColumns(edit: ViewDataEdit): Record<string, Json> {
  const out: Record<string, Json> = {};
  for (const [key, column] of Object.entries(VIEW_DATA_COLUMNS) as [
    keyof CatalogViewData,
    string,
  ][]) {
    const value = edit[key];
    if (value !== undefined) out[column] = value as Json;
  }
  return out;
}

export const VIEW_DATA_SELECT = Object.values(VIEW_DATA_COLUMNS).join(', ');
