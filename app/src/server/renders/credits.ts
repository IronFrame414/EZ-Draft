// EZD-1714 (Q-0372; AC-EZD-1714-1..5; supabase/migrations/20261211210000_render_credits.sql): the render credit reads
// and decisions, under the member's session. A company on credits (paying, not billing exempt) gets 100 credits a
// month; a render is included while credits cover it and included renders cost under $3 this month, else it is an
// extra at $1 a credit that needs the member's confirm every time. A trialing company cannot render. Worth Properties
// and a company with no billing account answer mode none: no balance, no extra, no display.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { RenderCredits } from '../../lib/render-settings/credits';
import type { RenderTier } from '../../lib/render-settings/registry';
import type { Database } from '../db/database.types';

type Client = SupabaseClient<Database>;

const num = (v: unknown): number => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

/** The credit lines (tier picker balance, Settings > Render models). extraUsd only with See company costs. */
export async function loadRenderCredits(client: Client): Promise<RenderCredits> {
  const { data, error } = await client.rpc('render_credit_summary');
  if (error) throw error;
  const o = (data ?? {}) as Record<string, unknown>;
  if (o.mode === 'trial') return { mode: 'trial' };
  if (o.mode !== 'credits') return { mode: 'none' };
  return {
    mode: 'credits',
    granted: num(o.granted),
    carriedOver: num(o.carriedOver),
    used: num(o.used),
    left: num(o.left),
    held: num(o.held),
    extraCount: num(o.extraCount),
    ...(o.extraUsd === undefined ? {} : { extraUsd: num(o.extraUsd) }),
  };
}

export type CreditQuote =
  | { mode: 'none' }
  | { mode: 'trial' }
  | { mode: 'credits'; extraCount: number; extraUsd: number; freeRedo: boolean };

/** What `count` renders of `tier` (or a Redo of `redoOf`) would use now; nothing is written but the month's grant. */
export async function quoteRenderCredits(
  client: Client,
  o: { tier: RenderTier; count: number; redoOf?: string | null },
): Promise<CreditQuote> {
  const { data, error } = await client.rpc('render_credit_quote', {
    p_tier: o.tier,
    p_count: o.count,
    p_redo_of: (o.redoOf ?? null) as unknown as string,
  });
  if (error) throw error;
  const q = (data ?? {}) as Record<string, unknown>;
  if (q.mode === 'trial') return { mode: 'trial' };
  if (q.mode !== 'credits') return { mode: 'none' };
  return {
    mode: 'credits',
    extraCount: num(q.extraCount),
    extraUsd: num(q.extraUsd),
    freeRedo: q.freeRedo === true,
  };
}

export type AssignResult =
  | { ok: true; extraUsd: number }
  | { ok: false; code: 'render_trial' }
  | { ok: false; code: 'render_extra_confirm'; extraUsd: number }
  | { ok: false; code: 'render_not_found' | 'render_already_queued' };

/**
 * Decides what each pending, unqueued render will use, before it is queued. An extra is refused unless confirmExtra;
 * nothing is decided then.
 */
export async function assignRenderCredits(
  client: Client,
  o: { renderIds: readonly string[]; confirmExtra: boolean; redoOf?: string | null },
): Promise<AssignResult> {
  const { data, error } = await client.rpc('render_credit_assign', {
    p_renders: [...o.renderIds],
    p_confirm_extra: o.confirmExtra,
    p_redo_of: (o.redoOf ?? null) as unknown as string,
  });
  if (error) {
    const refused = creditRefusal(error);
    if (refused !== null) return refused;
    if (error.code === 'P0002' || error.code === '22P02')
      return { ok: false, code: 'render_not_found' };
    if (error.code === '22023') return { ok: false, code: 'render_already_queued' };
    throw error;
  }
  const a = (data ?? {}) as Record<string, unknown>;
  return { ok: true, extraUsd: num(a.extraUsd) };
}

/** The database's credit refusals (render_trial; render_extra_confirm with the dollars as detail), else null. */
export function creditRefusal(error: {
  code?: string;
  message?: string;
  details?: string | null;
}):
  | { ok: false; code: 'render_trial' }
  | { ok: false; code: 'render_extra_confirm'; extraUsd: number }
  | null {
  if (error.code !== 'P0001') return null;
  if (error.message === 'render_trial') return { ok: false, code: 'render_trial' };
  if (error.message === 'render_extra_confirm')
    return { ok: false, code: 'render_extra_confirm', extraUsd: num(error.details) };
  return null;
}
