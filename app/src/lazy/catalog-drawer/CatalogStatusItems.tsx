'use client';

// EZD-1601 (S09 Layout "status bar adds Catalog count and In project count"; board S09Catalog status bar;
// assumptions EZD-1601 "Status bar counts"): "Catalog N products" (items the member can see: the company's plus
// this project's own) and "In project N placed" (the In this project count). EZD-1616 shows them in the editor
// status bar while the drawer is open.
import { useT } from '../../lib/messages';
import styles from './CatalogDrawer.module.css';

export type CatalogCounts = { products: number; placed: number };

export function CatalogStatusItems({ products, placed }: CatalogCounts) {
  const t = useT();
  return (
    <>
      <span className={styles.status} data-testid="catalog-status-products">
        {t('office.catalog_drawer.status_products', { count: products })}
      </span>
      <span className={styles.status} data-testid="catalog-status-placed">
        {t('office.catalog_drawer.status_placed', { count: placed })}
      </span>
    </>
  );
}
