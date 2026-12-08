// EZD-1995 (AC-EZD-1995-1; audit 2026-11-26 F1; Q-0814; CLAUDE.md rule 11 "a page sends only its own messages"): the
// screen messages each office and editor page sends with its HTML, by key prefix, in place of the whole office
// catalog. A lazy screen that needs more loads its own messages with its code (screen-prefixes.ts,
// lib/messages/screen-messages.ts).
// EZD-2062: each page's prefix list lives in its own file, pages/<page>.ts (office_entry is pages/office-entry.ts),
// and the lists more than one page shares in pages/shared.ts. Add a page's prefix in its own file, not here.
// page-messages-coverage.test.ts reads every page's source and fails, naming the prefix to add and the page's file,
// when a page can use a message its list leaves out.
import type { Message } from '../../lib/messages/types';
import { catalogFor } from './catalog';
import type { MessageKey } from './catalog';
import { PROJECTS } from './pages/projects';
import { OFFICE_ENTRY } from './pages/office-entry';
import { SETTINGS } from './pages/settings';
import { EDITOR } from './pages/editor';
import { IMPORT_REVIEW } from './pages/import-review';
import { SUPPLIER } from './pages/supplier';
import { DETAIL } from './pages/detail';
import { NOT_FOUND } from './pages/not-found';
import { HISTORY } from './pages/history';
import { RENDER_VIEW } from './pages/render-view';
import { SHARED_PREFIXES } from './pages/shared';

/** Every page gets these: route answers name error.* keys (message_key), and common.* is shared wording. */
export { SHARED_PREFIXES };

/** The key prefixes of each page, after SHARED_PREFIXES. */
export const PAGE_MESSAGES = {
  projects: PROJECTS,
  office_entry: OFFICE_ENTRY,
  settings: SETTINGS,
  editor: EDITOR,
  import_review: IMPORT_REVIEW,
  supplier: SUPPLIER,
  detail: DETAIL,
  not_found: NOT_FOUND,
  history: HISTORY,
  render_view: RENDER_VIEW,
} as const satisfies Record<string, readonly string[]>;

export type MessagePage = keyof typeof PAGE_MESSAGES;

export type PageCatalog = Readonly<Partial<Record<MessageKey, Message>>>;

const built = new Map<MessagePage, PageCatalog>();

/** The page's messages: every English office message whose key starts with one of the page's prefixes. */
export function pageMessages(page: MessagePage): PageCatalog {
  const done = built.get(page);
  if (done) return done;
  const prefixes: readonly string[] = [...SHARED_PREFIXES, ...PAGE_MESSAGES[page]];
  const all = catalogFor('office', 'en');
  const out: Partial<Record<MessageKey, Message>> = {};
  for (const key of Object.keys(all) as MessageKey[]) {
    if (prefixes.some((p) => key.startsWith(p))) out[key] = all[key];
  }
  const frozen = Object.freeze(out);
  built.set(page, frozen);
  return frozen;
}
