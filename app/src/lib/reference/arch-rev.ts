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

/** EZD-908: the From name's longest (reference_drawing.source_name, "0 to 120 characters"). */
export const SOURCE_NAME_MAX = 120;

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const DIGITS = '0123456789';

/**
 * EZD-908 (R31 "prefilled with the next letter"; vault/build/assumptions/EZD-908.md): the letter after the newest
 * version's. The last character steps on in its own run (A–Z or 0–9) and carries left: B → C, Z → AA, AZ → BA,
 * 2 → 3, 9 → 10. A version with no letter counts as the first, so the next is "B". Past three characters there is no
 * next letter and the field starts as the first letter.
 */
export function nextArchRev(previous: string | null | undefined): string {
  const prev = previous ? normalizeArchRev(previous) : null;
  if (prev === null) return 'B';
  const chars = prev.split('');
  for (let i = chars.length - 1; i >= 0; i--) {
    const run = DIGITS.includes(chars[i]!) ? DIGITS : LETTERS;
    const at = run.indexOf(chars[i]!);
    if (at < run.length - 1) {
      chars[i] = run[at + 1]!;
      return chars.join('');
    }
    chars[i] = run[0]!;
    if (i === 0) {
      // Carried past the first character: a new leading one (Z → AA, 9 → 10).
      const lead = run === DIGITS ? '1' : 'A';
      const next = lead + chars.join('');
      return next.length <= 3 ? next : ARCH_REV_FIRST;
    }
  }
  return ARCH_REV_FIRST;
}
