// EZD-1115 (07 model.saved "A background job compares ..."; vault/build/assumptions/EZD-1115.md Settled "How the check
// runs with no work in the save call"): the sweep's Model changed pass, with the runner's secret-key client
// (sweep_render_checks is service_role only). share-links/sweep.ts precedent.
import { createJobsDbClient } from '../jobs/db';
import { sweepRenderChecksWith } from './model-change';

export async function sweepRenderChecks(): Promise<number> {
  return sweepRenderChecksWith(createJobsDbClient());
}
