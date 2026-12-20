// EZD-3029 (2.5D model build spec "Model data > Catalog item"; 20261220140000_catalog_item_creates_takeoff.sql): the
// write input of a catalog item's created items and takeoff items, shared by POST /api/catalog (Add product) and PATCH
// /api/catalog/[id] (item detail), as EZD-3027's view data. The database checks hold the list type and length; this
// input check also holds each entry's shape, so an entry outside it is answered 400 invalid_input before it is written.
// Both fields are optional and nullable.
import { z } from 'zod';
import {
  CREATED_KINDS,
  CREATES_DATA_COLUMNS,
  CREATES_MAX,
  TAKEOFF_ITEM_NAME_MAX,
  TAKEOFF_ITEM_UNITS,
  TAKEOFF_ITEMS_MAX,
  type CatalogCreatesData,
} from '../../lib/catalog/creates-takeoff';
import type { Json } from '../db/database.types';

const created = z.strictObject({ kind: z.enum(CREATED_KINDS) });

const takeoffItem = z.strictObject({
  name: z.string().min(1).max(TAKEOFF_ITEM_NAME_MAX),
  unit: z.enum(TAKEOFF_ITEM_UNITS),
  quantity: z.number().finite().positive(),
});

export const createsDataFields = {
  creates: z.array(created).max(CREATES_MAX).nullable().optional(),
  takeoffItems: z.array(takeoffItem).max(TAKEOFF_ITEMS_MAX).nullable().optional(),
};

export type CreatesDataEdit = Partial<CatalogCreatesData>;

/** The columns of the created-item and takeoff-item fields that are present (undefined fields are left as they are). */
export function createsDataColumns(edit: CreatesDataEdit): Record<string, Json> {
  const out: Record<string, Json> = {};
  for (const [key, column] of Object.entries(CREATES_DATA_COLUMNS) as [
    keyof CatalogCreatesData,
    string,
  ][]) {
    const value = edit[key];
    if (value !== undefined) out[column] = value as Json;
  }
  return out;
}

export const CREATES_DATA_SELECT = Object.values(CREATES_DATA_COLUMNS).join(', ');
