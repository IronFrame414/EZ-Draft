-- EZD-3152 (decision "Spec Q3. Layout import": "a review step where the user confirms or corrects before it becomes
-- the model"; 2.5D build spec "Starting a model" item 2: walls are "detected automatically and then confirmed";
-- AC-EZD-3152-1..4): a new import source kind, layout. The import job reads a plan image (kind plan_image, EZD-3073)
-- with the sketch read (EZD-3150) and writes one import_session of source_kind layout whose items are the read's
-- corners, walls, openings and written dimensions (app/src/lib/imports/layout-review.ts). The reviewer's corrections
-- (a typed wall length, a deleted wall or opening, an opening's kind) are import_review_item rows written by
-- save_import_review, as for every import; Cancel import closes it with cancel_import. Nothing is model data before
-- Confirm (EZD-3153).
--
-- No new table, column or policy: import_session and import_review_item keep their RLS (select by tenant and project
-- scope, member writes only through the definer functions). Only the check on source_kind changes. No money fields.
alter table public.import_session drop constraint import_session_source_kind_check;
alter table public.import_session add constraint import_session_source_kind_check
  check (source_kind in ('scan', 'pdf', 'dxf', 'supplier', 'field_measure', 'layout'));
