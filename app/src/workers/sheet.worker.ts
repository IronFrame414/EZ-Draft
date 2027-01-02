// EZD-702b (11 rule 3): the sheet worker, pooled (createWorkerPool), serving the sheet SVG job.
// Through runSheetJob, which draws the lazy sheet kinds (electrical, plumbing, tile, cabinet, custom) with their modules.
import { serveJobs, type JobScope } from './serve-jobs';
import { SHEET_JOB, runSheetJob } from './sheet-job';

serveJobs(self as unknown as JobScope, { [SHEET_JOB]: (input) => runSheetJob(input) });
