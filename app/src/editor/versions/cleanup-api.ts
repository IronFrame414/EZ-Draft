// EZD-123 (AC-EZD-123-9, -5, -6): the cleanup sheet's route calls. No React.
// EZD-1106 (S11 Budgets "editor before its lazy parts 500 KB"; CLAUDE.md rule 11): moved here from cleanup-summary.ts,
// which re-exports them, so the versions feature (in the editor's first download) carries the two calls and not the
// sheet's text and date helpers.
import type { CleanupList } from '../../lib/versions/cleanup';

const cleanupUrl = (projectId: string) =>
  `/api/projects/${encodeURIComponent(projectId)}/versions/cleanup`;

async function errorCode(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { error?: { code?: unknown } } | null;
    const code = body?.error?.code;
    return typeof code === 'string' ? code : `http_${res.status}`;
  } catch {
    return `http_${res.status}`;
  }
}

// The browser's read of the due rows. Never throws.
export async function fetchCleanup(
  projectId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true; list: CleanupList } | { ok: false; code: string }> {
  try {
    const res = await fetchImpl(cleanupUrl(projectId), { cache: 'no-store' });
    if (!res.ok) return { ok: false, code: await errorCode(res) };
    const body = (await res.json()) as Partial<CleanupList> | null;
    if (
      !body ||
      !Array.isArray(body.rows) ||
      typeof body.graceDays !== 'number' ||
      typeof body.ageDays !== 'number'
    )
      return { ok: false, code: 'bad_response' };
    return {
      ok: true,
      list: { rows: body.rows, graceDays: body.graceDays, ageDays: body.ageDays },
    };
  } catch {
    return { ok: false, code: 'network_failed' };
  }
}

// Save choices. Never throws.
export async function postCleanup(
  projectId: string,
  body: { lockEpoch: number; keep: { id: string; name: string }[]; remove: string[] },
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true; kept: string[]; deleted: string[] } | { ok: false; code: string }> {
  try {
    const res = await fetchImpl(cleanupUrl(projectId), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) return { ok: false, code: await errorCode(res) };
    const r = (await res.json()) as { kept?: unknown; deleted?: unknown } | null;
    if (!Array.isArray(r?.kept) || !Array.isArray(r?.deleted))
      return { ok: false, code: 'bad_response' };
    return { ok: true, kept: r.kept as string[], deleted: r.deleted as string[] };
  } catch {
    return { ok: false, code: 'network_failed' };
  }
}
