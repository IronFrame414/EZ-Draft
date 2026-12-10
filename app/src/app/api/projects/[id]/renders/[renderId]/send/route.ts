// EZD-1213 (S08b Send image, Copy link, Permissions "Send image to client: Send to client"; Q-0700; Q-0701;
// vault/build/assumptions/EZD-1213.md Settled rows). POST `{ email: boolean }`: Send image (true) makes a client link to
// this client-ready render and emails it to the project's client with a copy to the sender; Copy link (false) only
// makes the link. Order: 401, 403 (no Send to client), 404 (a malformed id or a project out of scope), 400 (body), then
// createRenderLink under the member's session (create_render_link checks the switch, scope and state again).
// 201 `{ link, emailSent, recipientName, expiresAt }`; the link is in no log. 404 render_not_found; 409
// render_not_client_ready; 422 no_client (EZD-111's message text); 503 storage_unavailable. Never stored (no-store).
import { z } from 'zod';
import { endedSessionResponse } from '../../../../../../../server/auth/ended-session';
import { createSessionClient } from '../../../../../../../server/auth/supabase-server';
import { reportRouteFailure } from '../../../../../../../server/errors/route-failure';
import { requireApiPermission, requirePermission } from '../../../../../../../server/permissions';
import { createRenderLink } from '../../../../../../../server/renders/render-link';
import { StorageError } from '../../../../../../../server/storage/objects';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/renders/[renderId]/send';

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

const bodySchema = z.object({ email: z.boolean() });

type Ctx = { params: Promise<{ id: string; renderId: string }> };

export async function POST(request: Request, { params }: Ctx): Promise<Response> {
  try {
    const { id, renderId } = await params;
    const p = await requireApiPermission('send_to_client');
    if (p instanceof Response) return p;
    if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
    const denied = requirePermission(p.ctx, 'send_to_client', { projectId: id });
    if (denied) return denied;
    if (!z.uuid().safeParse(renderId).success)
      return fail(404, 'render_not_found', 'error.invalid_input');
    const body = bodySchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return fail(400, 'invalid_input');

    const r = await createRenderLink(createSessionClient(), {
      projectId: id,
      renderId,
      email: body.data.email,
    });
    if (!r.ok) {
      switch (r.code) {
        case 'permission_denied':
          return fail(403, 'permission_denied');
        case 'project_not_found':
          return fail(404, 'project_not_found');
        case 'render_not_found':
          return fail(404, 'render_not_found', 'error.invalid_input');
        case 'render_not_client_ready':
          return fail(409, 'render_not_client_ready', 'office.render_view.send.not_ready');
        case 'no_client':
          return fail(422, 'no_client', 'office.render_view.send.no_client');
        default:
          return fail(400, 'invalid_input');
      }
    }
    return Response.json(r.result, { status: 201, headers });
  } catch (e) {
    if (e instanceof StorageError) return fail(503, 'storage_unavailable');
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
