// EZD-901b (11 rules 3, 5): the reference worker, pooled (createWorkerPool), serving the reference layer job: one
// layer file read, decoded and turned into drawable arrays, handed over to the page.
import { REFERENCE_LAYER_JOB, runReferenceLayer } from '../lib/reference/layer-job';
import { serveJobs, withTransfer, type JobScope } from './serve-jobs';

serveJobs(self as unknown as JobScope, {
  [REFERENCE_LAYER_JOB]: async (input) => {
    const { output, transfer } = await runReferenceLayer(input);
    return withTransfer(output, transfer);
  },
});
