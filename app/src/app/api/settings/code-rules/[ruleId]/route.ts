// EZD-1710 (S15g; Settled "Permission", "Editing a verified rule's section"): one rule's review.
// POST `{ note? }`: Mark verified, recording the signed-in person and now. PATCH `{ sectionNext, note }`: Edit rule,
// the typed 9th Edition section ('' is the catalog's) and the note; a changed section clears the verification.
// settings_code_edition (403), then a rule the engine registry holds and a valid body (400 invalid_input), then the
// database function under the member's session (it checks the switch again).
import { z } from 'zod';
import { requireApiPermission } from '../../../../../server/permissions';
import { createSessionClient } from '../../../../../server/auth/supabase-server';
import { endedSessionResponse } from '../../../../../server/auth/ended-session';
import { reportRouteFailure } from '../../../../../server/errors/route-failure';
import {
  editRule,
  isRegisteredRule,
  markRuleVerified,
  type ReviewOutcome,
} from '../../../../../server/code-check/code-rules';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ ruleId: string }> };

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/settings/code-rules/[ruleId]';

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

const VerifyBody = z.object({ note: z.string().max(4000).optional() });
const EditBody = z.object({
  sectionNext: z.string().max(200),
  note: z.string().max(4000),
});

async function body(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return undefined;
  }
}

function answer(out: ReviewOutcome): Response {
  if (!out.ok) {
    return out.code === 'permission_denied'
      ? fail(403, 'permission_denied', 'error.not_authorized')
      : fail(400, 'invalid_input');
  }
  return Response.json(out.review, { status: 200, headers });
}

async function failed(e: unknown): Promise<Response> {
  const ended = await endedSessionResponse(e);
  if (ended) return ended;
  await reportRouteFailure(e, ROUTE);
  return fail(500, 'db_unavailable');
}

export async function POST(request: Request, { params }: Ctx): Promise<Response> {
  try {
    const p = await requireApiPermission('settings_code_edition');
    if (p instanceof Response) return p;
    const { ruleId } = await params;
    if (!isRegisteredRule(ruleId)) return fail(400, 'invalid_input');
    const parsed = VerifyBody.safeParse(await body(request));
    if (!parsed.success) return fail(400, 'invalid_input');
    return answer(await markRuleVerified(createSessionClient(), { ruleId, note: parsed.data.note ?? '' }));
  } catch (e) {
    return failed(e);
  }
}

export async function PATCH(request: Request, { params }: Ctx): Promise<Response> {
  try {
    const p = await requireApiPermission('settings_code_edition');
    if (p instanceof Response) return p;
    const { ruleId } = await params;
    if (!isRegisteredRule(ruleId)) return fail(400, 'invalid_input');
    const parsed = EditBody.safeParse(await body(request));
    if (!parsed.success) return fail(400, 'invalid_input');
    return answer(await editRule(createSessionClient(), { ruleId, ...parsed.data }));
  } catch (e) {
    return failed(e);
  }
}
