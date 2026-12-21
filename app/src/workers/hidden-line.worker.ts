// EZD-3094: the hidden-line drawing's pooled worker (EZD-235b serveJobs), serving the hidden-line job, so the
// projection runs off the editor's thread.
import { serveJobs, type JobScope } from './serve-jobs';
import { HIDDEN_LINE_JOB, runHiddenLine } from './hidden-line-job';

serveJobs(self as unknown as JobScope, { [HIDDEN_LINE_JOB]: (input) => runHiddenLine(input) });
