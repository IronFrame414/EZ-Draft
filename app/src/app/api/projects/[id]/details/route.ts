// EZD-801 (S10 Tab: Library; S10 Permissions "View: View projects"; vault/build/assumptions/EZD-801.md Settled "How
// the editor is reached", "Detail number"; AC-EZD-801-1): the detail editor's lists. Order as the sheet-sets route:
// 401, 403, 404 (a malformed id or a project out of scope), then the session client.
// GET (View projects): 200 { details, nextNumber, library }: the project's live details newest first ("In this
// project"), the number a new detail takes (never one a deleted detail held), and the company detail library by
// title ("Company library"; empty until EZD-814), and (EZD-804) the company's custom hatches by name, and (EZD-817)
// the company's parts by name for Add part. A detail's content is read and saved with the model.
import { z } from 'zod';
import { createSessionClient } from '../../../../../server/auth/supabase-server';
import { endedSessionResponse } from '../../../../../server/auth/ended-session';
import { reportRouteFailure } from '../../../../../server/errors/route-failure';
import { requireApiPermission, requirePermission } from '../../../../../server/permissions';
import {
  loadLibraryDetails,
  loadLibraryHatches,
  loadLibraryParts,
  type LibraryHatchRow,
  type LibraryPartRow,
  loadProjectDetails,
  type LibraryDetailRow,
  type ProjectDetailRow,
} from '../../../../../server/details/detail';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/details';

export type DetailsAnswer = {
  details: ProjectDetailRow[];
  nextNumber: number;
  library: LibraryDetailRow[];
  hatches: LibraryHatchRow[];
  parts: LibraryPartRow[];
};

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
    const client = createSessionClient();
    const [project, library, hatches, parts] = await Promise.all([
      loadProjectDetails(client, id),
      loadLibraryDetails(client),
      loadLibraryHatches(client),
      loadLibraryParts(client),
    ]);
    if (project === null) return fail(404, 'project_not_found');
    const answer: DetailsAnswer = { ...project, library, hatches, parts };
    return Response.json(answer, { status: 200, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
