// EZD-1502 (W14; S16 Entry points; 02 Stack AI; Q-0234; Q-0792; vault/build/assumptions/EZD-1502.md Settled "How the
// job calls the AI", "Prompt content", "Where the Spanish goes", "Measurement check"): the translation_draft job.
// Its payload is { ids }: the company's phrases (translation rows) to draft, queued only by the database
// (supabase/migrations/20261209183000_translation_drafting.sql), so a job a member queued (created_by set) is refused
// before anything is read or spent.
//
// With the secret key, so every read and write is filtered by the job's company. The run:
// 1. The listed phrases that still have no Spanish (a rerun skips the ones stored, so it pays nothing for them).
// 2. Up to 20 phrases per Claude call (alias sonnet); the answer is one Spanish string per phrase, in order.
// 3. Each Spanish string passes the measurement check (measure-check.ts) or the phrase is marked number_mismatch and
//    keeps no Spanish; then public.save_translation_draft stores it and fills the company's tasks.
// 4. The save writes translation.created to the event log in its own transaction. No notification (Q-0234).
// The calls stop early when the job slice is nearly used up; the next slice picks up from the state.
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { callClaudeJson, type AiJobContext } from '../../ai';
import type { Database } from '../../db/database.types';
import { keepsMeasurements } from '../../translation/measure-check';
import { createJobsDbClient } from '../db';
import { JobError } from '../errors';
import type { JobHandler } from '../registry';
import { TRANSLATION_DRAFT_PURPOSE } from './translation-draft-purpose';

export { TRANSLATION_DRAFT_PURPOSE };

type Db = SupabaseClient<Database>;

export const PHRASES_PER_CALL = 20;
export const PHRASES_PER_JOB = 200;
// Leave this much of the slice for the save after the last call.
const SLICE_RESERVE_MS = 30_000;

export const TRANSLATION_SYSTEM = [
  'You translate short construction notes and crew tasks from English to Spanish for a US remodeling crew.',
  'Use plain construction Spanish a field crew uses on the job.',
  'Keep every number, dimension, fraction, unit, model number, product code and code abbreviation exactly as',
  'written, with the same characters: for example 34 1/2", 2700K, 120V, 15A, 2x4, GFCI, AFCI, NEC, FBC.',
  'Do not convert units, round numbers or spell numbers out.',
  'Answer with JSON only: {"es": ["...", "..."]}, one Spanish string per English phrase, in the same order.',
].join(' ');

export function translationPrompt(phrases: readonly string[]): string {
  return `Translate each English phrase to Spanish.\n${JSON.stringify({ en: phrases })}`;
}

const replySchema = z.object({ es: z.array(z.string().max(2000)) });

type Phrase = { id: string; phrase_en: string };
export type TranslationDraftPayload = { ids: string[] };
export type TranslationDraftState = { round: number };
// Counted from the listed phrases once the run ends, so a rerun answers the same.
export type TranslationDraftResult = { phrases: number; stored: number; mismatched: number };

async function pendingPhrases(db: Db, tenantId: string, ids: readonly string[]): Promise<Phrase[]> {
  const { data, error } = await db
    .from('translation')
    .select('id, phrase_en')
    .eq('tenant_id', tenantId)
    .in('id', [...ids])
    .is('text_es', null)
    // A phrase whose draft failed the measurement check is not drafted again by this or a later slice.
    .or('number_mismatch.is.null,number_mismatch.eq.false')
    .order('created_at', { ascending: true })
    .order('id', { ascending: true });
  if (error) throw error;
  return data;
}

const saveAnswer = z.object({ stored: z.boolean(), tasks: z.number().int(), pdfJobs: z.number().int() });

async function save(db: Db, tenantId: string, id: string, textEs: string | null) {
  const { data, error } = await db.rpc('save_translation_draft', {
    p_tenant: tenantId,
    p_id: id,
    // Null marks the phrase number_mismatch (the generated types do not know that).
    p_text_es: textEs as string,
  });
  if (error) throw error;
  return saveAnswer.parse(data);
}

/** Drafts one batch; answers what was stored. */
export async function draftBatch(
  db: Db,
  ctx: AiJobContext,
  tenantId: string,
  batch: readonly Phrase[],
): Promise<{ stored: number; mismatched: number; tasks: number }> {
  const { data } = await callClaudeJson(
    ctx,
    {
      purpose: TRANSLATION_DRAFT_PURPOSE,
      model: 'sonnet',
      system: TRANSLATION_SYSTEM,
      messages: [
        { role: 'user', content: [{ type: 'text', text: translationPrompt(batch.map((p) => p.phrase_en)) }] },
      ],
      maxTokens: 4000,
    },
    replySchema,
  );
  if (data.es.length !== batch.length)
    throw new JobError('ai_bad_response', { retry: false });
  const out = { stored: 0, mismatched: 0, tasks: 0 };
  for (const [i, phrase] of batch.entries()) {
    const es = data.es[i]!.trim();
    const ok = es.length > 0 && keepsMeasurements(phrase.phrase_en, es);
    const saved = await save(db, tenantId, phrase.id, ok ? es : null);
    if (!ok) {
      out.mismatched += 1;
      continue;
    }
    if (!saved.stored) continue;
    out.stored += 1;
    out.tasks += saved.tasks;
  }
  return out;
}

async function outcome(db: Db, tenantId: string, ids: readonly string[]): Promise<TranslationDraftResult> {
  const { data, error } = await db
    .from('translation')
    .select('text_es, number_mismatch')
    .eq('tenant_id', tenantId)
    .in('id', [...ids]);
  if (error) throw error;
  return {
    phrases: data.length,
    stored: data.filter((r) => r.text_es !== null).length,
    mismatched: data.filter((r) => r.text_es === null && r.number_mismatch === true).length,
  };
}

export const translationDraftHandler: JobHandler<
  TranslationDraftPayload,
  TranslationDraftState,
  TranslationDraftResult
> = {
  kind: 'translation_draft',
  payload: z.object({ ids: z.array(z.uuid()).min(1).max(PHRASES_PER_JOB) }),
  state: z.object({ round: z.number().int().min(0) }),
  result: z.object({
    phrases: z.number().int(),
    stored: z.number().int(),
    mismatched: z.number().int(),
  }),
  async run(ctx) {
    if (ctx.job.created_by !== null && ctx.job.created_by !== undefined)
      throw new JobError('permission_denied', { retry: false });
    const db = createJobsDbClient();
    const tenantId = ctx.job.tenant_id;
    const phrases = await pendingPhrases(db, tenantId, ctx.payload.ids);
    for (let i = 0; i < phrases.length; i += PHRASES_PER_CALL) {
      // The phrases saved so far leave the pending list, so the next slice reads it again.
      if (i > 0 && ctx.timeLeft() < SLICE_RESERVE_MS)
        return { continue: { round: (ctx.state?.round ?? 0) + 1 } };
      await draftBatch(db, ctx, tenantId, phrases.slice(i, i + PHRASES_PER_CALL));
    }
    return { done: await outcome(db, tenantId, ctx.payload.ids) };
  },
};
