// EZD-1104a (AC-EZD-1104a-1, -3; vault/build/assumptions/EZD-1104a.md Settled "Routing without changing the job
// queue", "Worker routes and the service key"): POST /api/worker/claim with `Authorization: Bearer <worker key>`.
// 200 `{ job: null }` when there is nothing for this worker (local first off, a stub runner in production, no queued
// render of its tiers); else `{ job }`: the claim (jobId, runId, the render's inputs, the lease in seconds), signed
// downloads of its guide image and mask, and the one signed upload of the result. The claim is leased for the
// Defaults render_worker_timeout; heartbeats with jobId and runId extend it; when it expires the cloud runner
// retakes the job. 401 for a missing or revoked key.
// EZD-3139: a bundle render's claim carries `bundle` (signed downloads of model.glb, materials.json, scene.json and
// each selection image of its own company the materials file names) in place of the guide and mask.
import {
  claimWorkerJob,
  workerDbClient,
  workerRoute,
  WORKER_HEADERS,
} from '../../../../server/renders/worker';

export const dynamic = 'force-dynamic';

const ROUTE = '/api/worker/claim';

export async function POST(request: Request): Promise<Response> {
  return workerRoute(request, ROUTE, async (key) => {
    const job = await claimWorkerJob(workerDbClient(), key);
    return Response.json({ job }, { status: 200, headers: WORKER_HEADERS });
  });
}
