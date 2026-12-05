// EZD-1601 (11 rule 7; assumptions EZD-1601 "How the drawer opens before the rail button exists"): the catalog
// drawer, loaded when the Catalog tool is first opened (EZD-1616) or on /dev/catalog?view=drawer.
export { CatalogDrawer, CatalogDrawerView } from './CatalogDrawer';
export type { CatalogDrawerProps, CatalogDrawerViewProps } from './CatalogDrawer';
export { CatalogStatusItems } from './CatalogStatusItems';
export type { CatalogCounts } from './CatalogStatusItems';
export { placedCatalogItemIds } from './drawer-filter';
// EZD-1616: the drawer as the editor mounts it, over the dimmed canvas.
export { EditorCatalogPart } from './EditorCatalogDrawer';
export type { EditorCatalogPartProps } from './EditorCatalogDrawer';
