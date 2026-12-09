// EZD-1208 (03c selection "Flows back into model and schedules"; vault/build/assumptions/EZD-1208.md Settled rows
// "selection table", "A new send must not wipe earlier client choices"): the client's choices on a project, for the
// editor. GET: 401, 404 (a malformed id), 403 / 404 (no View projects, project out of scope), then 200
// `{ selections: [{ offerId, choice, chosenAt, sentPackageId }] }`: for each offer, the newest row across the
// project's client sends. No price field.
// EZD-1211 (assumptions EZD-1211 Settled "Pointer owed by EZD-1211: the S08 Selections list"): the answer also holds
// `sent` (the project has a client send) and `offers` (each offer of the client sends with the client's newest choice
// by its label, or null while open), for the Render tab's Selections list. The two reads start together.
import { z } from 'zod';
import { endedSessionResponse } from '../../../../../server/auth/ended-session';
import { createSessionClient } from '../../../../../server/auth/supabase-server';
import { reportRouteFailure } from '../../../../../server/errors/route-failure';
import { requireApiPermission, requirePermission } from '../../../../../server/permissions';
import { listProjectSelectionOffers, listProjectSelections } from '../../../../../server/sends/selections';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/selections';

const fail = (status: number, code: string) =>
  Response.json({ error: { code, message_key: `error.${code}` } }, { status, headers });

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  try {
    const { id } = await params;
    const p = await requireApiPermission('view_projects');
    if (p instanceof Response) return p;
    if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
    const denied = requirePermission(p.ctx, 'view_projects', { projectId: id });
    if (denied) return denied;
    const db = createSessionClient();
    const [selections, offers] = await Promise.all([listProjectSelections(db, id), listProjectSelectionOffers(db, id)]);
    if (selections === null || offers === null) return fail(404, 'project_not_found');
    return Response.json({ selections, sent: offers.sent, offers: offers.offers }, { status: 200, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
