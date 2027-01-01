// EZD-1119 (AC-EZD-1119-1; vault/build/assumptions/EZD-1119.md Settled "Finish schedule rows", "Which renders print",
// "The drawing list has no image item": "On screen: the 1600 px copy through a signed link"): what the Sheets screen
// draws R1.0 with. Order as the sheet-sets route: 401, 403, 404 (a malformed id or a project out of scope), 400 (the
// query), then the session client, whose RLS checks again.
// GET (View projects) ?items=<id>,<id>...: 200 { items, renders }: the project's material selections the model's
// filled slots name (EZD-3136: kind, name and the values the finish schedule prints; never a link, a supplier, a lead
// time or a price), and the client-ready renders R1.0 prints (one
// per code) with a signed link to each 1600 px copy (no cost field).
import { z } from 'zod';
import { createSessionClient } from '../../../../../server/auth/supabase-server';
import { endedSessionResponse } from '../../../../../server/auth/ended-session';
import { reportRouteFailure } from '../../../../../server/errors/route-failure';
import { requireApiPermission, requirePermission } from '../../../../../server/permissions';
import { FINISH_ITEMS_MAX, loadFinishRenders, type FinishRendersAnswer } from '../../../../../server/sheets/finish-renders';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/finish-renders';

export type { FinishRendersAnswer };

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

type Ctx = { params: Promise<{ id: string }> };

const itemsSchema = z.array(z.uuid()).max(FINISH_ITEMS_MAX);

export async function GET(request: Request, { params }: Ctx): Promise<Response> {
  try {
    const { id } = await params;
    const p = await requireApiPermission('view_projects');
    if (p instanceof Response) return p;
    if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
    const denied = requirePermission(p.ctx, 'view_projects', { projectId: id });
    if (denied) return denied;
    const raw = new URL(request.url).searchParams.get('items');
    const items = itemsSchema.safeParse(raw === null || raw === '' ? [] : raw.split(','));
    if (!items.success) return fail(400, 'invalid_input');
    const client = createSessionClient();
    const project = await client.from('project').select('id').eq('id', id).maybeSingle();
    if (project.error) throw project.error;
    if (project.data === null) return fail(404, 'project_not_found');
    const answer: FinishRendersAnswer = await loadFinishRenders(client, id, items.data);
    return Response.json(answer, { status: 200, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
