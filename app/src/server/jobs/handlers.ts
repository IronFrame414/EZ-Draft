// EZD-009 Step 5 (vault/plans/EZD-009.md): the handler for each job kind in this build. A function, so
// VERCEL_ENV is read per call. The test job is never registered in production. Later tickets add theirs here
// and call expectSafeToRunTwice for each kind (T19).
// EZD-021 Step 5 adds ai_read, production included.
// EZD-110a Step 12 adds notification_email, production included.
// EZD-302 adds import (Polycam DXF detection), production included.
// EZD-124 adds project_purge (a deleted project's files), production included.
// EZD-1408 adds field_task_draft (AI field task drafts), production included.
// EZD-901a adds reference_convert (architect DXF reference buffers), production included.
// EZD-715 adds export (the permit and client set PDFs), production included.
// EZD-123 adds cleanup (the daily version cleanup of one company), production included.
// EZD-2032 adds client_sheet_images (the sheet images of a set sent to the client), production included.
// EZD-1712 adds billing_seat_sync (the Stripe extra office seat quantity), production included.
// EZD-909a adds diff (the change list between two reference versions), production included.
// EZD-1611c adds takeoff_snapshot (the takeoff of a sent version), production included.
// EZD-1101 adds render (one AI render: provider image, 1600 px preview and 400 px thumbnail), production included.
// EZD-1106 adds site_photo_display (a site photo's JPEG display copy), production included.
// EZD-1502 adds translation_draft (the Spanish drafts of field tasks, notes and keynotes), production included.
// EZD-1115 adds render_check (the Model changed check of one project's approved and client-ready renders), production
// included.
// EZD-1714 adds render_extra_usage (an extra render's metered usage sent to Stripe), production included.
import { billingSeatSyncHandler } from './billing-seat-sync';
import { aiReadHandler } from './handlers/ai-read';
import { cleanupHandler } from './handlers/cleanup';
import { clientSheetImagesHandler } from './handlers/client-sheet-images';
import { fieldTaskDraftHandler } from './handlers/field-task-draft';
import { importHandler } from './handlers/import';
import { notificationEmailHandler } from './handlers/notification-email';
import { pdfExportHandler } from './handlers/pdf-export';
import { projectPurgeHandler } from './handlers/project-purge';
import { referenceConvertHandler } from './handlers/reference-convert';
import { referenceDiffHandler } from './handlers/reference-diff';
import { renderHandler } from './handlers/render';
import { renderCheckHandler } from './handlers/render-check';
import { sitePhotoDisplayHandler } from './handlers/site-photo-display';
import { testJobHandler } from './handlers/test-job';
import { takeoffSnapshotHandler } from './handlers/takeoff-snapshot';
import { translationDraftHandler } from './handlers/translation-draft';
import { renderExtraUsageHandler } from '../renders/extra-usage';
import type { JobHandlers } from './registry';

export function getHandlers(): JobHandlers {
  if (process.env.VERCEL_ENV === 'production')
    return {
      ai_read: aiReadHandler,
      billing_seat_sync: billingSeatSyncHandler,
      cleanup: cleanupHandler,
      client_sheet_images: clientSheetImagesHandler,
      diff: referenceDiffHandler,
      export: pdfExportHandler,
      field_task_draft: fieldTaskDraftHandler,
      import: importHandler,
      notification_email: notificationEmailHandler,
      project_purge: projectPurgeHandler,
      reference_convert: referenceConvertHandler,
      render: renderHandler,
      render_check: renderCheckHandler,
      render_extra_usage: renderExtraUsageHandler,
      site_photo_display: sitePhotoDisplayHandler,
      takeoff_snapshot: takeoffSnapshotHandler,
      translation_draft: translationDraftHandler,
    };
  return {
    ai_read: aiReadHandler,
    billing_seat_sync: billingSeatSyncHandler,
    cleanup: cleanupHandler,
    client_sheet_images: clientSheetImagesHandler,
    diff: referenceDiffHandler,
    export: pdfExportHandler,
    field_task_draft: fieldTaskDraftHandler,
    import: importHandler,
    notification_email: notificationEmailHandler,
    project_purge: projectPurgeHandler,
    reference_convert: referenceConvertHandler,
    render: renderHandler,
    render_check: renderCheckHandler,
    render_extra_usage: renderExtraUsageHandler,
    site_photo_display: sitePhotoDisplayHandler,
    takeoff_snapshot: takeoffSnapshotHandler,
    test: testJobHandler,
    translation_draft: translationDraftHandler,
  };
}
