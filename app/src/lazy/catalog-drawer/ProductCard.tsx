'use client';

// EZD-1601 (S09 Controls "Product card"; board S09Catalog; assumptions EZD-1601 rows "Card content", "Card price
// before category markup exists"): one card in the drawer grid. The thumbnail is the group's line drawing (the
// page image arrives with Add product, EZD-1603); then the name, "brand · finish", W × D × H in inches without
// inch marks, and the sell price (only when the route sent one: See sell prices; "—" with none on record) or the
// "In plan" tag when the item is in this project.
// EZD-1602 (S09 Controls "Product card drag | Grid to canvas | Drag onto plan places the item. | Requires Edit model and
// edit lock."; vault/build/assumptions/EZD-1602.md Settled row 1): with `canPlace` a card whose item becomes a plan
// object drags; its drag carries the item (CATALOG_DRAG_TYPE) for the plan to place. Other cards do not drag.
// EZD-1607 (S09 Controls "Product card | Click: opens item detail/edit"): with `onOpen` a click, Enter or Space on the card
// opens the item detail.
import type { DragEvent, KeyboardEvent, ReactNode } from 'react';
import { CATALOG_DRAG_TYPE, catalogDragText } from '../../editor/catalog/catalog-place';
import { Icon } from '../../components/icon/Icon';
import type { IconName } from '../../components/icon/icon-names.generated';
import { sizeText, type CatalogCategory, type DrawerItem } from '../../lib/catalog/catalog';
import { useT } from '../../lib/messages';
import styles from './CatalogDrawer.module.css';

export const CATEGORY_ICONS: Readonly<Record<CatalogCategory, IconName>> = {
  cabinets: 'kitchen',
  countertops: 'countertops',
  tile: 'grid_view',
  plumbing_fixtures: 'faucet',
  lighting: 'light',
  appliances: 'microwave',
  hardware: 'drag_handle',
  paint: 'format_paint',
  windows_doors: 'window',
  trim_beams: 'view_week',
};

// Dollars with cents, as the other money on office screens ($1,250.00).
export function formatPrice(v: number): string {
  return `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function ProductCard({
  item,
  inPlan,
  canPlace = false,
  onOpen,
}: {
  item: DrawerItem;
  inPlan: boolean;
  canPlace?: boolean;
  onOpen?: () => void;
}) {
  const t = useT();
  const drag = canPlace ? catalogDragText(item) : null;
  const onDragStart =
    drag === null
      ? undefined
      : (e: DragEvent<HTMLElement>) => {
          e.dataTransfer.setData(CATALOG_DRAG_TYPE, drag);
          e.dataTransfer.effectAllowed = 'copy';
        };
  const size = sizeText(item);
  const byline = [item.brand, item.finish]
    .filter((v): v is string => v !== null && v !== '')
    .join(' · ');
  let tail: ReactNode = null;
  if (inPlan) {
    tail = (
      <span className={styles.inPlan} data-testid="catalog-drawer-in-plan">
        {t('office.catalog_drawer.in_plan')}
      </span>
    );
  } else if (item.sellPrice !== undefined) {
    tail = (
      <span className={styles.price} data-testid="catalog-drawer-price">
        {item.sellPrice === null
          ? t('office.catalog_drawer.no_price')
          : formatPrice(item.sellPrice)}
      </span>
    );
  }
  return (
    <article
      className={[styles.card, drag === null ? '' : styles.draggable, onOpen === undefined ? '' : styles.opens]
        .filter((c) => c !== '')
        .join(' ')}
      data-testid="catalog-drawer-card"
      data-item={item.id}
      draggable={drag === null ? undefined : true}
      onDragStart={onDragStart}
      role={onOpen === undefined ? undefined : 'button'}
      tabIndex={onOpen === undefined ? undefined : 0}
      aria-label={onOpen === undefined ? undefined : item.name}
      onClick={onOpen}
      onKeyDown={
        onOpen === undefined
          ? undefined
          : (e: KeyboardEvent<HTMLElement>) => {
              if (e.key !== 'Enter' && e.key !== ' ') return;
              e.preventDefault();
              onOpen();
            }
      }
    >
      <div className={styles.thumb}>
        <Icon name={CATEGORY_ICONS[item.category]} size={40} />
      </div>
      <div className={styles.cardBody}>
        <span className={styles.cardName} title={item.name}>
          {item.name}
        </span>
        {byline !== '' ? <span className={styles.byline}>{byline}</span> : null}
        <span className={styles.cardFoot}>
          <span className={styles.size}>{size ?? ''}</span>
          {tail}
        </span>
      </div>
    </article>
  );
}
