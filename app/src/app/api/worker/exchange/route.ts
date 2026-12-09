// EZD-1104a (S15f "one-time worker token"; 13b R14, R18; vault/build/assumptions/EZD-1104a.md Settled "Where the
// one-time token lives", "Worker routes and the service key"): POST /api/worker/exchange `{ token, name }`. The
// worker trades the token shown once on Settings > Render models for its own key (32 random bytes, base64url; only
// its sha-256 is stored). The token works once and for 1 hour; anything else is 401. Rate-limited per address with
// EZD-033's throttle (kind 'link', the per-address count only): past the limit 429. Reaches the database as anon
// through render_worker_exchange (server/renders/worker.ts).
import { z } from 'zod';
import {
  clientIp,
  throttleKey,
  throttleSettle,
  throttleTake,
} from '../../../../server/auth/throttle';
import {
  exchangeWorkerToken,
  isWorkerSecret,
  workerCaught,
  workerDbClient,
  workerFail,
  WORKER_HEADERS,
} from '../../../../server/renders/worker';

export const dynamic = 'force-dynamic';

const ROUTE = '/api/worker/exchange';

const bodySchema = z.strictObject({
  token: z.string().refine(isWorkerSecret),
  name: z.string().trim().min(1).max(80),
});

export async function POST(request: Request): Promise<Response> {
  try {
    const db = workerDbClient();
    const ip = clientIp(request.headers, process.env);
    const take = await throttleTake(db, 'link', null, ip === null ? null : throttleKey('ip', ip));
    if (!take.allowed) return workerFail(429, 'too_many_requests', 'error.too_many_requests');

    let raw: unknown;
    try {
      raw = await request.json();
    } catch {
      return workerFail(400, 'invalid_input', 'error.invalid_input');
    }
    const parsed = bodySchema.safeParse(raw);
    if (!parsed.success) return workerFail(400, 'invalid_input', 'error.invalid_input');

    const r = await exchangeWorkerToken(db, parsed.data.token, parsed.data.name);
    // A good token does not count against the address (EZD-033 settle).
    await throttleSettle(db, take.attemptId, take.ipAttemptId);
    return Response.json(
      { key: r.key, workerId: r.workerId, company: r.company },
      { status: 200, headers: WORKER_HEADERS },
    );
  } catch (e) {
    return workerCaught(e, ROUTE);
  }
}
