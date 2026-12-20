import 'server-only';
import { appBuild } from '../../lib/app-version';

// EZD-237 (vault/plans/EZD-237.md Decided D-Version; Q-0664 "app_version is the build commit"): the version a
// benchmark run names. A 40-hex EZD_APP_COMMIT (the deploy's commit, from next.config.ts) is that commit,
// anything else (local and test builds) is `dev-<build number>`.
// EZD-2167 (external security audit 2026-12-17 X7; AC-EZD-2167-1, -2): server only, so the commit is inlined into
// the server bundle alone; the System status page hands it to the Benchmark card as a prop (signed-in only).
const COMMIT_PATTERN = /^[0-9a-f]{40}$/;

export function appVersion(): string {
  const commit = process.env.EZD_APP_COMMIT;
  return commit !== undefined && COMMIT_PATTERN.test(commit) ? commit : `dev-${appBuild()}`;
}
