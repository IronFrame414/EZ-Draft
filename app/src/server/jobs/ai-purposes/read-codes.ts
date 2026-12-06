// EZD-918 (S12 Controls Tool: Read codes "AI reads codes and positions; results shown as suggested tags to confirm. AI
// never edits silently"; Decisions 3 "AI proposes tags from labels in the rendering matched to order report lines; they
// show as dashed suggested tags and each needs Confirm"; vault/build/assumptions/EZD-918.md Settled "Where suggested tags
// live until Confirm", "Image shrink in the job"; Q-0637 photo row "long edge at most 1,568 px"): the ai_read purpose
// supplier.read_codes. Input: the rendering's storage path, its file id and the project's order lines (line number and
// code). The job reads the image, shrinks it with sharp to a JPEG of long edge at most 1,568 px, sends it with the lines
// to Claude in one call and answers the suggestions. It writes nothing: a suggestion becomes a tag only on Confirm
// (confirm_supplier_suggestion). Safe to run twice: it reads the image and writes nothing.
import sharp from 'sharp';
import { z } from 'zod';
import { callClaudeJson, type AiJobContext } from '../../ai';
import { READ_CODES_PURPOSE } from '../../ai/test-harness/recordings/read-codes';
import { createJobsDbClient } from '../db';
import { JobError } from '../errors';
import { storagePathSchema, type StoragePath } from '../storage-path';
import type { AiPurpose } from './index';

export { READ_CODES_PURPOSE };

/** The long edge the image is shrunk to (Q-0637 photo row, the AI client's image limit), and the JPEG quality. */
export const READ_CODES_LONG_EDGE = 1568;
export const READ_CODES_QUALITY = 85;
/** The most bytes and pixels read from the stored rendering (S12 Data shown: renderings are 2400 x 2400). */
export const READ_CODES_MAX_BYTES = 20_000_000;
export const READ_CODES_MAX_PIXELS = 40_000_000;
/** The most order lines sent and suggestions kept, so the job payload and result stay under 16,384 bytes each. */
export const READ_CODES_MAX_LINES = 300;
export const READ_CODES_MAX_SUGGESTIONS = 60;

const CODE_MAX = 64;

export type ReadCodesLine = { lineNo: number; code: string };
export type ReadCodesInput = { sourceFileId: string; image: StoragePath; lines: ReadCodesLine[] };
export type ReadCodesSuggestion = {
  x: number;
  y: number;
  code: string;
  orderLineNo: number | null;
  confidence: number;
};
export type ReadCodesOutput = { suggestions: ReadCodesSuggestion[] };

const inputSchema: z.ZodType<ReadCodesInput> = z
  .object({
    sourceFileId: z.uuid(),
    image: storagePathSchema.refine((p) => p.bucket === 'sources'),
    lines: z
      .array(
        z
          .object({ lineNo: z.number().int().min(1).max(100_000), code: z.string().min(1).max(CODE_MAX) })
          .strict(),
      )
      .max(READ_CODES_MAX_LINES),
  })
  .strict() as unknown as z.ZodType<ReadCodesInput>;

const fraction = z.number().finite().min(0).max(1);

export const readCodesOutputSchema: z.ZodType<ReadCodesOutput> = z
  .object({
    suggestions: z
      .array(
        z
          .object({
            x: fraction,
            y: fraction,
            code: z.string().min(1).max(CODE_MAX),
            orderLineNo: z.number().int().min(1).max(100_000).nullable(),
            confidence: z.number().int().min(0).max(100),
          })
          .strict(),
      )
      .max(READ_CODES_MAX_SUGGESTIONS),
  })
  .strict();

type ReadImage = (target: StoragePath) => Promise<Uint8Array | null>;
const READ_KEY = '__ezdReadCodesImage';

/** Test seam: how the purpose reads the stored rendering (null restores the sources bucket read). */
export function setReadCodesImageReader(fn: ReadImage | null): void {
  const g = globalThis as unknown as Record<string, ReadImage | undefined>;
  if (fn === null) delete g[READ_KEY];
  else g[READ_KEY] = fn;
}

const bucketRead: ReadImage = async (target) => {
  const { data, error } = await createJobsDbClient().storage.from(target.bucket).download(target.path);
  if (error) {
    const status =
      (error as { status?: unknown; statusCode?: unknown }).status ?? (error as { statusCode?: unknown }).statusCode;
    if (Number(status) === 404 || Number(status) === 400) return null;
    throw new JobError('storage_unavailable', { retry: true });
  }
  return new Uint8Array(await data.arrayBuffer());
};

