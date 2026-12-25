// EZD-3038b (decision row 2, Josh 2026-12-19: "We need a clear way to set the original layout ... Then any changes can
// be made"; AC-EZD-3038b-1, -2): the project's Original layout state as the browser reads it, the status new work
// takes from it, and the browser's request to set or reopen it (the route is EZD-3038a's
// app/src/app/api/projects/[id]/original-layout/route.ts). No React, no DOM.
import type { ObjectStatus } from '@ezdraft/geometry';

export type OriginalLayout = Readonly<{
  // The version frozen as the project's Original layout; null until it is first set.
  versionId: string | null;
  // True while a set Original layout is reopened for correction.
  reopened: boolean;
}>;

export const ORIGINAL_LAYOUT_NOT_SET: OriginalLayout = Object.freeze({ versionId: null, reopened: false });

export type OriginalLayoutAction = 'set' | 'reopen';

// Set and not reopened: changes are drawn on top of it.
export function originalLayoutSet(state: OriginalLayout): boolean {
  return state.versionId !== null && !state.reopened;
}

// Until the original layout is set (or while it is reopened) everything drawn is existing; once set, new work is new.
export function originalLayoutNewStatus(state: OriginalLayout): ObjectStatus {
  return originalLayoutSet(state) ? 'new' : 'existing';
}

// Anything but a well-formed state reads as not set.
export function originalLayoutOf(v: unknown): OriginalLayout {
  if (typeof v !== 'object' || v === null) return ORIGINAL_LAYOUT_NOT_SET;
  const o = v as { versionId?: unknown; reopened?: unknown };
  const versionId = typeof o.versionId === 'string' ? o.versionId : null;
  return Object.freeze({ versionId, reopened: versionId !== null && o.reopened === true });
}

export type OriginalLayoutAnswer =
  | { ok: true; state: OriginalLayout }
  | { ok: false; messageKey: string | null };

// Browser: the new state on 200; otherwise the route's message key when it gave one (a 409 names the state it found).
export async function postOriginalLayout(
  projectId: string,
  action: OriginalLayoutAction,
  opts?: { fetchImpl?: typeof fetch },
): Promise<OriginalLayoutAnswer> {
  const fetchImpl = opts?.fetchImpl ?? fetch;
  try {
    const res = await fetchImpl(`/api/projects/${encodeURIComponent(projectId)}/original-layout`, {
      method: 'POST',
      cache: 'no-store',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action }),
    });
    const body = (await res.json().catch(() => null)) as {
      originalLayout?: unknown;
      error?: { message_key?: unknown };
    } | null;
    if (res.status === 200 && body?.originalLayout !== undefined)
      return { ok: true, state: originalLayoutOf(body.originalLayout) };
    const key = body?.error?.message_key;
    return { ok: false, messageKey: typeof key === 'string' ? key : null };
  } catch {
    return { ok: false, messageKey: null };
  }
}
