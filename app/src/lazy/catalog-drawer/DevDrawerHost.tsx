'use client';

// EZD-1601 (assumptions EZD-1601 "How the drawer opens before the rail button exists"): the drawer on the
// /dev/catalog?view=drawer test page, with the two status bar items under it. Close and Esc remove the drawer.
// `project` opens it as inside that project (its own items and In this project). Not in production.
// EZD-1603: inside a project, Add product (Edit catalog) opens the Add product card to the right of the drawer, and a
// running read shows the pending card in the grid (assumptions EZD-1603 "Live updates for the read job": the read
// needs the open project).
// EZD-1605: See sell prices shows the card's Sell price and Markup rows.
// EZD-1606: a saved item shows in the drawer's grid (Add and place needs the editor's plan, so it stays off here).
// EZD-1607: a card click opens the item detail card in the Add product card's place; a save or a star replaces the item in
// the grid, Delete takes it out.
// EZD-1608: inside a project, the cards and the item detail show the price snapshot line, and Refresh prices, Refresh all
// and the change list work as in the editor.
import { useState } from 'react';
import type { DrawerItem } from '../../lib/catalog/catalog';
import { AddProductCard, type PendingRead } from './AddProductCard';
import { CatalogDrawer } from '../../components/catalog-drawer/CatalogDrawer';
import { ItemDetailCard } from '../../components/catalog-drawer/ItemDetailCard';
import { usePriceChecks } from '../../components/catalog-drawer/PriceChecks';
import { CatalogStatusItems, type CatalogCounts } from '../../components/catalog-drawer/CatalogStatusItems';

export function DevDrawerHost({
  projectId,
  canEditCatalog = false,
  seeSellPrices = false,
}: {
  projectId: string | null;
  canEditCatalog?: boolean;
  seeSellPrices?: boolean;
}) {
  const [open, setOpen] = useState(true);
  const [counts, setCounts] = useState<CatalogCounts | null>(null);
  const [adding, setAdding] = useState(false);
  const [pending, setPending] = useState<PendingRead | null>(null);
  const [added, setAdded] = useState<readonly DrawerItem[]>([]);
  const [detail, setDetail] = useState<{ itemId: string; canEdit: boolean } | null>(null);
  const [removed, setRemoved] = useState<ReadonlySet<string>>(() => new Set());
  const prices = usePriceChecks({ projectId });
  const upsert = (item: DrawerItem) => setAdded((a) => [...a.filter((i) => i.id !== item.id), item]);
  if (!open) return null;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, height: 'calc(100vh - 32px)' }}>
      <div style={{ display: 'flex', gap: 16, flex: 1, minHeight: 0, alignItems: 'flex-start' }}>
        <CatalogDrawer
          projectId={projectId}
          onClose={() => setOpen(false)}
          onCounts={setCounts}
          canEditCatalog={canEditCatalog}
          onAddProduct={
            projectId !== null
              ? () => {
                  setDetail(null);
                  setAdding(true);
                }
              : undefined
          }
          pending={pending}
          prices={projectId === null ? null : prices}
          added={added}
          removed={removed}
          onOpenItem={(item, may) => {
            setAdding(false);
            setDetail({ itemId: item.id, canEdit: canEditCatalog && may.editCatalog });
          }}
        />
        {adding && projectId !== null ? (
          <AddProductCard
            projectId={projectId}
            onClose={() => setAdding(false)}
            onPending={setPending}
            seeSellPrices={seeSellPrices}
            onSaved={upsert}
          />
        ) : null}
        {detail !== null ? (
          <ItemDetailCard
            key={detail.itemId}
            itemId={detail.itemId}
            canEdit={detail.canEdit}
            onClose={() => setDetail(null)}
            onChanged={upsert}
            onDeleted={(id) => setRemoved((r) => new Set([...r, id]))}
            prices={projectId === null ? null : prices}
          />
        ) : null}
      </div>
      {counts !== null ? (
        <div style={{ display: 'flex', gap: 16 }}>
          <CatalogStatusItems {...counts} />
        </div>
      ) : null}
    </div>
  );
}
