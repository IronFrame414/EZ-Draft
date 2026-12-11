// EZD-417 (03c edge_profile; S04b Permissions "View projects: view pieces, overhangs, profiles"; S04b Controls "Edge
// profile card | Pick profile from library"): the company's edge profile library, in library order. Order: 401,
// 403 (no View projects), then 200 `{ profiles: [{ id, key, name, sectionSvg }] }`. No price is stored on a profile.
// EZD-1617 (S15e Decision 3; vault/build/assumptions/EZD-1617.md Settled "Edge profile library"): the GET shape is
// unchanged; the Settings page reads `custom`, `thickness` and `radius` on the server.
// POST: Settings › Catalog "Custom profile". settings_catalog (403), then `{ name, thickness, radius }` (inches; 400
// invalid_input), drawn as a simple section (customSectionSvg) and added through add_edge_profile (409 name_taken when
// another profile has the name). 201 `{ profile }`; emits catalog.settings_updated (parts ['edge_profiles']; a failed
// emit is reported and does not fail the add).
import { endedSessionResponse } from '../../../server/auth/ended-session';
import { createSessionClient } from '../../../server/auth/supabase-server';
import { listEdgeProfiles } from '../../../server/countertops/edge-profiles';
import { reportRouteFailure } from '../../../server/errors/route-failure';
import { requireApiPermission } from '../../../server/permissions';
import { addEdgeProfile, emitEdgeLibraryUpdated } from '../../../server/countertops/edge-profiles';
import { customSectionSvg, parseEdgeProfileBody } from '../../../lib/catalog/edge-library';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/edge-profiles';

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

export async function GET(): Promise<Response> {
  try {
    const p = await requireApiPermission('view_projects');
    if (p instanceof Response) return p;
    // The editor's shape (EZD-417); custom, thickness and radius are Settings › Catalog's (read on its page).
    const profiles = (await listEdgeProfiles(createSessionClient())).map(({ id, key, name, sectionSvg }) => ({
      id,
      key,
      name,
      sectionSvg,
    }));
    return Response.json({ profiles }, { status: 200, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const p = await requireApiPermission('settings_catalog');
    if (p instanceof Response) return p;
    let raw: unknown;
    try {
      raw = await request.json();
    } catch {
      return fail(400, 'invalid_input');
    }
    const body = parseEdgeProfileBody(raw, 'add');
    if (body === null || body.name === undefined || body.thickness === undefined || body.radius === undefined) {
      return fail(400, 'invalid_input');
    }
    const added = await addEdgeProfile(createSessionClient(), {
      name: body.name,
      thickness: body.thickness,
      radius: body.radius,
      sectionSvg: customSectionSvg(body.thickness, body.radius),
    });
    if (!added.ok) {
      if (added.code === 'permission_denied') return fail(403, 'permission_denied', 'error.not_authorized');
      if (added.code === 'name_taken') return fail(409, 'name_taken', 'error.edge_profile_name_taken');
      return fail(400, 'invalid_input');
    }
    await emitEdgeLibraryUpdated(p, added.tenantId, ROUTE);
    return Response.json({ profile: added.profile }, { status: 201, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
