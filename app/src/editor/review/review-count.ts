// EZD-127 (04 Header card "N to review" pill; "never counted across tables on page load"): the editor's first read of
// the project's stored count, for the pill. EZD-2227 (CLAUDE.md rule 11): only the count is read here; the list's read
// and its groups (review-api.ts readSummary) load with the review list's module (lazy/review-list) on the first
// press, so the editor's first download carries this small reader only. The address is the review route's
// (lib/review/sources.ts reviewUrl without the list).

const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0;

/** The project's open review count, or null when the read fails or its answer is not a count. */
export async function readReviewCount(
  projectId: string,
  signal?: AbortSignal,
  fetchImpl: typeof fetch = (...a) => fetch(...a),
): Promise<{ count: number } | null> {
  try {
    const res = await fetchImpl(`/api/projects/${encodeURIComponent(projectId)}/review`, {
      cache: 'no-store',
      signal,
    });
    if (res.status !== 200) return null;
    const body: unknown = await res.json();
    if (typeof body !== 'object' || body === null) return null;
    const { count } = body as { count?: unknown };
    return isCount(count) ? { count } : null;
  } catch {
    return null;
  }
}
