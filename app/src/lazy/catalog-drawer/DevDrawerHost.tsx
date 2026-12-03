'use client';

// EZD-1601 (assumptions EZD-1601 "How the drawer opens before the rail button exists"): the drawer on the
// /dev/catalog?view=drawer test page, with the two status bar items under it. Close and Esc remove the drawer.
// `project` opens it as inside that project (its own items and In this project). Not in production.
import { useState } from 'react';
import { CatalogDrawer } from './CatalogDrawer';
import { CatalogStatusItems, type CatalogCounts } from './CatalogStatusItems';

export function DevDrawerHost({ projectId }: { projectId: string | null }) {
  const [open, setOpen] = useState(true);
  const [counts, setCounts] = useState<CatalogCounts | null>(null);
  if (!open) return null;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, height: 'calc(100vh - 32px)' }}>
      <CatalogDrawer projectId={projectId} onClose={() => setOpen(false)} onCounts={setCounts} />
      {counts !== null ? (
        <div style={{ display: 'flex', gap: 16 }}>
          <CatalogStatusItems {...counts} />
        </div>
      ) : null}
    </div>
  );
}
