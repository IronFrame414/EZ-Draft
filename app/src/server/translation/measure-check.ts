// EZD-1502 (Q-0792; vault/build/assumptions/EZD-1502.md Settled "Measurement check on the AI Spanish"): the check run
// on every AI Spanish draft before it is stored. Every number with its fraction or decimal ("34 1/2", "2700", "120",
// "15"), together with a unit mark written right after it (", ', V, A, K), and every code abbreviation the prompt
// keeps (GFCI, AFCI, NEC, FBC) must appear in the Spanish the same number of times as in the English. A unit letter
// counts only when it is attached to a number, so the Spanish word "A" or a quote around a word never counts.

// A whole number, then either a space and a fraction ("34 1/2"), a fraction ("1/2") or a decimal ("1.5"), then an
// optional unit mark written right after it. The unit letter must not run on into a word ("15Amp" is the number 15).
const NUMBER = /(?<!\d)(?<!\d[./])(\d+(?:[ \t]+\d+\/\d+|\/\d+|\.\d+)?)(["'″′]|[VAK](?![A-Za-z]))?/g;
const CODE = /\b(GFCI|AFCI|NEC|FBC)\b/g;

const QUOTE: Record<string, string> = { '″': '"', '′': "'" };

/** The tokens of a text the check compares: numbers with their unit marks, then the code abbreviations. */
export function measureTokens(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(NUMBER)) {
    const number = m[1]!.replace(/[ \t]+/g, ' ');
    const unit = m[2] === undefined ? '' : (QUOTE[m[2]] ?? m[2]);
    out.push(number + unit);
  }
  for (const m of text.matchAll(CODE)) out.push(m[1]!);
  return out.sort();
}

/** True when the Spanish keeps every number, unit mark and code abbreviation of the English, each as often. */
export function keepsMeasurements(english: string, spanish: string): boolean {
  const a = measureTokens(english);
  const b = measureTokens(spanish);
  return a.length === b.length && a.every((t, i) => t === b[i]);
}
