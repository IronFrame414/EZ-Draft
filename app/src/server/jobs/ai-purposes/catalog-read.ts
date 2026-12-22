// EZD-1603 (S09 Controls "Product page URL: Paste URL; server fetches page; AI extracts fields", "Image found on page",
// "Confidence dot"; Decisions 4 and 9; vault/build/assumptions/EZD-1603.md Settled rows "Where the read result goes",
// "Limits", "Retries", "Model and purposes", "AI output per field", "Image found on page"): the Add product reads.
// catalog.read_page fetches the link through the guarded page reader (server/net/page-reader.ts), Claude reads the
// eight field rows from the page text, the page image (og:image, else the one Claude names) is re-encoded to WebP, and
// the read lands in catalog_read (one row per job, rewritten by a second run). The job output is only
// { readId, filled, elapsedMs }: no field values and no money. catalog.read_text reads pasted page text and
// catalog.read_screenshot a screenshot, each stored in the jobs bucket by EZD-1604's routes. A page that cannot be read is a job error with no retry, so the card shows the error and
// the fallback chips at once; an AI provider error keeps ai_read's default tries.
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import sharp from 'sharp';
import {
  CONFIDENCE_LEVELS,
  filledCount,
  PASTED_TEXT_MAX_CHARS,
  SCREENSHOT_UPLOAD_MAX_BYTES,
  type CatalogReadOutput,
  type FieldConfidence,
  type ReadFields,
  type ReadRow,
} from '../../../lib/catalog/catalog-read';
import type { CatalogCategory } from '../../../lib/catalog/catalog';
import { callClaudeJson, type AiJobContext, type ClaudeContent } from '../../ai';
import {
  CATALOG_READ_PAGE_PURPOSE,
  CATALOG_READ_SCREENSHOT_PURPOSE,
  CATALOG_READ_TEXT_PURPOSE,
} from '../../ai/test-harness/recordings/product-page';
import { fetchGuarded, GONE_STATUS, PAGE_URL_MAX, type PageReadError } from '../../net/page-reader';
import { CATALOG_CHECK_PRICE_PURPOSE, type PriceCheckOutput } from '../../../lib/catalog/price-check';
import { pageText } from '../../property-record/import';
import { createJobsDbClient } from '../db';
import { JobError } from '../errors';
import { storagePathSchema, type StoragePath } from '../storage-path';
import type { AiPurpose } from './index';

export { CATALOG_READ_PAGE_PURPOSE, CATALOG_READ_SCREENSHOT_PURPOSE, CATALOG_READ_TEXT_PURPOSE };

// Settled "Limits the spec does not give".
export const PAGE_MAX_BYTES = 5_000_000;
export const IMAGE_MAX_BYTES = 5_000_000;
export const FETCH_MAX_MS = 15_000;
// The cut of page text or pasted text sent to Claude (EZD-711's pageText cut); EZD-1604 stores up to
// lib PASTED_TEXT_MAX_CHARS (100,000) and Claude reads the first 30,000.
export const TEXT_SENT_MAX_CHARS = 30_000;
// Settled "Image found on page": a 256 px thumb and a texture copy of at most 1024 px.
export const THUMB_PX = 256;
export const TEXTURE_PX = 1024;
const IMAGE_MAX_INPUT_PIXELS = 40_000_000;

const REASON_MAX = 200;

// The catalog_item.category values (lib/catalog/catalog.ts CATALOG_CATEGORIES, the same list; catalog-read.test.ts
// checks it). Not imported: that module names the category messages, and every page that reaches the job registry
// would then have to carry them (page-messages-coverage.test.ts).
export const READ_CATEGORIES = [
  'cabinets',
  'countertops',
  'tile',
  'plumbing_fixtures',
  'lighting',
  'appliances',
  'hardware',
  'paint',
  'windows_doors',
  'trim_beams',
  'electrical',
] as const satisfies readonly CatalogCategory[];

// ---- Claude's answer ------------------------------------------------------------------------------------------

const level = z
  .string()
  .nullable()
  .optional()
  .transform((v) => ((CONFIDENCE_LEVELS as readonly string[]).includes(v ?? '') ? (v as FieldConfidence['level']) : 'guess'));
const reason = z
  .string()
  .nullable()
  .optional()
  .transform((v) => {
    const t = (v ?? '').trim();
    return t === '' ? null : t.slice(0, REASON_MAX);
  });
