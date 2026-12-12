// EZD-009 Step 5 (vault/plans/EZD-009.md): job kinds and statuses, the same values as the job table's
// check constraints (Step 1; 03 Tables job, plus `test`). Imported by browser and server.
// EZD-110a Step 5 adds notification_email (one email job per notification).
// EZD-124 adds project_purge (a deleted project's files; company-level, Q-0700 decisions 03).
// EZD-1408 adds field_task_draft (AI drafts of a project's field tasks, S22).
// EZD-901a adds reference_convert (an architect DXF converted once into layer buffers, S11).
// EZD-2032 adds client_sheet_images (the sheet images of a set sent to the client, S18 Plans tab).
// EZD-1712 adds billing_seat_sync (the Stripe extra office seat quantity of a billed company, Q-0237).
// EZD-1611c adds takeoff_snapshot (the takeoff of a sent version, 03c takeoff).
// EZD-909a gives diff its handler: the change list between two versions of an architect reference (S11).
// EZD-1106 adds site_photo_display (a site photo's JPEG display copy, at most 2048 px long edge, S08).
// EZD-1115 adds render_check (the Model changed check of one project's renders, 07 model.saved).
// EZD-1502 adds translation_draft (AI Spanish drafts of field tasks, notes and keynotes, W14).
// EZD-1714 adds render_extra_usage (an extra render's dollars sent to Stripe as metered usage, Q-0372).
export const JOB_KINDS = [
  'import',
  'export',
  'render',
  'ai_read',
  'thumbnail',
  'diff',
  'cleanup',
  'test',
  'notification_email',
  'project_purge',
  'field_task_draft',
  'reference_convert',
  'client_sheet_images',
  'billing_seat_sync',
  // EZD-1611c: the takeoff of a sent version, stored once (queued by the model_version send trigger).
  'takeoff_snapshot',
  // EZD-1106: a site photo's display copy (queued when its upload completes).
  'site_photo_display',
  // EZD-1115: one project's Model changed check (queued by the sweep, never by a save).
  'render_check',
  // EZD-1502: the Spanish drafts of a company's phrases (queued by the database, never by a member).
  'translation_draft',
  // EZD-1714: an extra render's metered usage (queued by the database when the extra finishes).
  'render_extra_usage',
] as const;

export const JOB_STATUSES = ['queued', 'running', 'done', 'failed'] as const;

export type JobKind = (typeof JOB_KINDS)[number];
export type JobStatus = (typeof JOB_STATUSES)[number];
