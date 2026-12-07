// EZD-1613 (S19 Permissions "View: View projects"; S19 States "stale vs current model version"; vault/build/assumptions/
// EZD-1613.md Settled "Source picker": "A snapshot reads its takeoff row through a scope-checked route"): the stored
// takeoff of a sent version (EZD-1611c), for the Takeoff screen's source picker and its "{n} lines differ" count.
// GET: 401, 403 without View projects, 404 project_not_found (malformed id, out of scope, or another company's), then
// - `?version=<id>`: 200 `{ takeoff }` for that version, 404 version_not_found when the id is malformed or the
//   version has no stored takeoff the member can read (RLS: own company, projects in scope);
// - no `version`: 200 `{ takeoff }`, the newest stored takeoff of the project, or null when none is stored yet.
// The table stores quantities only (13b R2), so the answer carries no money for anyone.
import { z } from 'zod';
import { endedSessionResponse } from '../../../../../server/auth/ended-session';
import { createSessionClient } from '../../../../../server/auth/supabase-server';
import { reportRouteFailure } from '../../../../../server/errors/route-failure';
import { requireApiPermission, requirePermission } from '../../../../../server/permissions';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/takeoff';

type Ctx = { params: Promise<{ id: string }> };

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

const COLUMNS = 'model_version_id, computed_at, lines';

export async function GET(request: Request, ctx: Ctx): Promise<Response> {
  try {
    const p = await requireApiPermission('view_projects');
    if (p instanceof Response) return p;
    const { id } = await ctx.params;
    if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
    const denied = requirePermission(p.ctx, 'view_projects', { projectId: id });
    if (denied) return denied;
    const version = new URL(request.url).searchParams.get('version');
    if (version !== null && !z.uuid().safeParse(version).success)
      return fail(404, 'version_not_found');
    const client = createSessionClient();
    const base = client.from('takeoff').select(COLUMNS).eq('project_id', id);
    // The project read starts with the takeoff read (CLAUDE.md rule 11).
    const [project, row] = await Promise.all([
      client.from('project').select('id').eq('id', id).maybeSingle(),
      version !== null
        ? base.eq('model_version_id', version).maybeSingle()
        : base.order('computed_at', { ascending: false }).limit(1).maybeSingle(),
    ]);
    if (project.error) throw project.error;
    if (row.error) throw row.error;
    if (project.data === null) return fail(404, 'project_not_found');
    if (version !== null && row.data === null) return fail(404, 'version_not_found');
    const takeoff =
      row.data === null
        ? null
        : {
            versionId: row.data.model_version_id,
            computedAt: row.data.computed_at,
            lines: Array.isArray(row.data.lines) ? row.data.lines : [],
          };
    return Response.json({ takeoff }, { status: 200, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
