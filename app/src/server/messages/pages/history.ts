// EZD-2036: the Project history page's message prefix list (PAGE_MESSAGES.history in ../page-messages.ts, EZD-1995).
// A ticket that adds a prefix for this page edits only this file. page-messages-coverage.test.ts names this file when
// the page can use a message its list leaves out.
import { EVERY_PAGE } from './shared';

// The Project history page at /projects/[id]/history: its own texts and the event names in words.
export const HISTORY = [
  ...EVERY_PAGE,
  // Each event name in words (English and Spanish catalogs, AC-EZD-2036-4).
  'field.event.',
  'office.history.',
] as const;

const EVENT_NAMES = 'field.event.';

/** EZD-2036 (CLAUDE.md rule 11 "a page sends only its own messages"): the field pages send their whole field
 * catalog, less the event names in words, which only the Project history page shows. */
export function withoutEventNames<M extends Readonly<Record<string, unknown>>>(catalog: M): M {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(catalog))
    if (!key.startsWith(EVENT_NAMES)) out[key] = value;
  return Object.freeze(out) as M;
}
