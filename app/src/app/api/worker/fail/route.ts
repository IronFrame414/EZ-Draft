// EZD-3143 (2.5D build spec "Flow of one render" step 6 "A failure retries once, then shows Failed with the error";
// AC-EZD-3143-1, -3): POST /api/worker/fail with `Authorization: Bearer <worker key>` and `{ jobId, runId, code }`
// when the worker's claim of a bundle render failed before completion. The claim is checked first (key, job, run,
// still running, a bundle render of the worker's own company). The first failure puts the render back in the queue
// (Queued); the second fails it with the code (Failed), uncharged. 200 `{ status: 'queued' | 'failed' }`; 409
// worker_claim_lost when the claim finished, was retaken or is not a bundle render; 400 for an unknown code; 401 for a
// missing or revoked key.
import { z } from 'zod';
import {
  failWorkerJob,
  WORKER_FAIL_CODES,
  workerDbClient,
  workerFail,
  workerRoute,
  WORKER_HEADERS,
} from '../../../../server/renders/worker';

export const dynamic = 'force-dynamic';

const ROUTE = '/api/worker/fail';

const bodySchema = z.strictObject({ jobId: z.uuid(), runId: z.uuid(), code: z.enum(WORKER_FAIL_CODES) });

export async function POST(request: Request): Promise<Response> {
  return workerRoute(request, ROUTE, async (key, body) => {
    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) return workerFail(400, 'invalid_input', 'error.invalid_input');
    const status = await failWorkerJob(workerDbClient(), key, parsed.data);
    return Response.json({ status }, { status: 200, headers: WORKER_HEADERS });
  });
}
