// EZD-2062: the office_entry page's message prefix list (PAGE_MESSAGES.office_entry in ../page-messages.ts, EZD-1995). A ticket
// that adds a prefix for this page edits only this file. page-messages-coverage.test.ts names this file when the
// page can use a message its list leaves out.
import { EVERY_PAGE, USER_DATES, SUBMITTAL_CHECKS, TITLE_BLOCK_FIELDS, DEFAULTS_ANSWERS, ACCOUNT_MENU } from './shared';

// The /dev/entry/office placeholder the projects-settings download row measures.
export const OFFICE_ENTRY = [
  ...EVERY_PAGE,
  ...USER_DATES,
  ...SUBMITTAL_CHECKS,
  ...TITLE_BLOCK_FIELDS,
  ...DEFAULTS_ANSWERS,
  ...ACCOUNT_MENU,
  'office.code_edition.',
  'office.field_measure_request.',
  // EZD-2171: the card's lock badge says "{name} · Editing".
  'office.lock.presence_editing',
  'office.projects.card.',
  'office.projects.status.',
] as const;