const text = (max: number) =>
  z
    .unknown()
    .optional()
    .transform((v) => {
      if (typeof v !== 'string') return null;
      const t = v.trim();
      return t === '' ? null : t.slice(0, max);
    });
const inches = z
  .unknown()
  .optional()
  .transform((v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 && v < 10_000 ? v : null));
const money = z
  .unknown()
  .optional()
  .transform((v) => {
    const n = typeof v === 'string' ? Number(v.replace(/[$,\s]/g, '')) : v;
    return typeof n === 'number' && Number.isFinite(n) && n >= 0 && n < 10_000_000_000 ? Math.round(n * 100) / 100 : null;
  });
const field = <T extends z.ZodType>(value: T) =>
  z
    .object({ value, confidence: level, reason })
    .nullable()
    .optional()
    .transform((f) => f ?? { value: null, confidence: 'guess' as const, reason: null });

export const catalogReplySchema = z.object({
  name: field(text(200)),
  brand: field(text(120)),
  model: field(text(120)),
  size: field(
    z
      .object({ width: inches, depth: inches, height: inches })
      .nullable()
      .optional()
      .transform((s) => s ?? { width: null, depth: null, height: null }),
  ),
  finish: field(text(120)),
  price: field(money),
  leadTime: field(text(120)),
  category: field(
    z
      .object({ category: z.unknown().optional(), subcategory: z.unknown().optional() })
      .nullable()
      .optional()
      .transform((c) => {
        const cat =
          typeof c?.category === 'string' && (READ_CATEGORIES as readonly string[]).includes(c.category)
            ? (c.category as ReadFields['category'])
            : null;
        const sub = typeof c?.subcategory === 'string' && c.subcategory.trim() !== '' ? c.subcategory.trim().slice(0, 80) : null;
        return { category: cat, subcategory: cat === null ? null : sub };
      }),
  ),
  imageUrl: text(PAGE_URL_MAX),
});
export type CatalogReply = z.infer<typeof catalogReplySchema>;

export const CATALOG_PROMPT = [
  'You read a supplier product page for a remodeling contractor adding the product to a catalog.',
  'For each field give the value, a confidence and a short reason:',
  '- confidence "high" when the value is read from the spec table, "check" when the user should check it, "guess"',
  '  when it is a guess (for example from a banner, not the spec table). Give a reason of at most 8 words for check',
  '  and guess, null for high.',
  'Fields: name (the product name), brand, model, size (width, depth, height in decimal inches), finish, price (the',
  `page price in US dollars, a number), leadTime (as the page says it), category (one of ${READ_CATEGORIES.join(', ')},`,
  'with a lower-case subcategory such as sink, faucet, disposal, range, door), imageUrl (the main product image).',
  'Use null for a value the page does not show. Answer with JSON only:',
  '{"name":{"value":"…","confidence":"high","reason":null},"size":{"value":{"width":2.25,"depth":9.75,"height":17.5},',
  '"confidence":"check","reason":"Depth read as spout reach"},"price":{"value":289,"confidence":"high","reason":null},',
  '"category":{"value":{"category":"plumbing_fixtures","subcategory":"faucet"},"confidence":"high","reason":null},',
  '"imageUrl":null, …}',
].join('\n');

function fieldsOf(reply: CatalogReply): { fields: ReadFields; confidence: Partial<Record<ReadRow, FieldConfidence>> } {
  const size = reply.size.value ?? { width: null, depth: null, height: null };
  const cat = reply.category.value ?? { category: null, subcategory: null };
  const fields: ReadFields = {
    name: reply.name.value,
    brand: reply.brand.value,
    model: reply.model.value,
    width: size.width,
    depth: size.depth,
    height: size.height,
    finish: reply.finish.value,
    leadTime: reply.leadTime.value,
    category: cat.category,
    subcategory: cat.subcategory,
  };
  const confidence: Partial<Record<ReadRow, FieldConfidence>> = {};
  const set = (row: ReadRow, f: { confidence: FieldConfidence['level']; reason: string | null }, has: boolean) => {
    if (has) confidence[row] = { level: f.confidence, reason: f.confidence === 'high' ? null : f.reason };
  };
  set('name', reply.name, fields.name !== null);
  set('brand', reply.brand, fields.brand !== null);
  set('model', reply.model, fields.model !== null);
  set('size', reply.size, fields.width !== null || fields.depth !== null || fields.height !== null);
  set('finish', reply.finish, fields.finish !== null);
  set('price', reply.price, reply.price.value !== null);
  set('leadTime', reply.leadTime, fields.leadTime !== null);
  set('category', reply.category, fields.category !== null);
  return { fields, confidence };
}

