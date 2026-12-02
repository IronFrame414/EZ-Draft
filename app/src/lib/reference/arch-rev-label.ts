// EZD-921 (S11 Decisions 9 "Architect versions are labeled "Arch rev" plus the architect's letter
// (reference_drawing.rev_label) so they never read like permit "Rev N""; R31 "The architect's revision letter is typed
// at upload, prefilled with the next letter"; vault/build/assumptions/EZD-921.md Settled "Where the letter is typed",
// "One label"): the architect's revision letter of a reference, shared by the browser and the server. A letter is 1–3
// characters, A–Z and 0–9, upper-cased; blank is refused (arch-rev.ts). archRevLabel is the only way S11 shows a
// version. No React, no Supabase.

export { ARCH_REV_FIRST, ARCH_REV_PATTERN, normalizeArchRev, revInput } from './arch-rev';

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
