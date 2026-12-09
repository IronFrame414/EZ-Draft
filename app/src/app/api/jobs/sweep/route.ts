// EZD-009 Step 6 (vault/plans/EZD-009.md): the once-a-minute sweep, called by the Vercel Cron entry in
// app/vercel.json with `Authorization: Bearer <CRON_SECRET>`. It is a job runner, not a user request path,
// so the runner's secret key is allowed here. maxDuration is the function time limit (Q-0027 (a)), written
// as a literal; config.test.ts (T9) keeps it equal to JOB_FUNCTION_MAX_SECONDS.
import { timingSafeEqual } from 'node:crypto';
import { reportError } from '../../../../server/errors/report';
import { rewrapStaleAiKeys } from '../../../../server/jobs/ai-key-rewrap';
import { defaultJobHooks } from '../../../../server/jobs/default-hooks';
import { runJobs } from '../../../../server/jobs/runner';
import { sweepTunnelAlertDigest } from '../../../../server/jobs/tunnel-alert-digest';
import { sweepExpiredLocks } from '../../../../server/lock/sweep';
import { sweepRenderChecks } from '../../../../server/renders/check-sweep';
import { sweepShareLinkReminders } from '../../../../server/share-links/sweep';
import { sweepVersionCleanup } from '../../../../server/versions/cleanup-sweep';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const headers = { 'Cache-Control': 'no-store' };

function authorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const given = Buffer.from(request.headers.get('authorization') ?? '', 'utf8');
  const expected = Buffer.from(`Bearer ${secret}`, 'utf8');
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export async function GET(request: Request): Promise<Response> {
  if (!authorized(request)) {
    return Response.json(
      { error: { code: 'not_authorized', message_key: 'error.not_authorized' } },
      { status: 401, headers },
    );
  }
  // EZD-123 (Q-0700 03 "Daily cleanup"): the day's version cleanup jobs are queued before the run, so the first
  // sweep after the run time runs them; a failure is reported by code and does not change the answer.
  try {
    await sweepVersionCleanup();
  } catch {
    await reportError(new Error('version_cleanup_enqueue_failed'), {
      source: 'job',
      location: '/api/jobs/sweep',
    });
  }
  // EZD-1115 (07 model.saved "A background job compares ..."): the Model changed checks due are queued before the run,
  // so this sweep runs them; never from a save. A failure is reported by code and does not change the answer.
  try {
    await sweepRenderChecks();
  } catch {
    await reportError(new Error('render_check_enqueue_failed'), {
      source: 'job',
      location: '/api/jobs/sweep',
    });
  }
  const summary = await runJobs({ ...defaultJobHooks() });
  // EZD-5601 Step 17 ("D-Rewrap"; Q-0638 rotation): one pass of the AI key rewrap per sweep; a failure is
  // reported by code and does not change the answer.
  try {
    await rewrapStaleAiKeys();
  } catch {
    await reportError(new Error('ai_key_rewrap_failed'), {
      source: 'job',
      location: '/api/jobs/sweep',
    });
  }
  // EZD-125 (Q-0697 decisions 03 "Auto release"): one pass of the edit lock auto release per sweep; a failure
  // is reported by code and does not change the answer.
  try {
    await sweepExpiredLocks();
  } catch {
    await reportError(new Error('edit_lock_sweep_failed'), {
      source: 'job',
      location: '/api/jobs/sweep',
    });
  }
  // EZD-1201 (07 share_link.expiring): one pass of the share link expiry reminder per sweep; a failure is
  // reported by code and does not change the answer.
  try {
    await sweepShareLinkReminders();
  } catch {
    await reportError(new Error('share_link_reminder_sweep_failed'), {
      source: 'job',
      location: '/api/jobs/sweep',
    });
  }
  // EZD-2020 (audit 2026-11-27 X3): tunnel (browser) alerts go out as one digest per hour; a failure is
  // reported by code and does not change the answer.
  try {
    await sweepTunnelAlertDigest();
  } catch {
    await reportError(new Error('tunnel_alert_digest_failed'), {
      source: 'job',
      location: '/api/jobs/sweep',
    });
  }
  return Response.json({ ran: summary.claimed }, { status: 200, headers });
}
