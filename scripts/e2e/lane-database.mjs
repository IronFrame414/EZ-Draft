// EZD-2047 (overwatch 2026-11-29): a lane database that stops answering during e2e is reported and retried, not blamed
// on the ticket. app/playwright.config.ts reads the local stack in every Playwright worker; when one of its reads fails,
// stackReadError() gives the one-line error naming the command, its exit code or "timed out", and the first lines of its
// stderr (AC-EZD-2047-1). scripts/check.mjs looks for STACK_DOWN in the e2e output, runs db:up once more and reruns e2e
// once (AC-EZD-2047-2, -3). Pure functions; Node built-ins only.

/** The fixed start of the error the Playwright config throws when it cannot read the local stack. */
export const STACK_DOWN = 'Local Supabase is not running';
/** The line check.mjs prints when it ran db:up and reran e2e after e2e lost the lane database. */
export const LANE_RETRY_LINE = 'LANE DATABASE: e2e lost the lane database; ran db:up and reran e2e';
/** The start of the check's first failure line when the lane database stays down. */
export const LANE_DOWN_PREFIX = 'LANE DATABASE DOWN: ';
/** How many stderr lines the config error keeps. */
export const STDERR_LINES = 3;

const strip = (s) => String(s ?? '').replace(/\x1b\[[0-9;]*m/g, '');

/**
 * The one-line error for a failed read of the local stack.
 * @param {string} command what was run, as the log should name it (`scripts/db/local.mjs env`, `supabase status -o json`)
 * @param {{ status?: number | null, signal?: string | null, stderr?: string | null, error?: { code?: string, message?: string } | null }} result
 *   a spawnSync result
 * @returns {string}
 */
export function stackReadError(command, result) {
  const stderr = strip(result?.stderr).split('\n').map((l) => l.trim()).filter(Boolean);
  // local.mjs ends a CLI call past its own limit with exit 1 and "did not finish within …" (scripts/db/local.mjs cli()).
  const timedOut = result?.error?.code === 'ETIMEDOUT' || result?.signal === 'SIGKILL'
    || stderr.some((l) => /did not finish within/.test(l));
  const how = timedOut ? 'timed out'
    : result?.status != null ? `exited ${result.status}`
      : result?.signal ? `was stopped by ${result.signal}`
        : result?.error ? `could not start (${result.error.code || result.error.message || 'error'})` : 'failed';
  const lines = stderr.slice(0, STDERR_LINES);
  const said = lines.length ? `; stderr: ${lines.join(' | ')}${stderr.length > lines.length ? ' | …' : ''}` : '; no stderr';
  return `${STACK_DOWN}: run pnpm db:up (${command} ${how}${said})`;
}

/**
 * The first line of e2e output that carries the config's error, without colour, indent or an "Error: " prefix; null
 * when the output has none.
 * @param {string} text
 * @returns {string | null}
 */
export function laneDatabaseCause(text) {
  for (const raw of strip(text).split('\n')) {
    const i = raw.indexOf(STACK_DOWN);
    if (i >= 0) return raw.slice(i).trim();
  }
  return null;
}
