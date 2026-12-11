// EZD-1609 (assumptions EZD-1609 Settled "The S09 free-text Supplier and Allowance category fields ... become pick lists
// from these tables"): the company's active suppliers and allowance categories for the Add product and item detail
// rows, read once per page from GET /api/catalog/lists. A failed read leaves the lists empty (the rows still take text,
// so a read's supplier is never lost).
import { useEffect, useState } from 'react';
import { isCustomCategoryKey, type CustomCategory } from '../../lib/catalog/catalog';

export type CatalogLists = {
  suppliers: { name: string; leadTimeDays: number | null }[];
  allowanceCategories: string[];
  // The company's custom categories (Settings > Catalog), offered beside the standard ones.
  categories: CustomCategory[];
};

const EMPTY: CatalogLists = { suppliers: [], allowanceCategories: [], categories: [] };
let cached: Promise<CatalogLists> | null = null;

function isLists(v: unknown): v is CatalogLists {
  if (typeof v !== 'object' || v === null) return false;
  const o = v as Record<string, unknown>;
  return (
    Array.isArray(o.suppliers) &&
    o.suppliers.every((s) => typeof s === 'object' && s !== null && typeof (s as { name?: unknown }).name === 'string') &&
    Array.isArray(o.allowanceCategories) &&
    o.allowanceCategories.every((a) => typeof a === 'string') &&
    Array.isArray(o.categories) &&
    o.categories.every((c) => {
      const row = c as { key?: unknown; name?: unknown } | null;
      return row !== null && typeof row === 'object' && typeof row.key === 'string' && isCustomCategoryKey(row.key) && typeof row.name === 'string';
    })
  );
}

export function loadCatalogLists(fetchFn: typeof fetch = fetch): Promise<CatalogLists> {
  cached ??= fetchFn('/api/catalog/lists', { cache: 'no-store', credentials: 'same-origin' })
    .then(async (res) => {
      const body: unknown = res.ok ? await res.json() : null;
      return isLists(body) ? body : EMPTY;
    })
    .catch(() => {
      cached = null;
      return EMPTY;
    });
  return cached;
}

/** The lists are read again by the next card that shows them (the drawer calls this each time it opens, so a
 * category, supplier or allowance category made in Settings since the last read is offered). */
export function refreshCatalogLists(): void {
  cached = null;
}

export function resetCatalogListsForTest(): void {
  cached = null;
}

export function useCatalogLists(): CatalogLists {
  const [lists, setLists] = useState<CatalogLists>(EMPTY);
  useEffect(() => {
    let live = true;
    void loadCatalogLists().then((l) => {
      if (live) setLists(l);
    });
    return () => {
      live = false;
    };
  }, []);
  return lists;
}
