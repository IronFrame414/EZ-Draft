// EZD-817 (S15h Validation & warnings "Deleting a library item used in projects shows how many projects hold copies;
// copies stay unchanged"; vault/build/assumptions/EZD-817.md Settled "Delete shows how many projects hold copies"):
// GET ?kind=detail|part|hatch&id=<uuid> → 200 { count }: how many of the company's projects hold a copy in their
// working model (public.library_usage, which counts the caller's company only). Order: 401, 403 (no Libraries
// switch), 400 (query), then the session client.
import { z } from 'zod';
import { endedSessionResponse } from '../../../../../server/auth/ended-session';
import { createSessionClient } from '../../../../../server/auth/supabase-server';
import { libraryUsageCount } from '../../../../../server/libraries/library-details';
import { reportRouteFailure } from '../../../../../server/errors/route-failure';
import { requireApiPermission } from '../../../../../server/permissions';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/settings/libraries/usage';
const KINDS = ['detail', 'part', 'hatch'] as const;

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

export async function GET(request: Request): Promise<Response> {
  try {
    const p = await requireApiPermission('settings_libraries');
    if (p instanceof Response) return p;
    const params = new URL(request.url).searchParams;
    const kind = params.get('kind');
    const id = params.get('id');
    if (
      kind === null ||
      !(KINDS as readonly string[]).includes(kind) ||
      !z.uuid().safeParse(id).success
    )
      return fail(400, 'invalid_input');
    const count = await libraryUsageCount(
      createSessionClient(),
      kind as 'detail' | 'part' | 'hatch',
      id as string,
    );
    return Response.json({ count }, { status: 200, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
