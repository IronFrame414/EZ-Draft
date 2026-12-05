// EZD-2062: the detail page's message prefix list (PAGE_MESSAGES.detail in ../page-messages.ts, EZD-1995). A ticket
// that adds a prefix for this page edits only this file. page-messages-coverage.test.ts names this file when the
// page can use a message its list leaves out.
import {
  EVERY_PAGE,
  USER_DATES,
  SUBMITTAL_CHECKS,
  TITLE_BLOCK_FIELDS,
  DEFAULTS_ANSWERS,
} from './shared';

// EZD-801: the detail editor at /projects/[id]/details/[detailId].
export const DETAIL = [
  ...EVERY_PAGE,
  ...USER_DATES,
  ...SUBMITTAL_CHECKS,
  ...TITLE_BLOCK_FIELDS,
  ...DEFAULTS_ANSWERS,
  // EZD-814: library mode calls api/settings/libraries/details/[id], whose company read (server/company) can name it.
  'office.company.logo_upload_failed',
  'office.conflicts.object.',
  'office.detail.',
  // EZD-803: the shape menu (the plan's Mirror, Align, Copy, Paste, Delete) and the typed bar's length refusal.
  'office.edit.align',
  'office.edit.menu',
  'office.edit.mirror',
  'office.editor.',
  'office.length.refused',
  'office.notifications.',
  // EZD-812: the Underlay start's set-scale step (the EZD-304 dialog).
  'office.pdf_scale.',
  'office.rail.',
  'office.selection.copy',
  'office.selection.delete',
  'office.selection.paste',
  'office.shell.',
  'office.typed.',
] as const;
