// EZD-921 (R31 "The architect's revision letter is typed at upload, prefilled with the next letter";
// vault/build/assumptions/EZD-921.md Settled "Where the letter is typed" "1–3 characters, A–Z and 0–9, upper-cased;
// blank is refused"): the rules of the architect's revision letter, shared by the upload dialog, the imports route and
// the reference_convert job. No messages here, so the pages that upload do not carry the reference screen's words
// (the label is arch-rev-label.ts). No React, no Supabase.

/** A stored letter (reference_drawing.rev_label as this app writes it). */
export const ARCH_REV_PATTERN = /^[A-Z0-9]{1,3}$/;

/** The letter a new reference's field starts with (R31; EZD-908 prefills the next one for a new version). */
export const ARCH_REV_FIRST = 'A';

/** The letter as typed, trimmed and upper-cased, or null when it is blank or not 1–3 of A–Z and 0–9. */
export function normalizeArchRev(input: string): string | null {
  const rev = input.trim().toUpperCase();
  return ARCH_REV_PATTERN.test(rev) ? rev : null;
}

/** The field's text as typed: letters upper-cased, anything but A–Z and 0–9 dropped, at most 3 characters. */
export function revInput(typed: string): string {
  return typed.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3);
}