// ---- Page and image -------------------------------------------------------------------------------------------

function fetchBudget(ctx: AiJobContext): number {
  return Math.max(1, Math.min(ctx.timeLeft(), FETCH_MAX_MS));
}

function decodeAttr(s: string): string {
  return s.replace(/&amp;/gi, '&').replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'").trim();
}

/** The page's og:image link, or null. */
export function ogImage(html: string): string | null {
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    const prop = /\b(?:property|name)\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1]?.toLowerCase();
    if (prop !== 'og:image' && prop !== 'og:image:url' && prop !== 'og:image:secure_url') continue;
    const content = /\bcontent\s*=\s*["']([^"']*)["']/i.exec(tag)?.[1];
    if (content) return decodeAttr(content);
  }
  return null;
}

const PNG = [0x89, 0x50, 0x4e, 0x47];
const JPEG = [0xff, 0xd8, 0xff];
const startsWith = (b: Uint8Array, sig: number[]) => sig.every((x, i) => b[i] === x);
const isWebp = (b: Uint8Array) =>
  b.length > 12 && String.fromCharCode(...b.slice(0, 4)) === 'RIFF' && String.fromCharCode(...b.slice(8, 12)) === 'WEBP';

/** png, jpeg or webp by their first bytes (never SVG). */
export function rasterKind(bytes: Uint8Array): 'png' | 'jpeg' | 'webp' | null {
  if (startsWith(bytes, PNG)) return 'png';
  if (startsWith(bytes, JPEG)) return 'jpeg';
  if (isWebp(bytes)) return 'webp';
  return null;
}

type StoredImage = { thumbPath: string; texturePath: string };

// The page image, fetched through the same guard and stored as WebP. Any failure is no image: the read still stands.
async function storeImage(
  ctx: AiJobContext,
  imageUrl: string | null,
  baseUrl: string | null,
  env: Record<string, string | undefined>,
): Promise<StoredImage | null> {
  if (imageUrl === null) return null;
  let absolute: string;
  try {
    absolute = baseUrl === null ? new URL(imageUrl).toString() : new URL(imageUrl, baseUrl).toString();
  } catch {
    return null;
  }
  const got = await fetchGuarded(absolute, {
    accept: 'image/png, image/jpeg, image/webp',
    types: /^\s*image\/(png|jpeg|webp)\b/i,
    maxBytes: IMAGE_MAX_BYTES,
    timeoutMs: fetchBudget(ctx),
    signal: ctx.signal,
    env,
  });
  if (!got.ok || rasterKind(got.body) === null) return null;
  let thumb: Buffer;
  let texture: Buffer;
  try {
    const base = () => sharp(got.body, { limitInputPixels: IMAGE_MAX_INPUT_PIXELS }).rotate();
    thumb = await base().resize(THUMB_PX, THUMB_PX, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 82 }).toBuffer();
    texture = await base()
      .resize(TEXTURE_PX, TEXTURE_PX, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 85 })
      .toBuffer();
  } catch {
    return null;
  }
  // Tenant-level media (architecture Storage: "catalog images 256 px ... textures"), one folder per read job.
  const folder = `${ctx.job.tenant_id}/tenant/catalog/reads/${ctx.job.id}`;
  const media = createJobsDbClient().storage.from('media');
  const paths = { thumbPath: `${folder}/thumb.webp`, texturePath: `${folder}/texture.webp` };
  for (const [path, bytes] of [
    [paths.thumbPath, thumb],
    [paths.texturePath, texture],
  ] as const) {
    const { error } = await media.upload(path, bytes, { contentType: 'image/webp', upsert: true });
    if (error) return null;
  }
  return paths;
}

// ---- The read -------------------------------------------------------------------------------------------------

// `text` is the page text or pasted text; a screenshot read sends `image` instead.
type Source = {
  mode: 'link' | 'text' | 'screenshot';
  sourceUrl: string | null;
  text: string;
  image?: ClaudeContent;
  pageImage: string | null;
};

