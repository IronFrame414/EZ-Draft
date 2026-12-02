// EZD-2062: the supplier page's message prefix list (PAGE_MESSAGES.supplier in ../page-messages.ts, EZD-1995). A ticket
// that adds a prefix for this page edits only this file. page-messages-coverage.test.ts names this file when the
// page can use a message its list leaves out.
import { EVERY_PAGE, USER_DATES } from './shared';

// The supplier file page at /projects/[id]/supplier.
export const SUPPLIER = [
  ...EVERY_PAGE,
  ...USER_DATES,
  'office.ceiling.status.view',
  'office.length.refused',
  'office.rail.',
  'office.shell.',
  'office.supplier.',
  'office.upload.',
] as const;
