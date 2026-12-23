// EZD-3124 (2.5D build spec "Selection types"; AC-EZD-3124-1, -3): one material selection of a project.
// GET (View projects, project scope): 200 { selection }. PATCH (Edit model, no lock): body { kind, name, data }, the
// whole record, checked per kind; the kind may not change (400 invalid_input); 200 { selection }. DELETE (Edit
// model): 200 { ok: true }; a slot that pointed at it reads as empty (EZD-3125). 404 project_not_found, 404
// selection_not_found for a selection that is not in the project. Never stored (no-store).
import { z } from 'zod';
import { parseSelectionInput } from '../../../../../../lib/selections/material-selection';
import { endedSessionResponse } from '../../../../../../server/auth/ended-session';
import { createSessionClient } from '../../../../../../server/auth/supabase-server';
import { reportRouteFailure } from '../../../../../../server/errors/route-failure';
import { requireApiPermission, requirePermission } from '../../../../../../server/permissions';
import type { PermissionKey } from '../../../../../../lib/permissions/catalog';
import {
  deleteSelection,
  getSelection,
  updateSelection,
  type SelectionRefusal,
} from '../../../../../../server/selections/material-selections';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/material-selections/[selectionId]';

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

type Ctx = { params: Promise<{ id: string; selectionId: string }> };

function refused(code: SelectionRefusal): Response {
  if (code === 'permission_denied') return fail(403, 'permission_denied', 'error.not_authorized');
  if (code === 'selection_not_found') return fail(404, 'selection_not_found');
  if (code === 'kind_changed' || code === 'invalid_input') return fail(400, 'invalid_input');
  return fail(404, 'project_not_found');
}

async function gate(params: Ctx['params'], permission: PermissionKey) {
  const { id, selectionId } = await params;
  const p = await requireApiPermission(permission);
  if (p instanceof Response) return p;
  if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
  const denied = requirePermission(p.ctx, permission, { projectId: id });
  if (denied) return denied;
  if (!z.uuid().safeParse(selectionId).success) return fail(404, 'selection_not_found');
  return { id, selectionId };
}

async function failed(e: unknown): Promise<Response> {
  const ended = await endedSessionResponse(e);
  if (ended) return ended;
  await reportRouteFailure(e, ROUTE);
  return fail(500, 'db_unavailable');
}

export async function GET(_request: Request, { params }: Ctx): Promise<Response> {
  try {
    const g = await gate(params, 'view_projects');
    if (g instanceof Response) return g;
    const r = await getSelection(createSessionClient(), {
      projectId: g.id,
      selectionId: g.selectionId,
    });
    if (!r.ok) return refused(r.code);
    return Response.json({ selection: r.value }, { status: 200, headers });
  } catch (e) {
    return failed(e);
  }
}

export async function PATCH(request: Request, { params }: Ctx): Promise<Response> {
  try {
    const g = await gate(params, 'edit_model');
    if (g instanceof Response) return g;
    const selection = parseSelectionInput(await request.json().catch(() => null));
    if (selection === null) return fail(400, 'invalid_input');
    const r = await updateSelection(createSessionClient(), {
      projectId: g.id,
      selectionId: g.selectionId,
      selection,
    });
    if (!r.ok) return refused(r.code);
    return Response.json({ selection: r.value }, { status: 200, headers });
  } catch (e) {
    return failed(e);
  }
}

export async function DELETE(_request: Request, { params }: Ctx): Promise<Response> {
  try {
    const g = await gate(params, 'edit_model');
    if (g instanceof Response) return g;
    const r = await deleteSelection(createSessionClient(), {
      projectId: g.id,
      selectionId: g.selectionId,
    });
    if (!r.ok) return refused(r.code);
    return Response.json({ ok: true }, { status: 200, headers });
  } catch (e) {
    return failed(e);
  }
}
