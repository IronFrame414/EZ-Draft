// EZD-734 (AC-EZD-734-1, -2; vault/build/assumptions/EZD-734.md Settled "Where who signed and when shows": "in the tile
// layout panel (EZD-733)"): the tile layout's client sign-off for the room's floor tile fields. Order as the sheet-sets
// route: 401, 403, 404 (a malformed id or a project out of scope), then the session client.
// GET (View projects): 200 { tileSignoff }: who signed and when, in the client's time zone, and whether the layout
// changed since (the saved working copy against the approved version); null before any sign-off. No email, IP or
// signature path.
import { z } from 'zod';
import { createSessionClient } from '../../../../../server/auth/supabase-server';
import { endedSessionResponse } from '../../../../../server/auth/ended-session';
import { reportRouteFailure } from '../../../../../server/errors/route-failure';
import { requireApiPermission, requirePermission } from '../../../../../server/permissions';
import { loadTileSignoff } from '../../../../../server/sheets/tile-signoff';
import type { TileSignoff } from '../../../../../lib/sheets/tile-signoff';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/tile-signoff';

export type TileSignoffAnswer = { tileSignoff: TileSignoff | null };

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
    const tileSignoff = await loadTileSignoff(createSessionClient(), id);
    if (tileSignoff === 'not_found') return fail(404, 'project_not_found');
    const answer: TileSignoffAnswer = { tileSignoff };
    return Response.json(answer, { status: 200, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
