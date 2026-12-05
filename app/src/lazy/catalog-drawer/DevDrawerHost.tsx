'use client';

// EZD-1601 (assumptions EZD-1601 "How the drawer opens before the rail button exists"): the drawer on the
// /dev/catalog?view=drawer test page, with the two status bar items under it. Close and Esc remove the drawer.
// `project` opens it as inside that project (its own items and In this project). Not in production.
// EZD-1603: inside a project, Add product (Edit catalog) opens the Add product card to the right of the drawer, and a
// running read shows the pending card in the grid (assumptions EZD-1603 "Live updates for the read job": the read
// needs the open project).
// EZD-1605: See sell prices shows the card's Sell price and Markup rows.
// EZD-1606: a saved item shows in the drawer's grid (Add and place needs the editor's plan, so it stays off here).
import { useState } from 'react';
import type { DrawerItem } from '../../lib/catalog/catalog';
import { AddProductCard, type PendingRead } from './AddProductCard';
import { CatalogDrawer } from './CatalogDrawer';
import { CatalogStatusItems, type CatalogCounts } from './CatalogStatusItems';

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
  if (!open) return null;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, height: 'calc(100vh - 32px)' }}>
      <div style={{ display: 'flex', gap: 16, flex: 1, minHeight: 0, alignItems: 'flex-start' }}>
        <CatalogDrawer
          projectId={projectId}
          onClose={() => setOpen(false)}
          onCounts={setCounts}
          canEditCatalog={canEditCatalog}
          onAddProduct={projectId !== null ? () => setAdding(true) : undefined}
          pending={pending}
          added={added}
        />
        {adding && projectId !== null ? (
          <AddProductCard
            projectId={projectId}
            onClose={() => setAdding(false)}
            onPending={setPending}
            seeSellPrices={seeSellPrices}
            onSaved={(item) => setAdded((a) => [...a, item])}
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
