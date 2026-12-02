// EZD-1713 (AC-EZD-1713-1; vault/build/assumptions/EZD-1713.md Settled "Onboarding steps"): finishes one
// onboarding step for the signed-in member's company. Order: 401, 403 (no Company settings switch), 400 (body),
// then the one write path `onboarding_advance` under the member's session (it checks the switch again), then 200
// with the step now current (null when onboarding is finished). A step that is not the current one changes
// nothing, so a repeat is safe.
import { endedSessionResponse } from '../../../server/auth/ended-session';
import { createSessionClient } from '../../../server/auth/supabase-server';
import { reportRouteFailure } from '../../../server/errors/route-failure';
import { advanceOnboarding } from '../../../server/onboarding/onboarding';
import { requireApiPermission } from '../../../server/permissions';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/onboarding';

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

export async function POST(request: Request): Promise<Response> {
  try {
    const p = await requireApiPermission('settings_company');
    if (p instanceof Response) return p;

    let raw: unknown;
    try {
      raw = await request.json();
    } catch {
      return fail(400, 'invalid_input');
    }
    const step = (raw as { step?: unknown } | null)?.step;
    if (step !== 'company' && step !== 'team') return fail(400, 'invalid_input');

    try {
      const now = await advanceOnboarding(createSessionClient(), step);
      return Response.json({ step: now }, { status: 200, headers });
    } catch (e) {
      if ((e as { code?: unknown }).code === '42501') {
        return fail(403, 'permission_denied', 'error.not_authorized');
      }
      throw e;
    }
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
