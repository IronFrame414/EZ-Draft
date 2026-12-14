// EZD-1212 (08 Exports "Selections PDF · Send to client"; Q-0209; vault/build/assumptions/EZD-1212.md Settled "Who
// downloads, and the Q-0209 box"): the contractor's Selections PDF, from the Export menu, for the project's newest
// approved client send. POST `{ acknowledged: true }` (the responsibility box, EZD-736): 401, 403 without Send to
// client, 404 for a malformed project id, 403 outside the caller's scope, 400 for a body that is not exactly that,
// 404 for a project RLS hides or one with no approved send (selections_pdf_not_found), then 200
// `{ status: 'ready', url, name }` (a signed link of at most SIGNED_DOWNLOAD_SECONDS) or `{ status: 'preparing' }` while
// the job has not written the file. A ready answer emits export.responsibility_acknowledged (output selections_pdf
// and the send); a failed write is reported without failing the download.
// EZD-2147 (Josh Q-0933; 13b R2): when that send has the allowance summary, a member without See sell prices gets the
// same 403 as a missing permission (permission_denied); the storage policy refuses them as well.
// GET (AC-EZD-2147-2): `{ sellPricesRequired }`, true when the POST would refuse the member for that reason; the Export
// menu asks when it opens and shows the item disabled with the reason. Same 401, 403 and 404 as the POST; signs nothing.
import { z } from 'zod';
import { endedSessionResponse } from '../../../../../server/auth/ended-session';
import { createSessionClient } from '../../../../../server/auth/supabase-server';
import { reportError } from '../../../../../server/errors/report';
import { reportRouteFailure } from '../../../../../server/errors/route-failure';
import { emit } from '../../../../../server/events';
import { requireApiPermission, requirePermission } from '../../../../../server/permissions';
import {
  projectSelectionsPdfLink,
  projectSelectionsPdfNeedsSellPrices,
} from '../../../../../server/sends/selections-pdf-file';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/selections-pdf';

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

const Body = z.strictObject({ acknowledged: z.literal(true) });

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  try {
    const { id: rawId } = await params;
    const p = await requireApiPermission('send_to_client');
    if (p instanceof Response) return p;
    if (!z.uuid().safeParse(rawId).success) return fail(404, 'project_not_found');
    const id = rawId.toLowerCase();
    const denied = requirePermission(p.ctx, 'send_to_client', { projectId: id });
    if (denied) return denied;
    const sellPricesRequired = await projectSelectionsPdfNeedsSellPrices(createSessionClient(), id, {
      seeSellPrices: p.ctx.permissions.has('see_sell_prices'),
    });
    return Response.json({ sellPricesRequired }, { status: 200, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  try {
    const { id: rawId } = await params;
    const p = await requireApiPermission('send_to_client');
    if (p instanceof Response) return p;
    if (!z.uuid().safeParse(rawId).success) return fail(404, 'project_not_found');
    const id = rawId.toLowerCase();
    const denied = requirePermission(p.ctx, 'send_to_client', { projectId: id });
    if (denied) return denied;
    let raw: unknown;
    try {
      raw = await request.json();
    } catch {
      return fail(400, 'invalid_input');
    }
    if (!Body.safeParse(raw).success) return fail(400, 'invalid_input');
    const db = createSessionClient();
    const project = await db.from('project').select('tenant_id').eq('id', id).maybeSingle();
    if (project.error) throw project.error;
    if (project.data === null) return fail(404, 'project_not_found');
    const link = await projectSelectionsPdfLink(db, project.data.tenant_id, id, {
      seeSellPrices: p.ctx.permissions.has('see_sell_prices'),
    });
    if (link.status === 'not_found') return fail(404, 'selections_pdf_not_found', 'error.page_not_found');
    if (link.status === 'sell_prices_required') return fail(403, 'permission_denied', 'error.not_authorized');
    if (link.status === 'ready') {
      try {
        await emit(
          'export.responsibility_acknowledged',
          { action: 'export', output: 'selections_pdf', sentPackageId: link.sentPackageId },
          { tenantId: project.data.tenant_id, projectId: id, actorId: p.session.appUserId },
        );
      } catch {
        await reportError(new Error('export_acknowledgement_emit_failed'), { source: 'function', location: ROUTE });
      }
    }
    return Response.json(
      link.status === 'ready' ? { status: 'ready', url: link.url, name: link.name } : { status: link.status },
      { status: 200, headers },
    );
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
