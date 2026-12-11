// EZD-1601 (11 rule 7; assumptions EZD-1601 "How the drawer opens before the rail button exists"): the catalog
// drawer, loaded when the Catalog tool is first opened (EZD-1616) or on /dev/catalog?view=drawer.
export { CatalogDrawer, CatalogDrawerView } from '../../components/catalog-drawer/CatalogDrawer';
export type { CatalogDrawerProps, CatalogDrawerViewProps } from '../../components/catalog-drawer/CatalogDrawer';
export { CatalogStatusItems } from '../../components/catalog-drawer/CatalogStatusItems';
export type { CatalogCounts } from '../../components/catalog-drawer/CatalogStatusItems';
export { placedCatalogItemIds } from '../../components/catalog-drawer/drawer-filter';
// EZD-1616: the drawer as the editor mounts it, over the dimmed canvas.
export { EditorCatalogPart } from './EditorCatalogDrawer';
export type { EditorCatalogPartProps } from './EditorCatalogDrawer';
// EZD-1609: the drawer, its cards and the item detail card are in components/catalog-drawer/, shared with the company
// catalog page (Settings > Catalog > Open catalog), which is an office page and may hold no lazy module and no editor
// code in its first load (docs/architecture.md, Page size and loading rules). What only the editor shows stays here:
// the Add product card and the drawer over the canvas.