/** The rendering as a JPEG of long edge at most 1,568 px, no metadata kept; null when it is not an image sharp reads. */
export async function shrinkRendering(bytes: Uint8Array): Promise<Uint8Array | null> {
  if (bytes.byteLength === 0 || bytes.byteLength > READ_CODES_MAX_BYTES) return null;
  try {
    const out = await sharp(bytes, { limitInputPixels: READ_CODES_MAX_PIXELS })
      .rotate()
      .resize({ width: READ_CODES_LONG_EDGE, height: READ_CODES_LONG_EDGE, fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#ffffff' })
      .jpeg({ quality: READ_CODES_QUALITY })
      .toBuffer();
    return new Uint8Array(out.buffer, out.byteOffset, out.byteLength);
  } catch {
    return null;
  }
}

// Claude's reply: each tag it read. A tag with a point outside the image or no usable code is dropped, not clamped.
const replySchema = z.object({
  tags: z
    .array(
      z.object({
        x: z.unknown(),
        y: z.unknown(),
        code: z.unknown(),
        lineNo: z.unknown(),
        confidence: z.unknown(),
      }),
    )
    .nullable()
    .optional(),
});
type Reply = z.infer<typeof replySchema>;

export const READ_CODES_PROMPT = [
  'You look at a kitchen cabinet rendering from a cabinet supplier for a remodeling contractor.',
  'Find every cabinet code label printed in the image (for example SB36, B21, W3030).',
  'For each label give the point at the centre of the cabinet it marks, as fractions of the image width (x, from the',
  'left) and height (y, from the top), each from 0 to 1; the code exactly as printed; the number of the order report',
  'line below with the same code (null when none matches); and your confidence from 0 to 1.',
  'Never invent a label that is not printed. Answer with JSON only:',
  '{"tags":[{"x":0.44,"y":0.52,"code":"SB36","lineNo":7,"confidence":0.9}]}',
  'Order report lines (line number | code):',
].join('\n');

const num = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};

/** Claude's tags as suggestions (pure): points in 0..1, codes in capitals, order lines only when one has the code. */
export function suggestionsOf(reply: Reply, lines: readonly ReadCodesLine[]): ReadCodesSuggestion[] {
  const out: ReadCodesSuggestion[] = [];
  const seen = new Set<string>();
  for (const raw of reply.tags ?? []) {
    const x = num(raw.x);
    const y = num(raw.y);
    if (x === null || y === null || x < 0 || x > 1 || y < 0 || y > 1) continue;
    if (typeof raw.code !== 'string') continue;
    const code = raw.code.trim().toUpperCase();
    if (code === '' || code.length > CODE_MAX) continue;
    const key = `${code}@${x},${y}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const lineNo = num(raw.lineNo);
    const line = lines.find((l) => l.lineNo === lineNo && l.code.trim().toUpperCase() === code);
    const c = num(raw.confidence);
    const confidence = c === null ? 0 : Math.round(Math.min(1, Math.max(0, c)) * 100);
    out.push({ x, y, code, orderLineNo: line ? line.lineNo : null, confidence });
    if (out.length === READ_CODES_MAX_SUGGESTIONS) break;
  }
  return out;
}

export const readCodesPurpose: AiPurpose<ReadCodesInput, ReadCodesOutput> = {
  purpose: READ_CODES_PURPOSE,
  input: inputSchema,
  output: readCodesOutputSchema,
  async run(ctx: AiJobContext, input) {
    const read = (globalThis as unknown as Record<string, ReadImage | undefined>)[READ_KEY] ?? bucketRead;
    const bytes = await read(input.image);
    const jpeg = bytes === null ? null : await shrinkRendering(bytes);
    if (jpeg === null) throw new JobError('image_unreadable', { retry: false });
    const lines = input.lines.map((l) => `${l.lineNo} | ${l.code}`).join('\n');
    const { data } = await callClaudeJson(
      ctx,
      {
        purpose: READ_CODES_PURPOSE,
        model: 'sonnet',
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: `${READ_CODES_PROMPT}\n${lines === '' ? '(none)' : lines}` },
              { type: 'image', image: { mediaType: 'image/jpeg', data: jpeg } },
            ],
          },
        ],
        maxTokens: 4000,
      },
      replySchema,
    );
    return { suggestions: suggestionsOf(data, input.lines) };
  },
};
