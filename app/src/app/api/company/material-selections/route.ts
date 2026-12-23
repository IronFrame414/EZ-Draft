// EZD-3131 (2.5D build spec "Selections and materials > Sources"; AC-EZD-3131-1, -3): the company's selections catalog.
// GET (View projects): 200 { selections: [{ id, projectId: null, sourceSelectionId: null, kind, name, data, createdAt,
// updatedAt }] }, oldest first; every member of the company reads them. POST (Edit catalog, project scope): Save to
// company catalog, body { projectId, selectionId } naming a project selection; 201 { selection }, the new company row
// with the same kind and values and its own copy of the image. 400 invalid_input, 403 permission_denied, 404
// project_not_found or selection_not_found. No cost or price is read or answered. Never stored (no-store).
import { z } from 'zod';
import { endedSessionResponse } from '../../../../server/auth/ended-session';
import { createSessionClient } from '../../../../server/auth/supabase-server';
import { reportRouteFailure } from '../../../../server/errors/route-failure';
import { requireApiPermission, requirePermission } from '../../../../server/permissions';
import {
  listCompanySelections,
  saveToCompanyCatalog,
} from '../../../../server/selections/company-selections';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/company/material-selections';

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

const saveSchema = z.object({ projectId: z.uuid(), selectionId: z.uuid() }).strict();

async function failed(e: unknown): Promise<Response> {
  const ended = await endedSessionResponse(e);
  if (ended) return ended;
  await reportRouteFailure(e, ROUTE);
  return fail(500, 'db_unavailable');
}

export async function GET(): Promise<Response> {
  try {
    const p = await requireApiPermission('view_projects');
    if (p instanceof Response) return p;
    const selections = await listCompanySelections(createSessionClient());
    return Response.json({ selections }, { status: 200, headers });
  } catch (e) {
    return failed(e);
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const p = await requireApiPermission('edit_catalog');
    if (p instanceof Response) return p;
    const body = saveSchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return fail(400, 'invalid_input');
    const denied = requirePermission(p.ctx, 'view_projects', { projectId: body.data.projectId });
    if (denied) return denied;
    const r = await saveToCompanyCatalog(createSessionClient(), body.data);
    if (!r.ok) {
      if (r.code === 'permission_denied')
        return fail(403, 'permission_denied', 'error.not_authorized');
      if (r.code === 'selection_not_found') return fail(404, 'selection_not_found');
      if (r.code === 'invalid_input' || r.code === 'kind_changed')
        return fail(400, 'invalid_input');
      return fail(404, 'project_not_found');
    }
    return Response.json({ selection: r.value }, { status: 201, headers });
  } catch (e) {
    return failed(e);
  }
}
