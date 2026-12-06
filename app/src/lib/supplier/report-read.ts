// EZD-922b (S12 States "Loading: progress bar with lines read while reading the order report or codes"; S12 Order
// report import; vault/build/assumptions/EZD-922b.md Settled "Numbers for tests" "the bar reads the job's percent";
// assumptions EZD-916 Settled "How lines are read" "Progress is the job's percent"): the read state of one order
// report on the Supplier markup screen, from the newest import job that reads it. Lines land only on Finish in Import
// review (EZD-916), so a finished read whose lines are not confirmed yet opens Import review.
import type { JobStatus } from '../jobs/kinds';

export type ReportReadState =
  | { status: 'none' }
  | { status: 'running'; jobId: string; percent: number }
  | { status: 'failed'; jobId: string }
  | { status: 'done'; jobId: string };

/** A job's progress as a whole percent 0..100 (a value out of range or not a number reads as its nearest end, or 0). */
export function percentOf(progress: unknown): number {
  if (typeof progress !== 'number' || !Number.isFinite(progress)) return 0;
  return Math.min(100, Math.max(0, Math.round(progress)));
}

/** The read state for the newest import job of the file (null when it has none). A queued job reads as running. */
export function reportReadOf(
  job: { id: string; status: JobStatus | string; progress: unknown } | null,
): ReportReadState {
  if (job === null) return { status: 'none' };
  if (job.status === 'failed') return { status: 'failed', jobId: job.id };
  if (job.status === 'done') return { status: 'done', jobId: job.id };
  return { status: 'running', jobId: job.id, percent: percentOf(job.progress) };
}

/** Where a finished read is reviewed and its lines confirmed (S12 Decisions 2; EZD-916 Import review). */
export const reviewHref = (projectId: string, jobId: string): string =>
  `/projects/${encodeURIComponent(projectId)}/import/${encodeURIComponent(jobId)}`;
