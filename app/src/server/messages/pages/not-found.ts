// EZD-2062: the not_found page's message prefix list (PAGE_MESSAGES.not_found in ../page-messages.ts, EZD-1995). A ticket
// that adds a prefix for this page edits only this file. page-messages-coverage.test.ts names this file when the
// page can use a message its list leaves out.
import { EVERY_PAGE, USER_DATES, SUBMITTAL_CHECKS, TITLE_BLOCK_FIELDS, DEFAULTS_ANSWERS, ACCOUNT_MENU } from './shared';

// The not-found page's signed-in header.
export const NOT_FOUND = [
  ...EVERY_PAGE,
  ...USER_DATES,
  ...SUBMITTAL_CHECKS,
  ...TITLE_BLOCK_FIELDS,
  ...DEFAULTS_ANSWERS,
  ...ACCOUNT_MENU,
  'office.projects.search_label',
  'office.projects.search_placeholder',
  'office.projects.title',
  'office.projects.unsynced',
] as const;
