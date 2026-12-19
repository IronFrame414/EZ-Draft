// EZD-2176 (09h Sheet set rules "Key: the full symbol and abbreviation library is held in the system; each set shows
// only the symbols and abbreviations used, updated as objects are added or removed"; S13 Validation "Key: only symbols
// and abbreviations actually used"; AC-EZD-2176-1): the library abbreviations a sheet's (or the set's) text uses, for
// the ABBREVIATIONS list under the symbol key. Pure and shared by the Sheets preview (sheet-key.ts) and the PDF export
// (server/jobs/pdf-export/cover-print.ts), so both list the same rows.
// - The library is the system abbreviations (@ezdraft/geometry SYSTEM_ABBREVIATIONS) and the company's own (S15h
//   Abbreviations tab, library_item kind 'abbreviation'). A name in both is listed once, with the system meaning.
// - An abbreviation is used when its name appears in the text as a whole word, exactly as written (upper case): "NEW"
//   is not matched by "new outlet", and "AFF" is not matched by "AFFORD".
// - Listed once each, in name order (the order the S15h tab lists them).
// No zod and no Libraries screen module here: this reaches the Sheets screen's lazy part and the export job.
import { SYSTEM_ABBREVIATIONS, type SheetAnnotation } from '@ezdraft/geometry';
import type { SetNotes } from './sheet-set';

export type Abbreviation = { name: string; meaning: string };

// The system abbreviations and then the company's, one per name (blank names dropped).
export function abbreviationLibrary(company: readonly Abbreviation[] = []): Abbreviation[] {
  const out: Abbreviation[] = [];
  const seen = new Set<string>();
  for (const a of [...SYSTEM_ABBREVIATIONS, ...company]) {
    const name = a.name.trim();
    if (name === '' || seen.has(name)) continue;
    seen.add(name);
    out.push({ name, meaning: a.meaning.trim() });
  }
  return out;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

// True when `name` stands in `text` as a whole word: no letter or digit right before it when it starts with one, and
// none right after it when it ends with one (so "W/" is found in "W/GFCI").
const WORD = /[\p{L}\p{N}]/u;
export function usesAbbreviation(text: string, name: string): boolean {
  if (name === '') return false;
  const before = WORD.test(name[0]!) ? '(?<![\\p{L}\\p{N}])' : '';
  const after = WORD.test(name[name.length - 1]!) ? '(?![\\p{L}\\p{N}])' : '';
  return new RegExp(`${before}${escape(name)}${after}`, 'u').test(text);
}

// The library entries `texts` use, once each, in name order.
export function usedAbbreviations(texts: readonly string[], library: readonly Abbreviation[]): Abbreviation[] {
  const all = texts.join('\n');
  return library
    .filter((a) => usesAbbreviation(all, a.name))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

// The words a sheet's notes print: text notes, keynotes and callout labels (clouds have none). `sheet` null: every
// sheet of the set.
export function annotationTexts(list: readonly SheetAnnotation[] | undefined, sheet: string | null): string[] {
  const out: string[] = [];
  for (const a of list ?? []) {
    if (sheet !== null && a.sheet !== sheet) continue;
    if (a.kind === 'text' || a.kind === 'keynote') out.push(a.text);
    else if (a.kind === 'callout') out.push(a.label);
  }
  return out;
}

// The cover's general and required notes (EZD-728), which A0.0 prints.
export function coverNoteTexts(notes: SetNotes | null | undefined): string[] {
  if (notes === null || notes === undefined) return [];
  return [...notes.general, ...notes.required].map((n) => n.text);
}

// The company abbreviations in a response body (GET /api/projects/[id]/notes `abbreviations`); [] when absent or
// malformed.
export function parseAbbreviations(body: unknown): Abbreviation[] {
  if (typeof body !== 'object' || body === null) return [];
  const list = (body as { abbreviations?: unknown }).abbreviations;
  if (!Array.isArray(list)) return [];
  return list.flatMap((a) => {
    if (typeof a !== 'object' || a === null) return [];
    const { name, meaning } = a as { name?: unknown; meaning?: unknown };
    return typeof name === 'string' && typeof meaning === 'string' ? [{ name, meaning }] : [];
  });
}
