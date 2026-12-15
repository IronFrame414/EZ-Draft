// EZD-2121 (S01 States "Offline: show cached projects that were opened on this device"; AC-EZD-2121-3): the visible
// check's address and limit, shared by the browser (device-projects.ts) and the server (server/projects/visible.ts).
// No React, no Supabase.

// At most this many ids per request (as LOCK_HOLDER_IDS_MAX).
export const VISIBLE_IDS_MAX = 500;

export function visibleProjectsUrl(ids: readonly string[]): string {
  return `/api/projects/visible?ids=${ids.join(',')}`;
}
