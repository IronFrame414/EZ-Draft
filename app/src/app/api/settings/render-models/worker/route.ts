// EZD-1104a (S15f Local render worker; Q-0210; 13b R2, R14, R18; vault/build/assumptions/EZD-1104a.md Settled "Who
// may connect a worker", "Where the one-time token lives", "How a key is revoked", "Where "Use local worker first" is
// stored"). settings_render_models for all three (403 without it):
// GET: the worker card's numbers (render_worker_summary; Cloud fallback dollars only with see_company_costs, and
//   never for a company on credits, EZD-1714).
// POST: Connect worker. A new one-time token (shown once, never stored in the clear, 1 hour, single use); the
//   current worker is disconnected at once. 200 `{ token, expiresAt, revoked }`.
// PATCH `{ localFirst: boolean }`: the Use local worker first switch. 200 with the card's numbers.
import { z } from 'zod';
import { createSessionClient } from '../../../../../server/auth/supabase-server';
import { endedSessionResponse } from '../../../../../server/auth/ended-session';
import { reportRouteFailure } from '../../../../../server/errors/route-failure';
import { requireApiPermission } from '../../../../../server/permissions';
import { loadRenderCredits } from '../../../../../server/renders/credits';
import {
  connectWorker,
  loadWorkerSummary,
  setLocalFirst,
} from '../../../../../server/renders/worker';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/settings/render-models/worker';

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

const patchSchema = z.strictObject({ localFirst: z.boolean() });

// EZD-1714 (AC-EZD-1714-5): the card's numbers; a company on credits (or in its trial) never gets cloudUsd, the sum of
// its cloud renders' provider cost. The two reads start together.
async function summary(client: ReturnType<typeof createSessionClient>) {
  const [s, credits] = await Promise.all([loadWorkerSummary(client), loadRenderCredits(client)]);
  if (credits.mode !== 'none') delete s.cloudUsd;
  return s;
}

async function caught(e: unknown): Promise<Response> {
  const ended = await endedSessionResponse(e);
  if (ended) return ended;
  await reportRouteFailure(e, ROUTE);
  return fail(500, 'db_unavailable');
}

export async function GET(): Promise<Response> {
  try {
    const p = await requireApiPermission('settings_render_models');
    if (p instanceof Response) return p;
    return Response.json(await summary(createSessionClient()), { status: 200, headers });
  } catch (e) {
    return caught(e);
  }
}

export async function POST(): Promise<Response> {
  try {
    const p = await requireApiPermission('settings_render_models');
    if (p instanceof Response) return p;
    const r = await connectWorker(createSessionClient());
    if (!r.ok) return fail(403, 'permission_denied', 'error.not_authorized');
    return Response.json(
      { token: r.token, expiresAt: r.expiresAt, revoked: r.revoked },
      { status: 200, headers },
    );
  } catch (e) {
    return caught(e);
  }
}

export async function PATCH(request: Request): Promise<Response> {
  try {
    const p = await requireApiPermission('settings_render_models');
    if (p instanceof Response) return p;
    let raw: unknown;
    try {
      raw = await request.json();
    } catch {
      return fail(400, 'invalid_input');
    }
    const parsed = patchSchema.safeParse(raw);
    if (!parsed.success) return fail(400, 'invalid_input');
    const client = createSessionClient();
    const r = await setLocalFirst(client, parsed.data.localFirst);
    if (!r.ok) return fail(403, 'permission_denied', 'error.not_authorized');
    return Response.json(await summary(client), { status: 200, headers });
  } catch (e) {
    return caught(e);
  }
}
