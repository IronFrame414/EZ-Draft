// EZD-3143 (2.5D build spec "Rendering pipeline > Flow of one render" steps 3 to 6: "The job goes to a queue with status
// Queued", "The render worker takes the job (status Rendering)", "(status Done)", "A failure retries once, then shows
// Failed with the error"; AC-EZD-3143-4). The words a bundle render's status is shown with, on the Render view and the
// renders list. The stored values are unchanged (pending, running, needs_review, failed); a finished render reads Done
// until the approval flow after it moves it on (Approved, Rejected, Client-ready, ... keep their own words).
import type { RenderStatus } from '../../server/renders/renders';

/** The four shown statuses of a bundle render, keyed by stored status. */
export type BundleShown = 'pending' | 'running' | 'needs_review' | 'failed';

/** The stored status whose bundle word is shown, or null when the screen's own status word applies. */
export function bundleShown(status: RenderStatus): BundleShown | null {
  return status === 'pending' || status === 'running' || status === 'needs_review' || status === 'failed'
    ? status
    : null;
}

/** The failure codes that have their own message: the worker's (render_worker_fail) and a lease that ran out. */
export const RENDER_FAILURE_CODES = [
  'bundle_download_failed',
  'bundle_image_path_invalid',
  'runner_failed',
  'upload_failed',
  'lease_expired',
] as const;

export type RenderFailureCode = (typeof RENDER_FAILURE_CODES)[number];

/** A failed render's code as its message key suffix; 'other' for any code without its own message. */
export function failureMessage(code: string | null): RenderFailureCode | 'other' {
  return (RENDER_FAILURE_CODES as readonly string[]).includes(code ?? '') ? (code as RenderFailureCode) : 'other';
}
