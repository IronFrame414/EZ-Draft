// EZD-2062: the import_review page's message prefix list (PAGE_MESSAGES.import_review in ../page-messages.ts, EZD-1995). A ticket
// that adds a prefix for this page edits only this file. page-messages-coverage.test.ts names this file when the
// page can use a message its list leaves out.
import { EVERY_PAGE, USER_DATES, SUBMITTAL_CHECKS, TITLE_BLOCK_FIELDS } from './shared';

// Import review at /projects/[id]/import/[jobId].
export const IMPORT_REVIEW = [
  ...EVERY_PAGE,
  ...USER_DATES,
  ...SUBMITTAL_CHECKS,
  ...TITLE_BLOCK_FIELDS,
  'office.beam.',
  'office.catalog.',
  // EZD-516: the ceiling tools' rows of the key map (lib/defaults/shortcuts.ts).
  'office.ceiling.tool.',
  'office.code_edition.',
  'office.company.',
  'office.customers.',
  'office.defaults.',
  'office.device.',
  // EZD-1702: a scan refused for more DXF entities than the company allows.
  'office.upload.dxf_too_many_entities',
  'office.editor.',
  'office.field_measure_request.',
  'office.length.',
  'office.lock.',
  'office.new_project.address',
  'office.new_project.customer',
  'office.new_project.customer_line',
  'office.new_project.customer_more',
  'office.new_project.customer_none',
  'office.new_project.customer_placeholder',
  'office.new_project.name',
  'office.new_project.scope',
  'office.new_project.type',
  'office.new_project.type_',
  'office.notifications.',
  'office.plan.',
  'office.project_settings.',
  'office.projects.load_error',
  'office.projects.no_match',
  'office.projects.search_label',
  'office.projects.search_placeholder',
  'office.review.',
  'office.scope_trades.',
  'office.shortcuts.',
  'office.switcher.',
  'office.tools.',
] as const;
