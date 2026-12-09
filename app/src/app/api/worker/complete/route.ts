// EZD-1104a (vault/build/assumptions/EZD-1104a.md Settled "What a worker result goes through", "Cost of a worker
// render"): POST /api/worker/complete with `Authorization: Bearer <worker key>` and `{ jobId, runId }`, after the
// worker uploaded its PNG to the claim's signed upload. The claim is checked first (key, job, run, still running);
// then the same completion as the cloud job (1600 px and 400 px copies, Needs review, the review item and
// notification, render.completed), ran_on 'worker' at $0.00 with no allowance drawn. 200 `{ renderId }`; 409
// worker_claim_lost when the claim finished or was retaken; 400 when the upload is missing or not an image; 401 for a
// missing or revoked key.
import { z } from 'zod';
import { JobError } from '../../../../server/jobs/errors';
import {
  completeWorkerJob,
  WorkerError,
  workerDbClient,
  workerFail,
  workerRoute,
  WORKER_HEADERS,
} from '../../../../server/renders/worker';

export const dynamic = 'force-dynamic';

const ROUTE = '/api/worker/complete';

const bodySchema = z.strictObject({ jobId: z.uuid(), runId: z.uuid() });

export async function POST(request: Request): Promise<Response> {
  return workerRoute(request, ROUTE, async (key, body) => {
    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) return workerFail(400, 'invalid_input', 'error.invalid_input');
    try {
      const done = await completeWorkerJob(workerDbClient(), key, parsed.data);
      return Response.json({ renderId: done.renderId }, { status: 200, headers: WORKER_HEADERS });
    } catch (e) {
      if (e instanceof JobError) {
        // The upload is not a readable image, or the render moved on under the claim.
        if (e.code === 'render_image_unreadable') throw new WorkerError('invalid_input');
        if (e.code === 'render_not_found' || e.code === 'render_not_pending') {
          throw new WorkerError('worker_claim_lost');
        }
      }
      throw e;
    }
  });
}
