// EZD-401 (S09 Permissions "View catalog drawer: View projects"; 03c catalog_item): the company catalog for the
// read-only picker. Order: 401, 403 (no View projects), then the session client (RLS: the claim tenant).
// 200 `{ items }` with no money fields.
// EZD-406 (S04 Controls "Catalog > Cost ... Hidden without See company costs"): a member with See company costs
// also gets each item's `unitCost` (the box inspector's Cost row); without it the key is never sent.
// EZD-1601 (S09 Data shown, Permissions; Controls "Recently added"): `?view=drawer` is the catalog drawer's
// read, 200 `{ items, library: { name, sharedWith }, recentlyAddedWindow }`; each item adds sku, lead time,
// created date, Standard spec, thumbnail and its project, plus `sellPrice` only with See sell prices.
// EZD-1602 (vault/build/assumptions/EZD-1602.md Settled "Pointers owed to EZD-1602"): `?view=specs` is the plan's read
// of the items' install specs, 200 `{ specs: { [itemId]: { cutout?, volts?, amps? } } }`; no money.
import { endedSessionResponse } from '../../../server/auth/ended-session';
import { createSessionClient } from '../../../server/auth/supabase-server';
import {
  listCatalogItems,
  loadCatalogSpecs,
  loadDrawerCatalog,
} from '../../../server/catalog/catalog';
import { reportRouteFailure } from '../../../server/errors/route-failure';
import { can, requireApiPermission } from '../../../server/permissions';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/catalog';

export async function GET(request?: Request): Promise<Response> {
  try {
    const p = await requireApiPermission('view_projects');
    if (p instanceof Response) return p;
    const view = request === undefined ? null : new URL(request.url).searchParams.get('view');
    if (view === 'specs') {
      const specs = await loadCatalogSpecs(createSessionClient());
      return Response.json({ specs }, { status: 200, headers });
    }
    if (view === 'drawer') {
      const drawer = await loadDrawerCatalog(createSessionClient(), {
        withCost: can(p.ctx, 'see_company_costs'),
        withSell: can(p.ctx, 'see_sell_prices'),
      });
      return Response.json(drawer, { status: 200, headers });
    }
    const items = await listCatalogItems(createSessionClient(), {
      withCost: can(p.ctx, 'see_company_costs'),
    });
    return Response.json({ items }, { status: 200, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return Response.json(
      { error: { code: 'db_unavailable', message_key: 'error.db_unavailable' } },
      { status: 500, headers },
    );
  }
}