async function readAndSave(
  ctx: AiJobContext,
  purpose: string,
  source: Source,
  env: Record<string, string | undefined>,
): Promise<CatalogReadOutput> {
  const job = ctx.job;
  if (job.project_id === null || job.created_by === null) throw new JobError('invalid_payload', { retry: false });
  const intro = source.sourceUrl === null ? '' : `Page: ${source.sourceUrl}\n`;
  const { data } = await callClaudeJson(
    ctx,
    {
      purpose,
      model: 'sonnet',
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: `${CATALOG_PROMPT}\n\n${intro}${source.text}` },
            ...(source.image ? [source.image] : []),
          ],
        },
      ],
      maxTokens: 1500,
    },
    catalogReplySchema,
  );
  const { fields, confidence } = fieldsOf(data);
  const pageCost = data.price.value;
  const image = await storeImage(ctx, source.pageImage ?? data.imageUrl, source.sourceUrl, env);

  // One row per job: a second run rewrites the fields and keeps the first created_at, so the elapsed time is the same.
  const db = createJobsDbClient();
  const { data: row, error } = await db
    .from('catalog_read')
    .upsert(
      {
        tenant_id: job.tenant_id,
        project_id: job.project_id,
        created_by: job.created_by,
        job_id: job.id,
        mode: source.mode,
        source_url: source.sourceUrl,
        fields,
        confidence,
        thumb_path: image?.thumbPath ?? null,
        texture_path: image?.texturePath ?? null,
        page_cost: pageCost,
      },
      { onConflict: 'job_id' },
    )
    .select('id, created_at')
    .single();
  if (error) throw error;
  const elapsedMs = Math.max(0, Date.parse(row.created_at) - Date.parse(job.created_at));
  return { readId: row.id, filled: filledCount(fields, pageCost), elapsedMs };
}

const failCode: Record<PageReadError, string> = {
  page_refused: 'page_refused',
  page_blocked: 'page_blocked',
  page_too_big: 'page_too_big',
  page_failed: 'page_failed',
};

export const catalogReadOutputSchema = z
  .object({ readId: z.uuid(), filled: z.number().int().min(0).max(8), elapsedMs: z.number().int().min(0) })
  .strict();

export type CatalogLinkInput = { url: string };

export const catalogReadPagePurpose: AiPurpose<CatalogLinkInput, CatalogReadOutput> = {
  purpose: CATALOG_READ_PAGE_PURPOSE,
  input: z.object({ url: z.string().min(1).max(PAGE_URL_MAX) }).strict(),
  output: catalogReadOutputSchema,
  async run(ctx, input) {
    const env = process.env;
    const got = await fetchGuarded(input.url, {
      accept: 'text/html,application/xhtml+xml',
      types: /^\s*(text\/html|application\/xhtml\+xml)/i,
      maxBytes: PAGE_MAX_BYTES,
      timeoutMs: fetchBudget(ctx),
      signal: ctx.signal,
      env,
    });
    if (!got.ok) throw new JobError(failCode[got.code], { retry: false });
    const html = new TextDecoder('utf-8', { fatal: false }).decode(got.body);
    const body = pageText(html);
    if (body === '') throw new JobError('page_failed', { retry: false });
    return readAndSave(
      ctx,
      CATALOG_READ_PAGE_PURPOSE,
      { mode: 'link', sourceUrl: got.url, text: body, pageImage: ogImage(html) },
      env,
    );
  },
};

// EZD-1604 (assumptions EZD-1604 Settled "Pasted text and screenshots as job input"): the pasted text and the
// screenshot are written to the jobs bucket before the job is queued, in a fresh folder under the project
// (<tenant>/<project>/<uuid>/in/; enqueue_job names the job id only after the write), with the secret key: the jobs
// bucket has no member policy, and the calling route has checked Edit catalog and the project. The payload names the
// object; the runner checks it is inside the job's tenant and project.
async function storeJobInput(
  tenantId: string,
  projectId: string,
  name: string,
  bytes: Uint8Array,
  contentType: string,
): Promise<StoragePath> {
  const path = `${tenantId}/${projectId}/${randomUUID()}/in/${name}`;
  const { error } = await createJobsDbClient()
    .storage.from('jobs')
    .upload(path, bytes, { contentType, upsert: false });
  if (error) throw new Error('storage_unavailable');
  return { bucket: 'jobs', path };
}

/** Stores pasted page text (1 to 100,000 characters) for a catalog.read_text job. */
export async function storeCatalogText(tenantId: string, projectId: string, text: string): Promise<StoragePath> {
  if (text.trim() === '' || text.length > PASTED_TEXT_MAX_CHARS) throw new Error('invalid_text');
  return storeJobInput(tenantId, projectId, 'text.txt', new TextEncoder().encode(text), 'text/plain; charset=utf-8');
}

