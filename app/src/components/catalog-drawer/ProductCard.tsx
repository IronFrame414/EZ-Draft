'use client';

// EZD-1601 (S09 Controls "Product card"; board S09Catalog; assumptions EZD-1601 rows "Card content", "Card price
// before category markup exists"): one card in the drawer grid. The thumbnail is the group's line drawing (the
// page image arrives with Add product, EZD-1603); then the name, "brand · finish", W × D × H in inches without
// inch marks, and the sell price (only when the route sent one: See sell prices; "—" with none on record) or the
// "In plan" tag when the item is in this project.
// EZD-1602 (S09 Controls "Product card drag | Grid to canvas | Drag onto plan places the item. | Requires Edit model and
// edit lock."; vault/build/assumptions/EZD-1602.md Settled row 1): with `drag` a card whose item becomes a plan
// object drags; its drag carries the item (CATALOG_DRAG_TYPE) for the plan to place. Other cards do not drag. The host
// hands the drag in (EZD-1609), so the drawer away from the editor (Settings > Catalog > Open catalog) loads no plan
// placement code.
// EZD-1607 (S09 Controls "Product card | Click: opens item detail/edit"): with `onOpen` a click, Enter or Space on the card
// opens the item detail.
// EZD-1608 (S09 Controls "Price snapshot indicator | Product card / item detail in project context"; vault/build/
// assumptions/EZD-1608.md Settled "Price snapshot line", "Pending results and Accept / Reject"): in project context the card
// shows the item's project snapshot line; a discontinued item shows the "Discontinued" tag and can still be placed.
// EZD-2117 (assumptions EZD-1601 Settled "Card content": "Thumbnail (thumb_path; with none, a line drawing for the group");
// AC-EZD-2117-2): a card whose item has a thumbnail link shows that picture (the found page image or the item's own
// Texture/photo); with none, or when it cannot load, the group's line drawing.
import { useState, type DragEvent, type KeyboardEvent, type ReactNode } from 'react';
import { Icon } from '../../components/icon/Icon';
import type { IconName } from '../../components/icon/icon-names.generated';
import { isCatalogCategory, sizeText, type CatalogCategory, type DrawerItem } from '../../lib/catalog/catalog';
import type { PriceSnapshot } from '../../lib/catalog/price-check';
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
  electrical: 'bolt',
};
// EZD-1609: a company's custom category has no drawing of its own.
export const CUSTOM_CATEGORY_ICON: IconName = 'category';

// Dollars with cents, as the other money on office screens ($1,250.00).
export function formatPrice(v: number): string {
  return `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** A snapshot date as "Dec 5, 2026" (the day it was taken, UTC). */
export function snapshotDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ''
    : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

/** The snapshot line's text: the sell price with See sell prices, else the cost with See company costs, else none. */
export function snapshotText(t: ReturnType<typeof useT>, snapshot: PriceSnapshot | undefined): string | null {
  if (snapshot === undefined) return null;
  const date = snapshotDate(snapshot.capturedAt);
  if (snapshot.sellPrice !== undefined && snapshot.sellPrice !== null) {
    return t('office.catalog_drawer.snapshot.sell', { price: formatPrice(snapshot.sellPrice), date });
  }
  if (snapshot.unitCost !== undefined && snapshot.unitCost !== null) {
    return t('office.catalog_drawer.snapshot.cost', { price: formatPrice(snapshot.unitCost), date });
  }
  return null;
}

// What a card drag carries: the HTML drag type and the item's drag text (null for an item that does not drag).
export type CardDrag = { type: string; text: (item: DrawerItem) => string | null };

export function ProductCard({
  item,
  inPlan,
  drag: cardDrag,
  onOpen,
  snapshot,
}: {
  item: DrawerItem;
  inPlan: boolean;
  drag?: CardDrag;
  onOpen?: () => void;
  // EZD-1608: this project's price snapshot of the item.
  snapshot?: PriceSnapshot;
}) {
  const t = useT();
  // The link that failed to load (an expired signed link): the card falls back to the line drawing.
  const [brokenThumb, setBrokenThumb] = useState<string | null>(null);
  const drag = cardDrag === undefined ? null : cardDrag.text(item);
  const onDragStart =
    drag === null
      ? undefined
      : (e: DragEvent<HTMLElement>) => {
          e.dataTransfer.setData(cardDrag!.type, drag);
          e.dataTransfer.effectAllowed = 'copy';
        };
  const size = sizeText(item);
  const snapText = snapshotText(t, snapshot);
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
        {item.thumbUrl && brokenThumb !== item.thumbUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- a signed Storage link, not a static asset
          <img
            className={styles.thumbImage}
            src={item.thumbUrl}
            alt=""
            loading="lazy"
            data-testid="catalog-drawer-card-thumb"
            onError={() => setBrokenThumb(item.thumbUrl ?? null)}
          />
        ) : (
          <Icon name={isCatalogCategory(item.category) ? CATEGORY_ICONS[item.category] : CUSTOM_CATEGORY_ICON} size={40} />
        )}
      </div>
      <div className={styles.cardBody}>
        <span className={styles.cardName} title={item.name}>
          {item.name}
        </span>
        {byline !== '' ? <span className={styles.byline}>{byline}</span> : null}
        {snapText !== null ? (
          <span className={styles.snapshot} data-testid="catalog-drawer-snapshot">
            {snapText}
          </span>
        ) : null}
        <span className={styles.cardFoot}>
          <span className={styles.size}>{size ?? ''}</span>
          {item.discontinued === true ? (
            <span className={styles.discontinued} data-testid="catalog-drawer-discontinued">
              {t('office.catalog_drawer.discontinued_tag')}
            </span>
          ) : null}
          {tail}
        </span>
      </div>
    </article>
  );
}
