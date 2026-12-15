// EZD-2108 (AC-EZD-2108-1, -2; external security audit 2026-12-11 X15; Q-0814; CLAUDE.md rule 11 "a page sends only
// its own messages"): the messages the signed-out pages send with their HTML. Before, the not-found fallback, the
// sign-in page and the client link page each sent every common.* and error.* message, so the page source of every
// signed-out page listed what the product does. Each list (pages/signed-out.ts) holds only what its page shows in
// the browser. An entry that ends in "." is a prefix; any other entry is one whole key.
// signed-out-messages.test.ts reads each page's source and fails, naming the key and its file, when a page can show
// a message its list leaves out.
import type { Language, Message } from '../../lib/messages/types';
import { en } from './catalogs/en';
import type { MessageKey } from './catalogs/en';
import { es } from './catalogs/es';
import { SIGNED_OUT_MESSAGES } from './pages/signed-out';

export { SIGNED_OUT_MESSAGES };

export type SignedOutPage = keyof typeof SIGNED_OUT_MESSAGES;

export type SignedOutCatalog = Readonly<Partial<Record<MessageKey, Message>>>;

/** Whether the list holds the key: a whole key, or under one of the list's prefixes. */
export function inSignedOutList(list: readonly string[], key: string): boolean {
  return list.some((entry) => (entry.endsWith('.') ? key.startsWith(entry) : key === entry));
}

const built = new Map<string, SignedOutCatalog>();

/** The page's messages in the language, in catalog order: only the keys its list holds. */
export function signedOutMessages(page: SignedOutPage, language: Language): SignedOutCatalog {
  if (page === 'client' && language !== 'en') {
    throw new Error('Surface client is English only: language es is not available');
  }
  const id = `${page}:${language}`;
  const done = built.get(id);
  if (done) return done;
  const list: readonly string[] = SIGNED_OUT_MESSAGES[page];
  const source: Readonly<Record<string, Message>> = language === 'es' ? es : en;
  const out: Partial<Record<MessageKey, Message>> = {};
  for (const key of Object.keys(source)) {
    if (inSignedOutList(list, key)) out[key as MessageKey] = source[key];
  }
  const frozen = Object.freeze(out);
  built.set(id, frozen);
  return frozen;
}
