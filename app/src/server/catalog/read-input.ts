// EZD-1604 (S09 Controls "Mode toggle: Paste text", "Mode toggle: Screenshot", "Chip: Paste text ... keeps the URL as
// source", "Chip: Upload screenshot"; Decision 2; vault/build/assumptions/EZD-1604.md Settled "Pasted text and
// screenshots as job input", "Keep the URL as source"; 05-screens.md#Q-0637 photo rules): the server side of the
// Paste text and Screenshot reads, under the member's session. The input is written to the jobs bucket first, then
// one ai_read job (catalog.read_text or catalog.read_screenshot) is queued on the open project, like the link read
// (read-link.ts), so the card follows it the same way and reads the result through GET /api/catalog/read-link.
// A screenshot is re-encoded here (server/assistant/photo.ts stripPhoto: JPEG by its first bytes, sharp with
// limitInputPixels, no EXIF, GPS or XMP kept); a photo that fails is refused, never sent.
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  CATALOG_READ_SCREENSHOT_PURPOSE,
  CATALOG_READ_TEXT_PURPOSE,
  PASTED_TEXT_MAX_CHARS,
  SCREENSHOT_UPLOAD_MAX_BYTES,
} from '../../lib/catalog/catalog-read';
import { stripPhoto } from '../assistant/photo';
import type { Database } from '../db/database.types';
import { storeCatalogScreenshot, storeCatalogText } from '../jobs/ai-purposes/catalog-read';
import { enqueueJob } from '../jobs/enqueue';
import { pageUrl } from '../net/page-reader';

type Client = SupabaseClient<Database>;

export type StartedInputRead =
  | { jobId: string }
  | { refused: 'invalid_url' | 'invalid_text' | 'screenshot_unreadable' };

async function tenantId(client: Client): Promise<string> {
  const { data, error } = await client.from('tenant').select('id').maybeSingle();
  if (error) throw error;
  if (data === null) throw new Error('tenant_not_found');
  return data.id;
}

// The link kept as source (Settled "Keep the URL as source"): null when there is none, else a checked http(s) link.
function sourceOf(sourceUrl: string | null): { ok: true; url: string | null } | { ok: false } {
  if (sourceUrl === null || sourceUrl.trim() === '') return { ok: true, url: null };
  const checked = pageUrl(sourceUrl);
  return checked === null ? { ok: false } : { ok: true, url: checked.toString() };
}

export async function startCatalogTextRead(
  client: Client,
  projectId: string,
  text: string,
  sourceUrl: string | null,
  options: { kick?: () => void } = {},
): Promise<StartedInputRead> {
  const source = sourceOf(sourceUrl);
  if (!source.ok) return { refused: 'invalid_url' };
  if (text.trim() === '' || text.length > PASTED_TEXT_MAX_CHARS) return { refused: 'invalid_text' };
  const stored = await storeCatalogText(await tenantId(client), projectId, text);
  const { id } = await enqueueJob(
    client,
    {
      kind: 'ai_read',
      projectId,
      payload: { purpose: CATALOG_READ_TEXT_PURPOSE, input: { text: stored, sourceUrl: source.url } },
    },
    options,
  );
  return { jobId: id };
}

export async function startCatalogScreenshotRead(
  client: Client,
  projectId: string,
  bytes: Uint8Array,
  sourceUrl: string | null,
  options: { kick?: () => void } = {},
): Promise<StartedInputRead> {
  const source = sourceOf(sourceUrl);
  if (!source.ok) return { refused: 'invalid_url' };
  if (bytes.byteLength === 0 || bytes.byteLength > SCREENSHOT_UPLOAD_MAX_BYTES) {
    return { refused: 'screenshot_unreadable' };
  }
  const stripped = await stripPhoto(bytes);
  if (!stripped.ok || stripped.jpeg.byteLength > SCREENSHOT_UPLOAD_MAX_BYTES) {
    return { refused: 'screenshot_unreadable' };
  }
  const stored = await storeCatalogScreenshot(await tenantId(client), projectId, stripped.jpeg);
  const { id } = await enqueueJob(
    client,
    {
      kind: 'ai_read',
      projectId,
      payload: {
        purpose: CATALOG_READ_SCREENSHOT_PURPOSE,
        input: { image: stored, mediaType: 'image/jpeg', sourceUrl: source.url },
      },
    },
    options,
  );
  return { jobId: id };
}
