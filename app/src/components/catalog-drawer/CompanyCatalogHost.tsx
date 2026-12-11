'use client';

// EZD-1609 (S15e Open catalog "Opens the Catalog screen (S09) at tenant scope"; vault/build/assumptions/EZD-1609.md
// Settled "'Open catalog' at company scope": "A full-page route /settings/catalog/items mounts the EZD-1601 drawer module
// at company scope. There is no 'In this project' collection and cards do not drag"): the drawer with no project, and
// the item detail card beside it (Edit catalog edits, as in the editor). Close goes back to Settings > Catalog.
// Add product (Edit catalog) opens the hand-typed card (CompanyAddProductCard.tsx): this page has no project for the
// editor card's reads. One card at a time beside the drawer: Add product or an item's detail.
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { DrawerItem } from '../../lib/catalog/catalog';
import { CatalogDrawer } from './CatalogDrawer';
import { CompanyAddProductCard } from './CompanyAddProductCard';
import { ItemDetailCard } from './ItemDetailCard';

export function CompanyCatalogHost({
  canEditCatalog,
  canSeeCosts,
}: {
  canEditCatalog: boolean;
  // See company costs: the Add product card's Price row.
  canSeeCosts: boolean;
}) {
  const router = useRouter();
  const [added, setAdded] = useState<readonly DrawerItem[]>([]);
  const [detail, setDetail] = useState<{ itemId: string; canEdit: boolean } | null>(null);
  // The open Add product card, with whether the member sees sell prices (the drawer read's `may`).
  const [adding, setAdding] = useState<{ sell: boolean } | null>(null);
  const [removed, setRemoved] = useState<ReadonlySet<string>>(() => new Set());
  const upsert = (item: DrawerItem) => setAdded((a) => [...a.filter((i) => i.id !== item.id), item]);
  return (
    <div
      data-testid="company-catalog"
      style={{ display: 'flex', gap: 16, flex: 1, minHeight: 0, alignItems: 'flex-start', padding: '0 22px 20px' }}
    >
      <CatalogDrawer
        projectId={null}
        onClose={() => router.push('/settings/catalog')}
        canEditCatalog={canEditCatalog}
        pending={null}
        prices={null}
        added={added}
        removed={removed}
        onAddProduct={(may) => {
          setDetail(null);
          setAdding({ sell: may.seeSellPrices });
        }}
        onOpenItem={(item, may) => {
          setAdding(null);
          setDetail({ itemId: item.id, canEdit: canEditCatalog && may.editCatalog });
        }}
      />
      {adding !== null ? (
        <CompanyAddProductCard
          money={{ cost: canSeeCosts, sell: adding.sell }}
          onClose={() => setAdding(null)}
          onSaved={(item) => {
            upsert(item);
            // The Settings nav's Catalog badge is the item count (S15e "badge = item count"): read it again.
            router.refresh();
          }}
        />
      ) : null}
      {detail !== null ? (
        <ItemDetailCard
          key={detail.itemId}
          itemId={detail.itemId}
          canEdit={detail.canEdit}
          onClose={() => setDetail(null)}
          onChanged={upsert}
          onDeleted={(id) => {
            setRemoved((r) => new Set([...r, id]));
            router.refresh();
          }}
          prices={null}
        />
      ) : null}
    </div>
  );
}
