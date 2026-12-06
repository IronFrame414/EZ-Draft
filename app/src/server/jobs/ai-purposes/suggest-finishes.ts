// EZD-920 (S12 Controls "Suggested catalog matches ... AI suggests catalog items from the rendering (door style, color,
// counter, hardware) to confirm. Round 20: rendering is a style and finish reference, not geometry"; Decisions 5;
// vault/build/assumptions/EZD-920.md Settled "What is suggested": "One ai_read job (purpose supplier.suggest_finishes).
// Input: the image view, plus the tenant's catalog items of Cabinets (line + finish = door style and colour),
// Countertops and Hardware (id, name, brand, finish; no prices). Output: up to 3 item ids per kind with confidence; ids
// not in the input are dropped"): the ai_read purpose. The job reads the rendering, shrinks it as Read codes does
// (Q-0637 photo row, long edge at most 1,568 px), sends it with the candidates to Claude in one call and answers the
// suggestions. It writes nothing: a suggestion is saved only on Confirm (confirm_supplier_finish). Safe to run twice.
// Candidates are named in the prompt by short refs (k1.. cabinet line and finish, t1.. countertops, h1.. hardware) and
// mapped back to their ids here, so the reply never carries an id the input did not hold.
import { z } from 'zod';
import { callClaudeJson, type AiJobContext } from '../../ai';
import { SUGGEST_FINISHES_PURPOSE } from '../../ai/test-harness/recordings/suggest-finishes';
import { shrinkRendering } from './read-codes';
import { createJobsDbClient } from '../db';
import { JobError } from '../errors';
import { storagePathSchema, type StoragePath } from '../storage-path';
import type { AiPurpose } from './index';

export { SUGGEST_FINISHES_PURPOSE };

/** Settled "What is suggested": up to 3 item ids per kind. */
export const SUGGEST_FINISHES_PER_KIND = 3;
/** The most candidates sent per catalog category, and the text kept of each field (the payload stays under 16 KB). */
export const SUGGEST_FINISHES_MAX_CANDIDATES = 30;
export const SUGGEST_FINISHES_TEXT_MAX = 60;

export const CANDIDATE_CATEGORIES = ['cabinets', 'countertops', 'hardware'] as const;
export type CandidateCategory = (typeof CANDIDATE_CATEGORIES)[number];

export type FinishCandidate = {
  id: string;
  category: CandidateCategory;
  name: string;
  brand: string | null;
  finish: string | null;
  line: string | null;
};
export type SuggestFinishesInput = { sourceFileId: string; image: StoragePath; items: FinishCandidate[] };
export type SuggestedItem = { itemId: string; confidence: number };
export type SuggestFinishesOutput = {
  door_style: SuggestedItem[];
  color: SuggestedItem[];
  counter: SuggestedItem[];
  hardware: SuggestedItem[];
};

const text = z.string().max(SUGGEST_FINISHES_TEXT_MAX).nullable();

const inputSchema: z.ZodType<SuggestFinishesInput> = z
  .object({
    sourceFileId: z.uuid(),
    image: storagePathSchema.refine((p) => p.bucket === 'sources'),
    items: z
      .array(
        z
          .object({
            id: z.uuid(),
            category: z.enum(CANDIDATE_CATEGORIES),
            name: z.string().min(1).max(SUGGEST_FINISHES_TEXT_MAX),
            brand: text,
            finish: text,
            line: text,
          })
          .strict(),
      )
      .max(SUGGEST_FINISHES_MAX_CANDIDATES * CANDIDATE_CATEGORIES.length),
  })
  .strict() as unknown as z.ZodType<SuggestFinishesInput>;

const suggested = z
  .array(z.object({ itemId: z.uuid(), confidence: z.number().int().min(0).max(100) }).strict())
  .max(SUGGEST_FINISHES_PER_KIND);

export const suggestFinishesOutputSchema: z.ZodType<SuggestFinishesOutput> = z
  .object({ door_style: suggested, color: suggested, counter: suggested, hardware: suggested })
  .strict();

type ReadImage = (target: StoragePath) => Promise<Uint8Array | null>;
const READ_KEY = '__ezdSuggestFinishesImage';

