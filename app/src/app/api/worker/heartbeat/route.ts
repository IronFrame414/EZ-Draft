// EZD-1104a (AC-EZD-1104a-1, -2; vault/build/assumptions/EZD-1104a.md Settled "Routing without changing the job
// queue", "A stub runner must never take production renders"): POST /api/worker/heartbeat with
// `Authorization: Bearer <worker key>` and `{ gpuLabel, gpuMemoryGb, workerVersion, runner, tiers, jobId?, runId? }`.
// Marks the worker alive (renders route to it while the heartbeat is within the Defaults render_worker_timeout) and,
// with jobId and runId, extends that claim's lease. A stub runner in production is never routed renders.
// 401 for a missing or revoked key.
import { z } from 'zod';
import { RENDER_TIERS } from '../../../../lib/render-settings/models';
import { isProduction } from '../../../../server/render-settings/render-settings';
import {
  workerDbClient,
  workerFail,
  workerHeartbeat,
  workerRoute,
  WORKER_HEADERS,
} from '../../../../server/renders/worker';

export const dynamic = 'force-dynamic';

const ROUTE = '/api/worker/heartbeat';

const text = (max: number) => z.string().trim().max(max).nullable().optional();

const bodySchema = z.strictObject({
  gpuLabel: text(80),
  gpuMemoryGb: z.number().min(0).max(10000).nullable().optional(),
  workerVersion: text(32),
  runner: text(32),
  tiers: z.array(z.enum(RENDER_TIERS)).max(3),
  jobId: z.uuid().nullable().optional(),
  runId: z.uuid().nullable().optional(),
});

export async function POST(request: Request): Promise<Response> {
  return workerRoute(request, ROUTE, async (key, body) => {
    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) return workerFail(400, 'invalid_input', 'error.invalid_input');
    const b = parsed.data;
    const r = await workerHeartbeat(
      workerDbClient(),
      key,
      {
        gpuLabel: b.gpuLabel || null,
        gpuMemoryGb: b.gpuMemoryGb ?? null,
        workerVersion: b.workerVersion || null,
        runner: b.runner || null,
        tiers: b.tiers,
        jobId: b.jobId ?? null,
        runId: b.runId ?? null,
      },
      isProduction(),
    );
    return Response.json(r, { status: 200, headers: WORKER_HEADERS });
  });
}
