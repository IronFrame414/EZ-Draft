// EZD-2062: the supplier page's message prefix list (PAGE_MESSAGES.supplier in ../page-messages.ts, EZD-1995). A ticket
// that adds a prefix for this page edits only this file. page-messages-coverage.test.ts names this file when the
// page can use a message its list leaves out.
import { DEFAULTS_ANSWERS, EVERY_PAGE, SUBMITTAL_CHECKS, TITLE_BLOCK_FIELDS, USER_DATES } from './shared';

// The supplier file page at /projects/[id]/supplier.
export const SUPPLIER = [
  ...EVERY_PAGE,
  ...USER_DATES,
  // EZD-918: Read codes follows its job on the project channel; the Realtime hub (loaded only then) can name these.
  ...SUBMITTAL_CHECKS,
  ...TITLE_BLOCK_FIELDS,
  ...DEFAULTS_ANSWERS,
  'office.notifications.',
  // EZD-919: the fit chip of the linked box's run (EZD-407 wording).
  'office.cabinets.fit.',
  'office.ceiling.status.view',
  'office.length.refused',
  'office.rail.',
  'office.shell.',
  'office.supplier.',
  'office.upload.',
] as const;
