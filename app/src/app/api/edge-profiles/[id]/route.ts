// EZD-1617 (S15e Decision 3 "The edge profile library (... custom: name and section drawing) is managed here";
// vault/build/assumptions/EZD-1617.md Settled "Edge profile library": the six standard profiles are fixed; "Replace
// drawing" uploads an SVG, cleaned by the company-logo sanitiser (server/company/svg-logo.ts), into section_svg; a
// custom profile offered on any top cannot be removed): one custom profile of the company library.
// PATCH: settings_catalog (403), then `{ name?, thickness?, radius?, sectionSvg? }` (inches; 400 invalid_input). A
// changed thickness or radius redraws the simple section unless the body brings a drawing. sectionSvg is cleaned
// first: not an SVG is 400 drawing_not_svg, one the cleaner refuses (or too long) 400 drawing_unreadable. Then
// update_edge_profile: 404 not_found (not the company's), 409 standard_profile (one of the six), 409 name_taken. 200
// `{ profile }`.
// DELETE: settings_catalog (403); 404 not_found; 409 standard_profile; 409 profile_in_use with `tops` and `projects`
// while any top offers it. 204.
// Both emit catalog.settings_updated (parts ['edge_profiles']; no money); a failed emit does not fail the change.
import { endedSessionResponse } from '../../../../server/auth/ended-session';
import { createSessionClient } from '../../../../server/auth/supabase-server';
import { cleanSvg } from '../../../../server/company/svg-logo';
import {
  deleteEdgeProfile,
  emitEdgeLibraryUpdated,
  readEdgeProfile,
  updateEdgeProfile,
  type EdgeWriteFailure,
} from '../../../../server/countertops/edge-profiles';
import { reportRouteFailure } from '../../../../server/errors/route-failure';
import { requireApiPermission } from '../../../../server/permissions';
import { customSectionSvg, EDGE_SVG_MAX, parseEdgeProfileBody } from '../../../../lib/catalog/edge-library';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/edge-profiles/[id]';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Ctx = { params: Promise<{ id: string }> };

const fail = (status: number, code: string, messageKey = `error.${code}`, extra: Record<string, unknown> = {}) =>
  Response.json({ error: { code, message_key: messageKey, ...extra } }, { status, headers });

function refused(f: EdgeWriteFailure): Response {
  switch (f.code) {
    case 'permission_denied':
      return fail(403, 'permission_denied', 'error.not_authorized');
    case 'not_found':
      return fail(404, 'not_found');
    case 'standard_profile':
      return fail(409, 'standard_profile', 'error.not_authorized');
    case 'name_taken':
      return fail(409, 'name_taken', 'error.edge_profile_name_taken');
    case 'profile_in_use':
      return fail(409, 'profile_in_use', 'office.catalog_settings.edge_in_use', {
        tops: f.tops,
        projects: f.projects,
      });
    default:
      return fail(400, 'invalid_input');
  }
}

export async function PATCH(request: Request, { params }: Ctx): Promise<Response> {
  try {
    const p = await requireApiPermission('settings_catalog');
    if (p instanceof Response) return p;
    const { id } = await params;
    if (!UUID.test(id)) return fail(404, 'not_found');
    let raw: unknown;
    try {
      raw = await request.json();
    } catch {
      return fail(400, 'invalid_input');
    }
    const body = parseEdgeProfileBody(raw, 'change');
    if (body === null) return fail(400, 'invalid_input');

    let sectionSvg: string | undefined;
    if (body.sectionSvg !== undefined) {
      const cleaned = cleanSvg(body.sectionSvg);
      if (!cleaned.ok) {
        return cleaned.code === 'logo_wrong_type'
          ? fail(400, 'drawing_not_svg', 'office.catalog_settings.edge_drawing_not_svg')
          : fail(400, 'drawing_unreadable', 'office.catalog_settings.edge_drawing_unreadable');
      }
      if (cleaned.svg.length > EDGE_SVG_MAX) {
        return fail(400, 'drawing_unreadable', 'office.catalog_settings.edge_drawing_unreadable');
      }
      sectionSvg = cleaned.svg;
    }

    const client = createSessionClient();
    if (sectionSvg === undefined && (body.thickness !== undefined || body.radius !== undefined)) {
      const current = await readEdgeProfile(client, id);
      if (current === null) return fail(404, 'not_found');
      const thickness = body.thickness ?? current.thickness ?? null;
      const radius = body.radius ?? current.radius ?? 0;
      if (thickness !== null) sectionSvg = customSectionSvg(thickness, radius);
    }

    const saved = await updateEdgeProfile(client, id, {
      ...(body.name === undefined ? {} : { name: body.name }),
      ...(body.thickness === undefined ? {} : { thickness: body.thickness }),
      ...(body.radius === undefined ? {} : { radius: body.radius }),
      ...(sectionSvg === undefined ? {} : { sectionSvg }),
    });
    if (!saved.ok) return refused(saved);
    await emitEdgeLibraryUpdated(p, saved.tenantId, ROUTE);
    return Response.json({ profile: saved.profile }, { status: 200, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}

export async function DELETE(_request: Request, { params }: Ctx): Promise<Response> {
  try {
    const p = await requireApiPermission('settings_catalog');
    if (p instanceof Response) return p;
    const { id } = await params;
    if (!UUID.test(id)) return fail(404, 'not_found');
    const removed = await deleteEdgeProfile(createSessionClient(), id);
    if (!removed.ok) return refused(removed);
    await emitEdgeLibraryUpdated(p, removed.tenantId, ROUTE);
    return new Response(null, { status: 204, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