/** Stores a re-encoded JPEG screenshot (at most 4,000,000 bytes) for a catalog.read_screenshot job. */
export async function storeCatalogScreenshot(tenantId: string, projectId: string, jpeg: Uint8Array): Promise<StoragePath> {
  if (jpeg.byteLength === 0 || jpeg.byteLength > SCREENSHOT_UPLOAD_MAX_BYTES || rasterKind(jpeg) !== 'jpeg') {
    throw new Error('invalid_screenshot');
  }
  return storeJobInput(tenantId, projectId, 'screenshot.jpg', jpeg, 'image/jpeg');
}

// The stored input, or a job error with no retry when it is gone or outside the job's tenant.
async function downloadInput(ctx: AiJobContext, target: StoragePath, missing: string): Promise<Uint8Array> {
  if (!target.path.startsWith(`${ctx.job.tenant_id}/`)) throw new JobError('invalid_payload', { retry: false });
  const { data, error } = await createJobsDbClient().storage.from('jobs').download(target.path);
  if (error) throw new JobError(missing, { retry: false });
  return new Uint8Array(await data.arrayBuffer());
}

export type CatalogTextInput = { text: StoragePath; sourceUrl?: string | null };

export const catalogReadTextPurpose: AiPurpose<CatalogTextInput, CatalogReadOutput> = {
  purpose: CATALOG_READ_TEXT_PURPOSE,
  input: z
    .object({
      text: storagePathSchema.refine((p) => p.bucket === 'jobs'),
      sourceUrl: z.string().max(PAGE_URL_MAX).nullable().optional(),
    })
    .strict(),
  output: catalogReadOutputSchema,
  async run(ctx, input) {
    const bytes = await downloadInput(ctx, input.text, 'text_missing');
    const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    if (text.trim() === '') throw new JobError('text_unreadable', { retry: false });
    return readAndSave(
      ctx,
      CATALOG_READ_TEXT_PURPOSE,
      { mode: 'text', sourceUrl: input.sourceUrl ?? null, text: text.slice(0, TEXT_SENT_MAX_CHARS), pageImage: null },
      process.env,
    );
  },
};

// EZD-1604's Screenshot mode stores the image in the jobs bucket inside the job's folder (the runner checks the path);
// Claude reads the rows from it. No page image: the screenshot is not stored as the thumbnail.
export const SCREENSHOT_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
export type ScreenshotType = (typeof SCREENSHOT_TYPES)[number];
export const SCREENSHOT_MAX_BYTES = 5_000_000;

export type CatalogScreenshotInput = { image: StoragePath; mediaType: ScreenshotType; sourceUrl?: string | null };

export const catalogReadScreenshotPurpose: AiPurpose<CatalogScreenshotInput, CatalogReadOutput> = {
  purpose: CATALOG_READ_SCREENSHOT_PURPOSE,
  input: z
    .object({
      image: storagePathSchema.refine((p) => p.bucket === 'jobs'),
      mediaType: z.enum(SCREENSHOT_TYPES),
      sourceUrl: z.string().max(PAGE_URL_MAX).nullable().optional(),
    })
    .strict(),
  output: catalogReadOutputSchema,
  async run(ctx, input) {
    const bytes = await downloadInput(ctx, input.image, 'screenshot_missing');
    if (bytes.byteLength === 0 || bytes.byteLength > SCREENSHOT_MAX_BYTES || rasterKind(bytes) === null) {
      throw new JobError('screenshot_unreadable', { retry: false });
    }
    return readAndSave(
      ctx,
      CATALOG_READ_SCREENSHOT_PURPOSE,
      {
        mode: 'screenshot',
        sourceUrl: input.sourceUrl ?? null,
        text: 'The product page is in the screenshot below.',
        image: { type: 'image', image: { mediaType: input.mediaType, data: bytes } },
        pageImage: null,
      },
      process.env,
    );
  },
};

