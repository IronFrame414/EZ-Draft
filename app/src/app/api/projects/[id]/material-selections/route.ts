// EZD-3124 (2.5D build spec "Selection types"; AC-EZD-3124-1, -3): a project's material selections.
// GET (View projects, project scope): 200 { selections: [{ id, projectId, kind, name, data, createdAt, updatedAt }] },
// oldest first. POST (Edit model, project scope, no lock): body { kind, name, data } checked per kind
// (lib/selections/material-selection.ts); 201 { selection }. 400 invalid_input, 404 project_not_found. No cost or
// price is read or answered. Never stored (no-store).
// EZD-3131 (AC-EZD-3131-2): POST body { sourceSelectionId } chooses a company selection: a copy of it (with its own copy
// of the image) becomes a project row whose sourceSelectionId names it; 201 { selection }, which the picker assigns to
// the slot. 404 selection_not_found when it is not in the company catalog. A later edit of the company row does not
// change the copy.
import { z } from 'zod';
import { parseSelectionInput } from '../../../../../lib/selections/material-selection';
import { endedSessionResponse } from '../../../../../server/auth/ended-session';
import { createSessionClient } from '../../../../../server/auth/supabase-server';
import { reportRouteFailure } from '../../../../../server/errors/route-failure';
import { requireApiPermission, requirePermission } from '../../../../../server/permissions';
import { chooseCompanySelection } from '../../../../../server/selections/company-selections';
import {
  createSelection,
  listSelections,
} from '../../../../../server/selections/material-selections';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/material-selections';

const chooseSchema = z.object({ sourceSelectionId: z.uuid() }).strict();

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Ctx): Promise<Response> {
  try {
    const { id } = await params;
    const p = await requireApiPermission('view_projects');
    if (p instanceof Response) return p;
    if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
    const denied = requirePermission(p.ctx, 'view_projects', { projectId: id });
    if (denied) return denied;
    const r = await listSelections(createSessionClient(), id);
    if (!r.ok) return fail(404, 'project_not_found');
    return Response.json({ selections: r.value }, { status: 200, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}

export async function POST(request: Request, { params }: Ctx): Promise<Response> {
  try {
    const { id } = await params;
    const p = await requireApiPermission('edit_model');
    if (p instanceof Response) return p;
    if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
    const denied = requirePermission(p.ctx, 'edit_model', { projectId: id });
    if (denied) return denied;
    const raw: unknown = await request.json().catch(() => null);
    const chosen = chooseSchema.safeParse(raw);
    const selection = chosen.success ? null : parseSelectionInput(raw);
    if (!chosen.success && selection === null) return fail(400, 'invalid_input');
    const client = createSessionClient();
    const r = chosen.success
      ? await chooseCompanySelection(client, {
          projectId: id,
          companySelectionId: chosen.data.sourceSelectionId,
        })
      : await createSelection(client, { projectId: id, selection: selection! });
    if (!r.ok) {
      if (r.code === 'permission_denied')
        return fail(403, 'permission_denied', 'error.not_authorized');
      if (r.code === 'invalid_input') return fail(400, 'invalid_input');
      if (r.code === 'selection_not_found') return fail(404, 'selection_not_found');
      return fail(404, 'project_not_found');
    }
    return Response.json({ selection: r.value }, { status: 201, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
