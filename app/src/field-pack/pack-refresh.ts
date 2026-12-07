// EZD-1421 (07 field_pack.issued "phones refresh the cached pack"; S17 States "First load"; assumptions EZD-1421
// Settled "Phones refresh the cache": no push; a phone online checks the newest issue id on open and on reconnect, and
// reloads the pack when it changed). On open the pack read already goes to the network first (project-cache-field.ts).
// On reconnect the screen reads the pack again (the read stores the answer for offline use) and shows it when its
// issue differs from the one on screen.
import type { FieldPackView } from './types';

/** True when the phone has just come back online. */
export function cameOnline(was: boolean, now: boolean): boolean {
  return !was && now;
}

const issueOf = (v: FieldPackView | null): string | null => v?.pack?.issueId ?? null;

/** Reads the pack; answers it when a newer issue than `shown` arrived, else null. Never throws. */
export async function newerPack(
  fetchPack: typeof fetch,
  packUrl: string,
  shown: FieldPackView | null,
  signal?: AbortSignal,
): Promise<FieldPackView | null> {
  try {
    const res = await fetchPack(packUrl, { credentials: 'same-origin', signal });
    if (!res.ok) return null;
    const body = (await res.json()) as FieldPackView | null;
    if (body === null || typeof body !== 'object' || !('pack' in body)) return null;
    return issueOf(body) !== issueOf(shown) ? body : null;
  } catch {
    return null;
  }
}
