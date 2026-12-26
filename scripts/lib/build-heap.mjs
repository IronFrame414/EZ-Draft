// EZD-2223: the Node heap the app build gets, read by every script that runs `pnpm run build` (scripts/check.mjs, the
// gate's build step, and scripts/loop/perf-trend.mjs, the daily trend build), so the two cannot drift. `next build`
// type-checks the app and ran out of Node's default heap (about 4 GB on the Mac) on 2026-12-26; 8192 MB is the value
// the app typecheck script already uses (app/package.json). Only the build step gets it; other steps keep their env.
export const BUILD_HEAP_MB = 8192;
export const BUILD_HEAP_FLAG = `--max-old-space-size=${BUILD_HEAP_MB}`;

/** A copy of `env` whose NODE_OPTIONS carries the build heap flag after any options already there. */
export function buildEnv(env = {}) {
  return { ...env, NODE_OPTIONS: [env.NODE_OPTIONS, BUILD_HEAP_FLAG].filter(Boolean).join(' ') };
}

// pnpm's own closing lines (` ELIFECYCLE  Command failed with exit code 134.`, `ERR_PNPM_RECURSIVE_RUN_FIRST_FAIL`)
// only say that the build failed; the cause is an earlier line.
const PNPM_EXIT = /ELIFECYCLE|ERR_PNPM_|Command failed with exit code/;
const CAUSE = /FATAL ERROR|heap out of memory|Failed to compile|Type error:|error TS\d+|^\s*(?:Uncaught )?[A-Z][A-Za-z]*Error\b|^\s*Error:|Build error occurred/;

/** EZD-2223: the first line of a build's output that names why it failed (the out-of-memory line, say), or ''. */
export function buildFailLine(out) {
  const l = String(out || '').replace(/\x1b\[[0-9;]*m/g, '').split('\n').find((x) => !PNPM_EXIT.test(x) && CAUSE.test(x));
  return l ? l.trim().slice(0, 300) : '';
}
