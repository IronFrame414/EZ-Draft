// EZD-1603 (S09 Controls "Product page URL", "Field row: Name, Brand, Model, W x D x H, Finish, Price, Lead time,
// Category", "Confidence dot"; Data shown "AI read result: fields filled count, elapsed seconds, confidence per field";
// vault/build/assumptions/EZD-1603.md Settled "Where the read result goes", "AI output per field", "Status line
// numbers"): the shape of one Add product read. The ai_read job's output holds only { readId, filled, elapsedMs }; the
// fields live in catalog_read and reach the browser through GET /api/catalog/read-link. Browser and server; no zod
// (the drawer is a first-load module, 11 rule 11).
import type { CatalogCategory } from './catalog';

// The eight field rows of the board's Add product card, in its order. `size` is W x D x H; `price` is the page price,
// read into Cost (S09 Decision 4) and kept apart from `fields` as catalog_read.page_cost (a company cost).
// The ai_read purposes of the Add product reads (EZD-021 T19: code outside server/ai, server/jobs and
// server/assistant names them from here, not from the AI recordings).
export const CATALOG_READ_PAGE_PURPOSE = 'catalog.read_page';
export const CATALOG_READ_TEXT_PURPOSE = 'catalog.read_text';
export const CATALOG_READ_SCREENSHOT_PURPOSE = 'catalog.read_screenshot';

// EZD-1604 (assumptions EZD-1604 Settled "Pasted text and screenshots as job input"): pasted page text is at most
// 100,000 characters; a screenshot is the EZD-5603b photo (the browser shrinks it to a JPEG of at most 3,500,000
// bytes; the server takes at most 4,000,000 bytes of JPEG and re-encodes it).
export const PASTED_TEXT_MAX_CHARS = 100_000;
export const SCREENSHOT_UPLOAD_MAX_BYTES = 4_000_000;

export const READ_ROWS = ['name', 'brand', 'model', 'size', 'finish', 'price', 'leadTime', 'category'] as const;
export type ReadRow = (typeof READ_ROWS)[number];

// S09 Confidence dot: green = read from spec table (high), amber = check, red = guess.
export const CONFIDENCE_LEVELS = ['high', 'check', 'guess'] as const;
export type ConfidenceLevel = (typeof CONFIDENCE_LEVELS)[number];
export type FieldConfidence = { level: ConfidenceLevel; reason: string | null };

// What catalog_read.fields holds (dims in decimal inches, 03g).
export type ReadFields = {
  name: string | null;
  brand: string | null;
  model: string | null;
  width: number | null;
  depth: number | null;
  height: number | null;
  finish: string | null;
  leadTime: string | null;
  category: CatalogCategory | null;
  subcategory: string | null;
};

// The job's output (job.result.output): no field values and no money.
export type CatalogReadOutput = { readId: string; filled: number; elapsedMs: number };

// GET /api/catalog/read-link?id=… answer. `pageCost` only with See company costs (absent otherwise).
export type CatalogRead = {
  id: string;
  mode: 'link' | 'text' | 'screenshot';
  sourceUrl: string | null;
  fields: ReadFields;
  confidence: Partial<Record<ReadRow, FieldConfidence>>;
  thumbUrl: string | null;
  pageCost?: number | null;
};

/** True when the row has a read value. */
export function rowFilled(row: ReadRow, fields: ReadFields, pageCost: number | null): boolean {
  switch (row) {
    case 'size':
      return fields.width !== null || fields.depth !== null || fields.height !== null;
    case 'price':
      return pageCost !== null;
    default:
      return fields[row] !== null;
  }
}

/** S09 "fields filled count": the rows with a read value. */
export function filledCount(fields: ReadFields, pageCost: number | null): number {
  return READ_ROWS.filter((row) => rowFilled(row, fields, pageCost)).length;
}

// S09 Pending product card "Reading [supplier] page" (assumptions EZD-1603 "Who sees the pending card"): the link's
// host without "www.", and before the read answers, the link's last path word with dashes as spaces.
export function supplierOf(url: string): string {
  try {
    return new URL(/^[a-z][a-z0-9+.-]*:/i.test(url.trim()) ? url.trim() : `https://${url.trim()}`).hostname.replace(
      /^www\./i,
      '',
    );
  } catch {
    return url.trim();
  }
}

// EZD-1604 (assumptions EZD-1604 Settled "Keep the URL as source"): the link a later text or screenshot read keeps
// as its source, or null when the string is not one the server takes (server/net/page-reader.ts pageUrl, the same
// rules: at most 2,048 characters, http or https, no user name or password, a host; no scheme reads as https).
export const SOURCE_URL_MAX = 2048;

export function sourceLink(raw: string): string | null {
  const value = raw.trim();
  if (value === '' || value.length > SOURCE_URL_MAX) return null;
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(value) ? value : `https://${value}`);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  if (url.username !== '' || url.password !== '' || url.hostname === '') return null;
  url.hash = '';
  return url.toString();
}

export function linkWords(url: string): string {
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(url.trim()) ? url.trim() : `https://${url.trim()}`);
    const parts = u.pathname.split('/').filter((p) => p !== '');
    const last = parts.length > 0 ? decodeURIComponent(parts[parts.length - 1]) : '';
    return last.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[-_]+/g, ' ').trim();
  } catch {
    return '';
  }
}

/** S09 status line seconds: job created to done, one decimal ("2.4 s"). */
export function elapsedSeconds(ms: number): string {
  return (Math.round(ms / 100) / 10).toFixed(1);
}
