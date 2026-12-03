// EZD-921 (S11 Decisions 9 "Architect versions are labeled "Arch rev" plus the architect's letter
// (reference_drawing.rev_label) so they never read like permit "Rev N""; R31 "The architect's revision letter is typed
// at upload, prefilled with the next letter"; vault/build/assumptions/EZD-921.md Settled "Where the letter is typed",
// "One label"): the architect's revision letter of a reference, shared by the browser and the server. A letter is 1–3
// characters, A–Z and 0–9, upper-cased; blank is refused (arch-rev.ts). archRevLabel is the only way S11 shows a
// version. No React, no Supabase.

export { ARCH_REV_FIRST, ARCH_REV_PATTERN, nextArchRev, normalizeArchRev, revInput } from './arch-rev';

type ArchRevT = (key: 'office.reference.arch_rev', params: { rev: string }) => string;

/** "Arch rev {X}"; null for a reference with no letter (no revision text shows). */
export function archRevLabel(rev: string | null | undefined, t: ArchRevT): string | null {
  if (rev === null || rev === undefined || rev === '') return null;
  return t('office.reference.arch_rev', { rev });
}

/** The day a reference's file was received (source_file.uploaded_at), as "Nov 21, 2026"; null when unknown. */
export function receivedDate(iso: string | null | undefined, timeZone?: string): string | null {
  if (!iso) return null;
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return null;
  return new Intl.DateTimeFormat('en-US', {
    timeZone,
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(at);
}

/** EZD-908 (board S11 "Arch rev C · Oct 11"): a version's short day, as "Oct 11"; null when unknown. */
export function versionDay(iso: string | null | undefined, timeZone?: string): string | null {
  if (!iso) return null;
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return null;
  return new Intl.DateTimeFormat('en-US', { timeZone, month: 'short', day: 'numeric' }).format(at);
}

/**
 * EZD-908 (board S11 "received today 3:05 PM"; vault/build/assumptions/EZD-908.md Settled "From [Architect]"): when a
 * version was received, split for the line: whether it is today (in the given zone), its day ("Nov 21") and its time
 * ("3:05 PM"); null when unknown.
 */
export function receivedWhen(
  iso: string | null | undefined,
  now: Date,
  timeZone?: string,
): { today: boolean; day: string; time: string } | null {
  if (!iso) return null;
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return null;
  const dayOf = (d: Date) =>
    new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: 'short', day: 'numeric' }).format(d);
  return {
    today: dayOf(at) === dayOf(now),
    day: versionDay(iso, timeZone) as string,
    time: new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: '2-digit' }).format(at),
  };
}
