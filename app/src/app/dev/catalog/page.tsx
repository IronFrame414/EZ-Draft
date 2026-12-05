// EZD-401 (AC-EZD-401-1): the catalog picker test page. Not found in production. The picker has no host screen
// until EZD-403 (line picker) and EZD-419 (selection tiles), so the browser test opens it here. Signed in;
// the picker reads GET /api/catalog (View projects). Office English (Q-0121 (a)).
// EZD-1601 (AC-EZD-1601-1): `?view=drawer` shows the catalog drawer instead, until EZD-1616 mounts it in the
// editor; `&project=<id>` opens it as inside that project. It reads GET /api/catalog?view=drawer.
// EZD-1603: inside a project, a member with Edit catalog gets Add product, which opens the Add product card beside it.
// EZD-1605: See sell prices shows the card's Sell price and Markup rows.
import dynamic from 'next/dynamic';
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import { CatalogPicker } from '../../../components/catalog/CatalogPicker';
import { MessagesProvider } from '../../../lib/messages';
import { requireSession } from '../../../server/auth/session';
import { can, getPermissionContext } from '../../../server/permissions';
import { catalogFor } from '../../../server/messages/catalog';

// The drawer is a lazy module (11 rule 7; EZD-020): reached only by import().
const DevDrawerHost = dynamic(() =>
  import('../../../lazy/catalog-drawer/DevDrawerHost').then((m) => m.DevDrawerHost),
);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; project?: string }>;
}) {
  if (process.env.VERCEL_ENV === 'production') notFound();
  // Render per request, as app/src/app/dev/permissions/page.tsx.
  await connection();
  await requireSession();
  const { view, project } = await searchParams;
  const projectId = typeof project === 'string' && UUID.test(project) ? project : null;
  const ctx = view === 'drawer' ? await getPermissionContext() : null;
  const canEditCatalog = ctx !== null && can(ctx, 'edit_catalog');
  const seeSellPrices = ctx !== null && can(ctx, 'see_sell_prices');
  return (
    <main style={{ padding: 16 }}>
      <MessagesProvider language="en" messages={catalogFor('office', 'en')}>
        {view === 'drawer' ? (
          <DevDrawerHost projectId={projectId} canEditCatalog={canEditCatalog} seeSellPrices={seeSellPrices} />
        ) : <CatalogPicker />}
      </MessagesProvider>
    </main>
  );
}
