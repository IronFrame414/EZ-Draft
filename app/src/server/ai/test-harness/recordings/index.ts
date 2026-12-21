// EZD-021 Step 3: the built-in recordings, keyed "<provider>/<purpose>". A later ticket adds its own entries.
// EZD-1408 adds the field task draft (server/jobs/handlers/field-task-draft-recording.ts).
// EZD-711 adds the property appraiser reads (server/jobs/ai-purposes/property-appraiser-recording.ts).
// EZD-606 adds the panel label and directory reads (server/jobs/ai-purposes/panel-read-recording.ts).
// EZD-916 adds the order report read (order-report.ts).
// EZD-1603 adds the Add product reads (product-page.ts).
// EZD-918 adds Read codes (read-codes.ts).
// EZD-920 adds Suggested finishes (suggest-finishes.ts).
// EZD-1103 adds the stub image model (stub.ts) and the render purpose.
// EZD-1502 adds the Spanish drafting (server/jobs/handlers/translation-draft-recording.ts).
// EZD-3150 adds the sketch read (server/jobs/ai-purposes/sketch-read-recording.ts).
import { panelRecordings } from '../../../jobs/ai-purposes/panel-read-recording';
import { appraiserRecordings } from '../../../jobs/ai-purposes/property-appraiser-recording';
import { sketchRecordings } from '../../../jobs/ai-purposes/sketch-read-recording';
import { fieldTaskRecordings } from '../../../jobs/handlers/field-task-draft-recording';
import { translationRecordings } from '../../../jobs/handlers/translation-draft-recording';
import type { Recording } from '../recorded-fetch';
import { anthropicRecordings } from './anthropic';
import { bflRecordings } from './bfl';
import { geminiRecordings } from './gemini';
import { openaiRecordings } from './openai';
import { orderReportRecordings } from './order-report';
import { productPageRecordings } from './product-page';
import { readCodesRecordings } from './read-codes';
import { stubRecordings } from './stub';
import { suggestFinishesRecordings } from './suggest-finishes';

export const BUILT_IN_RECORDINGS: Record<string, Recording> = {
  ...anthropicRecordings,
  ...geminiRecordings,
  ...openaiRecordings,
  ...bflRecordings,
  ...stubRecordings,
  ...fieldTaskRecordings,
  ...appraiserRecordings,
  ...panelRecordings,
  ...orderReportRecordings,
  ...productPageRecordings,
  ...readCodesRecordings,
  ...suggestFinishesRecordings,
  ...translationRecordings,
  ...sketchRecordings,
};
