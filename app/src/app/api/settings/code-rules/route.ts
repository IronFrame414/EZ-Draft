// EZD-1710 (S15g; Settled "Permission", "AC-1 every registered rule"): GET the Code edition page's rule list, every
// rule the engine registry holds with the company's verified state, and the signed-in person's name for the Verified
// by field. settings_code_edition (403 without it), the page switch that both views the list and marks rules.
import { requireApiPermission } from '../../../../server/permissions';
import { createSessionClient } from '../../../../server/auth/supabase-server';
import { endedSessionResponse } from '../../../../server/auth/ended-session';
import { reportRouteFailure } from '../../../../server/errors/route-failure';
import { loadCodeRuleList } from '../../../../server/code-check/code-rules';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/settings/code-rules';

export async function GET(): Promise<Response> {
  try {
    const p = await requireApiPermission('settings_code_edition');
    if (p instanceof Response) return p;
    const client = createSessionClient();
    const [rules, me] = await Promise.all([
      loadCodeRuleList(client),
      client.from('app_user').select('name').eq('id', p.session.appUserId).maybeSingle(),
    ]);
    if (me.error) throw me.error;
    return Response.json({ rules, userName: me.data?.name ?? null }, { status: 200, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return Response.json(
      { error: { code: 'db_unavailable', message_key: 'error.db_unavailable' } },
      { status: 500, headers },
    );
  }
}