/** Test seam: how the purpose reads the stored rendering (null restores the sources bucket read). */
export function setSuggestFinishesImageReader(fn: ReadImage | null): void {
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

const PREFIX: Record<CandidateCategory, string> = { cabinets: 'k', countertops: 't', hardware: 'h' };

/** Each candidate's short ref (k1, k2 .. t1 .. h1 ..), numbered in input order within its category. */
export function candidateRefs(items: readonly FinishCandidate[]): Map<string, FinishCandidate> {
  const out = new Map<string, FinishCandidate>();
  const n: Record<CandidateCategory, number> = { cabinets: 0, countertops: 0, hardware: 0 };
  for (const item of items) {
    n[item.category] += 1;
    out.set(`${PREFIX[item.category]}${n[item.category]}`, item);
  }
  return out;
}

const replyItems = z
  .array(z.object({ ref: z.unknown(), confidence: z.unknown() }))
  .nullable()
  .optional();
const replySchema = z.object({
  door_style: replyItems,
  color: replyItems,
  counter: replyItems,
  hardware: replyItems,
});
type Reply = z.infer<typeof replySchema>;

/** Which catalog category each kind's refs must come from (Settled: cabinet line + finish = door style and colour). */
const KIND_CATEGORY: Record<keyof SuggestFinishesOutput, CandidateCategory> = {
  door_style: 'cabinets',
  color: 'cabinets',
  counter: 'countertops',
  hardware: 'hardware',
};

/**
 * Claude's reply as suggestions (pure): each kind keeps refs of its own category that the input named, once each, in
 * reply order, at most 3; confidence 0..1 becomes 0..100. Anything else is dropped.
 */
export function suggestionsOf(reply: Reply, items: readonly FinishCandidate[]): SuggestFinishesOutput {
  const refs = candidateRefs(items);
  const out: SuggestFinishesOutput = { door_style: [], color: [], counter: [], hardware: [] };
  for (const kind of Object.keys(out) as (keyof SuggestFinishesOutput)[]) {
    const seen = new Set<string>();
    for (const raw of reply[kind] ?? []) {
      if (out[kind].length === SUGGEST_FINISHES_PER_KIND) break;
      if (typeof raw.ref !== 'string') continue;
      const item = refs.get(raw.ref.trim().toLowerCase());
      if (item === undefined || item.category !== KIND_CATEGORY[kind] || seen.has(item.id)) continue;
      seen.add(item.id);
      const c =
        typeof raw.confidence === 'number' && Number.isFinite(raw.confidence) ? raw.confidence : 0;
      out[kind].push({ itemId: item.id, confidence: Math.round(Math.min(1, Math.max(0, c)) * 100) });
    }
  }
  return out;
}

export const SUGGEST_FINISHES_PROMPT = [
  "You look at a kitchen rendering from a cabinet supplier for a remodeling contractor. Match the finishes you see to",
  "the contractor's catalog below. The rendering is a style and finish reference only: never judge sizes.",
  'door_style: the cabinet lines (k refs) whose door style matches the cabinet doors. color: the cabinet lines (k refs)',
  'whose finish matches the cabinet colour. counter: the countertops (t refs) matching the counter. hardware: the',
  'hardware (h refs) matching the pulls and knobs. Give at most 3 per kind, best first, each with your confidence from',
  '0 to 1, and an empty list when nothing matches. Use only refs listed below. Answer with JSON only:',
  '{"door_style":[{"ref":"k1","confidence":0.8}],"color":[],"counter":[{"ref":"t2","confidence":0.6}],"hardware":[]}',
  'Catalog (ref | name | brand | line | finish):',
].join('\n');

const field = (v: string | null) => (v === null || v === '' ? '-' : v.replace(/[|\n\r]/g, ' '));

export function catalogLines(items: readonly FinishCandidate[]): string {
  return [...candidateRefs(items)]
    .map(([ref, i]) => [ref, field(i.name), field(i.brand), field(i.line), field(i.finish)].join(' | '))
    .join('\n');
}

export const suggestFinishesPurpose: AiPurpose<SuggestFinishesInput, SuggestFinishesOutput> = {
  purpose: SUGGEST_FINISHES_PURPOSE,
  input: inputSchema,
  output: suggestFinishesOutputSchema,
  async run(ctx: AiJobContext, input) {
    // Settled: with no items in any kind nothing is asked; each kind shows "No catalog matches".
    if (input.items.length === 0) return { door_style: [], color: [], counter: [], hardware: [] };
    const read = (globalThis as unknown as Record<string, ReadImage | undefined>)[READ_KEY] ?? bucketRead;
    const bytes = await read(input.image);
    const jpeg = bytes === null ? null : await shrinkRendering(bytes);
    if (jpeg === null) throw new JobError('image_unreadable', { retry: false });
    const { data } = await callClaudeJson(
      ctx,
      {
        purpose: SUGGEST_FINISHES_PURPOSE,
        model: 'sonnet',
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: `${SUGGEST_FINISHES_PROMPT}\n${catalogLines(input.items)}` },
              { type: 'image', image: { mediaType: 'image/jpeg', data: jpeg } },
            ],
          },
        ],
        maxTokens: 1000,
      },
      replySchema,
    );
    return suggestionsOf(data, input.items);
  },
};
