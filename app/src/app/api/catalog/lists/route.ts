// EZD-1609 (assumptions EZD-1609 Settled "The S09 free-text Supplier and Allowance category fields (EZD-1605: 'lists
// are EZD-1609') become pick lists from these tables: Supplier from active suppliers, Allowance category from its
// list"): the lists for Add product and the item detail. View projects (the drawer's switch, S09 Permissions); 403
// without it. `{ suppliers: [{ name, leadTimeDays }], allowanceCategories: [name], categories: [{ key, name }] }`,
// active suppliers only; `categories` are the company's custom categories, for the Category pick list.
import { requireApiPermission } from '../../../../server/permissions';
import { createSessionClient } from '../../../../server/auth/supabase-server';
import { endedSessionResponse } from '../../../../server/auth/ended-session';
import { loadCatalogLists } from '../../../../server/catalog/catalog-settings';
import { reportRouteFailure } from '../../../../server/errors/route-failure';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/catalog/lists';

export async function GET(): Promise<Response> {
  try {
    const p = await requireApiPermission('view_projects');
    if (p instanceof Response) return p;
    return Response.json(await loadCatalogLists(createSessionClient()), { status: 200, headers });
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
