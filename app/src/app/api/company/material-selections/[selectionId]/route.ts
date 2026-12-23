// EZD-3131 (2.5D build spec "Selections and materials > Sources"; AC-EZD-3131-2, -3): one selection of the company's
// selections catalog. GET (View projects): 200 { selection }. PATCH (Edit catalog): body { kind, name, data }, the
// whole record, checked per kind; the kind may not change (400 invalid_input); 200 { selection }. Project rows copied
// from it before keep their own values. DELETE (Edit catalog): 200 { ok: true }; its copies stay, their source becomes
// null. 404 selection_not_found for a selection that is not in the company catalog. Never stored (no-store).
import { z } from 'zod';
import { parseSelectionInput } from '../../../../../lib/selections/material-selection';
import type { PermissionKey } from '../../../../../lib/permissions/catalog';
import { endedSessionResponse } from '../../../../../server/auth/ended-session';
import { createSessionClient } from '../../../../../server/auth/supabase-server';
import { reportRouteFailure } from '../../../../../server/errors/route-failure';
import { requireApiPermission } from '../../../../../server/permissions';
import {
  deleteCompanySelection,
  getCompanySelection,
  updateCompanySelection,
} from '../../../../../server/selections/company-selections';
import type { SelectionRefusal } from '../../../../../server/selections/material-selections';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/company/material-selections/[selectionId]';

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

type Ctx = { params: Promise<{ selectionId: string }> };

function refused(code: SelectionRefusal): Response {
  if (code === 'permission_denied') return fail(403, 'permission_denied', 'error.not_authorized');
  if (code === 'kind_changed' || code === 'invalid_input') return fail(400, 'invalid_input');
  return fail(404, 'selection_not_found');
}

async function gate(params: Ctx['params'], permission: PermissionKey) {
  const { selectionId } = await params;
  const p = await requireApiPermission(permission);
  if (p instanceof Response) return p;
  if (!z.uuid().safeParse(selectionId).success) return fail(404, 'selection_not_found');
  return selectionId;
}

async function failed(e: unknown): Promise<Response> {
  const ended = await endedSessionResponse(e);
  if (ended) return ended;
  await reportRouteFailure(e, ROUTE);
  return fail(500, 'db_unavailable');
}

export async function GET(_request: Request, { params }: Ctx): Promise<Response> {
  try {
    const id = await gate(params, 'view_projects');
    if (id instanceof Response) return id;
    const r = await getCompanySelection(createSessionClient(), id);
    if (!r.ok) return refused(r.code);
    return Response.json({ selection: r.value }, { status: 200, headers });
  } catch (e) {
    return failed(e);
  }
}

export async function PATCH(request: Request, { params }: Ctx): Promise<Response> {
  try {
    const id = await gate(params, 'edit_catalog');
    if (id instanceof Response) return id;
    const selection = parseSelectionInput(await request.json().catch(() => null));
    if (selection === null) return fail(400, 'invalid_input');
    const r = await updateCompanySelection(createSessionClient(), { selectionId: id, selection });
    if (!r.ok) return refused(r.code);
    return Response.json({ selection: r.value }, { status: 200, headers });
  } catch (e) {
    return failed(e);
  }
}

export async function DELETE(_request: Request, { params }: Ctx): Promise<Response> {
  try {
    const id = await gate(params, 'edit_catalog');
    if (id instanceof Response) return id;
    const r = await deleteCompanySelection(createSessionClient(), id);
    if (!r.ok) return refused(r.code);
    return Response.json({ ok: true }, { status: 200, headers });
  } catch (e) {
    return failed(e);
  }
}
