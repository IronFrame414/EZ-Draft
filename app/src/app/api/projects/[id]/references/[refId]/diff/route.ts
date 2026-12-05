// EZD-909b (S11 Inspector "Current vs Compared selects; change summary; Changes list"; S11 Permissions "View: View
// projects"; AC-EZD-909b-2 "choosing another pair queues one job, and a second visit to that pair uses the cached
// result"; vault/build/assumptions/EZD-909b.md Settled "A pair still building, or failed", "AC tests"): one pair of
// versions of a reference, Compared (`from`) then Current (`to`).
// - GET ?from=&to= reads the pair as it is, and never queues: 200 `{ diff }`, with `diff` null when the pair was
//   never asked for.
// - POST `{ fromVersionId, toVersionId }` asks for the pair (public.request_reference_diff: a ready pair is answered
//   from the cache, a queued one as it is, a new or failed one queued with one diff job), then answers the read.
// Order: 401, 403 without View projects, 404 for a malformed id, 403 outside the caller's scope, 400 (a bad query or
// body), 404 when either version is not a ready version of this reference. Never stored (no-store).
import { z } from 'zod';
import { createSessionClient } from '../../../../../../../server/auth/supabase-server';
import { endedSessionResponse } from '../../../../../../../server/auth/ended-session';
import { reportRouteFailure } from '../../../../../../../server/errors/route-failure';
import { requireApiPermission, requirePermission } from '../../../../../../../server/permissions';
import {
  isReferencePair,
  readReferenceDiff,
  requestReferenceDiff,
} from '../../../../../../../server/references/reference-diff';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/references/[refId]/diff';

const pairSchema = z.object({ fromVersionId: z.uuid(), toVersionId: z.uuid() }).strict();

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });
const notFound = () => fail(404, 'reference_not_found', 'error.file_not_found');

type Params = { params: Promise<{ id: string; refId: string }> };

async function gate(params: Params['params']) {
  const { id, refId } = await params;
  const p = await requireApiPermission('view_projects');
  if (p instanceof Response) return p;
  if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
  if (!z.uuid().safeParse(refId).success) return notFound();
  const denied = requirePermission(p.ctx, 'view_projects', { projectId: id });
  if (denied) return denied;
  return { id, refId };
}

async function handle(request: Request, params: Params['params'], method: 'GET' | 'POST') {
  try {
    const g = await gate(params);
    if (g instanceof Response) return g;
    let raw: unknown;
    if (method === 'GET') {
      const url = new URL(request.url);
      raw = {
        fromVersionId: url.searchParams.get('from'),
        toVersionId: url.searchParams.get('to'),
      };
    } else {
      try {
        raw = await request.json();
      } catch {
        return fail(400, 'invalid_input');
      }
    }
    const body = pairSchema.safeParse(raw);
    if (!body.success) return fail(400, 'invalid_input');
    const pair = body.data;
    const client = createSessionClient();
    if (!(await isReferencePair(client, { projectId: g.id, referenceId: g.refId, ...pair })))
      return notFound();
    if (method === 'POST') {
      const asked = await requestReferenceDiff(client, { projectId: g.id, ...pair });
      if (!asked.ok) {
        if (asked.code === 'permission_denied')
          return fail(403, 'permission_denied', 'error.not_authorized');
        if (asked.code === 'invalid_input') return fail(400, 'invalid_input');
        return notFound();
      }
    }
    const diff = await readReferenceDiff(client, {
      projectId: g.id,
      referenceId: g.refId,
      ...pair,
    });
    return Response.json({ diff }, { status: 200, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}

export async function GET(request: Request, { params }: Params): Promise<Response> {
  return handle(request, params, 'GET');
}

export async function POST(request: Request, { params }: Params): Promise<Response> {
  return handle(request, params, 'POST');
}