// ---- Price check (EZD-1608) -----------------------------------------------------------------------------------
// S09 Controls "Refresh prices | Re-checks the product source; shows a change list (price change, discontinued) before
// anything updates"; vault/build/assumptions/EZD-1608.md Settled "What Refresh reads and compares", "Pending results and
// Accept / Reject": the item's source link is re-read through the same guarded page reader, prompt and reply as the
// Add product link read, with one more answer (discontinued). A 404 or 410 page counts as discontinued; any other page
// error is "couldn't check" (a job error with no retry, as the link read). The read price is compared with the item's
// cost; a change (or discontinued, not marked yet) waits in catalog_price_check as pending, replacing an older pending
// result for the same project and item. Nothing on the item or the snapshot changes here. The job output holds no money.

export const CHECK_PRICE_PROMPT = [
  CATALOG_PROMPT,
  'Also answer "discontinued": true when the page says the product is discontinued or no longer sold, else false.',
].join('\n');

export const checkPriceReplySchema = catalogReplySchema.extend({
  discontinued: z
    .unknown()
    .optional()
    .transform((v) => v === true),
});

export const priceCheckOutputSchema = z
  .object({ itemId: z.uuid(), outcome: z.enum(['changed', 'unchanged']) })
  .strict();

export type PriceCheckInput = { itemId: string };

export const catalogCheckPricePurpose: AiPurpose<PriceCheckInput, PriceCheckOutput> = {
  purpose: CATALOG_CHECK_PRICE_PURPOSE,
  input: z.object({ itemId: z.uuid() }).strict(),
  output: priceCheckOutputSchema,
  async run(ctx, input) {
    const job = ctx.job;
    if (job.project_id === null) throw new JobError('invalid_payload', { retry: false });
    const db = createJobsDbClient();
    const { data: item, error } = await db
      .from('catalog_item')
      .select('id, tenant_id, project_id, source_url, unit_cost, discontinued_at, deleted_at')
      .eq('id', input.itemId)
      .maybeSingle();
    if (error) throw error;
    // The item must be the job's company's, and a project-only item this project's.
    if (
      item === null ||
      item.deleted_at !== null ||
      item.tenant_id !== job.tenant_id ||
      (item.project_id !== null && item.project_id !== job.project_id)
    ) {
      throw new JobError('catalog_item_not_found', { retry: false });
    }
    if (item.source_url === null) throw new JobError('no_source_link', { retry: false });

    const env = process.env;
    const got = await fetchGuarded(item.source_url, {
      accept: 'text/html,application/xhtml+xml',
      types: /^\s*(text\/html|application\/xhtml\+xml)/i,
      maxBytes: PAGE_MAX_BYTES,
      timeoutMs: fetchBudget(ctx),
      signal: ctx.signal,
      env,
    });
    let price: number | null = null;
    let gone = false;
    if (!got.ok) {
      if (got.status === undefined || !GONE_STATUS.has(got.status)) throw new JobError(failCode[got.code], { retry: false });
      gone = true;
    } else {
      const html = new TextDecoder('utf-8', { fatal: false }).decode(got.body);
      const body = pageText(html);
      if (body === '') throw new JobError('page_failed', { retry: false });
      const { data } = await callClaudeJson(
        ctx,
        {
          purpose: CATALOG_CHECK_PRICE_PURPOSE,
          model: 'sonnet',
          messages: [{ role: 'user', content: [{ type: 'text', text: `${CHECK_PRICE_PROMPT}\n\nPage: ${got.url}\n${body}` }] }],
          maxTokens: 1500,
        },
        checkPriceReplySchema,
      );
      price = data.price.value;
      gone = data.discontinued;
      if (price === null && !gone) throw new JobError('price_not_found', { retry: false });
    }
    const cost = item.unit_cost === null ? null : Number(item.unit_cost);
    const priceChanged = price !== null && price !== cost;
    const discontinued = gone && item.discontinued_at === null;
    if (!priceChanged && !discontinued) return { itemId: item.id, outcome: 'unchanged' };

    // A newer result replaces an older pending one (one pending row per project and item).
    const old = await db
      .from('catalog_price_check')
      .delete()
      .eq('project_id', job.project_id)
      .eq('catalog_item_id', item.id)
      .eq('status', 'pending')
      .neq('job_id', job.id);
    if (old.error) throw old.error;
    const saved = await db.from('catalog_price_check').upsert(
      {
        tenant_id: job.tenant_id,
        project_id: job.project_id,
        catalog_item_id: item.id,
        job_id: job.id,
        read_unit_cost: priceChanged ? price : null,
        discontinued,
        status: 'pending',
      },
      { onConflict: 'job_id' },
    );
    if (saved.error) throw saved.error;
    return { itemId: item.id, outcome: 'changed' };
  },
};
