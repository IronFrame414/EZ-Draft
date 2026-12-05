// EZD-1601 / EZD-1602 (moved here by EZD-1608 from lazy/catalog-drawer/drawer-filter.ts, which re-exports it): the rule
// for which catalog items a working copy links, shared by the drawer's In this project collection and the save route's
// price snapshot (S09 Decision 6). Browser and server; no imports.
// The catalog items linked by a live object in the working copy: every floor, any status but Demo (assumptions
// EZD-1601 "In this project collection"). `objects` are the model objects' data (status, attributes); in phase
// 31 the links are cabinet parts' attributes.catalogItemId (EZD-406), and EZD-1602 adds fixtures, appliances and
// openings, which carry the same field.
export function placedCatalogItemIds(objects: Iterable<unknown>): Set<string> {
  const out = new Set<string>();
  for (const o of objects) {
    if (typeof o !== 'object' || o === null) continue;
    const { status, attributes } = o as { status?: unknown; attributes?: unknown };
    if (status === 'demo' || typeof attributes !== 'object' || attributes === null) continue;
    const id = (attributes as { catalogItemId?: unknown }).catalogItemId;
    if (typeof id === 'string' && id !== '') out.add(id);
  }
  return out;
}
