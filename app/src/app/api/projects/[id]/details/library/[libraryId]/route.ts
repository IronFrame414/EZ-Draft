// EZD-814 (AC-EZD-814-1; S10 Tab: Library "copy a saved detail into the job"; S10 Permissions "View: View projects";
// vault/build/assumptions/EZD-814.md Settled "Library copy"): one company library detail with its content, for the
// detail editor to copy into the project (the copy is written with the model: Edit model and the edit lock). Order as
// the details route: 401, 403, 404 (a malformed id or a project out of scope), then the session client (RLS: the claim
// tenant; another company's row reads as not found).
// GET → 200 { detail: { id, title, scale, data } }; 404 library_item_not_found.
import { z } from 'zod';
import { createSessionClient } from '../../../../../../../server/auth/supabase-server';
import { endedSessionResponse } from '../../../../../../../server/auth/ended-session';
import { reportRouteFailure } from '../../../../../../../server/errors/route-failure';
import { requireApiPermission, requirePermission } from '../../../../../../../server/permissions';
import {
  readLibraryDetailContent,
  type LibraryDetailContent,
} from '../../../../../../../server/details/library-copy';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/details/library/[libraryId]';

export type LibraryDetailAnswer = { detail: LibraryDetailContent };

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

type Ctx = { params: Promise<{ id: string; libraryId: string }> };

export async function GET(_request: Request, { params }: Ctx): Promise<Response> {
  try {
    const { id, libraryId } = await params;
    const p = await requireApiPermission('view_projects');
    if (p instanceof Response) return p;
    if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
    const denied = requirePermission(p.ctx, 'view_projects', { projectId: id });
    if (denied) return denied;
    if (!z.uuid().safeParse(libraryId).success) return fail(404, 'library_item_not_found');
    const detail = await readLibraryDetailContent(createSessionClient(), libraryId);
    if (detail === null) return fail(404, 'library_item_not_found');
    const answer: LibraryDetailAnswer = { detail };
    return Response.json(answer, { status: 200, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
