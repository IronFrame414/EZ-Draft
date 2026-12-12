// EZD-1714 (Q-0372 "extras go to Stripe as metered usage keyed by render id"; AC-EZD-1714-2;
// supabase/migrations/20261211210000_render_credits.sql): the render_extra_usage job, queued by the database when an
// extra render finishes (its 'extra' row on the credit record). It reads the extra's dollars and the company's Stripe
// customer when it runs (never from the payload) and sends them as one meter event identified by the render id, so a
// second run counts nothing twice. Billing off, a company no longer billed, or a render with no extra row: done with
// nothing sent. Company-level (no project), so a deleted project does not lose its charge.
import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import { billingConfig } from '../billing/config';
import { stripeBilling, type StripeBilling } from '../billing/stripe';
import type { Database } from '../db/database.types';
import { createJobsDbClient } from '../jobs/db';
import type { JobHandler } from '../jobs/registry';

export type RenderExtraUsagePayload = { renderId: string };
export type RenderExtraUsageResult = { sent: boolean; dollars: number | null };

export type RenderExtraUsageDeps = {
  db: () => SupabaseClient<Database>;
  /** Null when billing is off. */
  stripe: () => StripeBilling | null;
};

const defaultDeps: RenderExtraUsageDeps = {
  db: createJobsDbClient,
  stripe: () => {
    const config = billingConfig();
    return config === null ? null : stripeBilling(config);
  },
};

const readSchema = z.object({
  applies: z.boolean(),
  customer: z.string().nullable(),
  extraUsd: z.number().nullable(),
});

export function createRenderExtraUsageHandler(
  deps: RenderExtraUsageDeps = defaultDeps,
): JobHandler<RenderExtraUsagePayload, Record<string, never>, RenderExtraUsageResult> {
  return {
    kind: 'render_extra_usage',
    payload: z.strictObject({ renderId: z.uuid() }),
    state: z.object({}).strict() as never,
    result: z.object({ sent: z.boolean(), dollars: z.number().nullable() }),
    maxAttempts: 5,
    async run(ctx) {
      const stripe = deps.stripe();
      if (stripe === null) return { done: { sent: false, dollars: null } };
      const { data, error } = await deps.db().rpc('render_extra_usage_read', {
        p_tenant: ctx.job.tenant_id,
        p_render: ctx.payload.renderId,
      });
      if (error) throw error;
      const read = readSchema.parse(data);
      if (!read.applies || read.customer === null || read.extraUsd === null || read.extraUsd <= 0) {
        return { done: { sent: false, dollars: read.extraUsd } };
      }
      await stripe.reportRenderUsage({
        customer: read.customer,
        renderId: ctx.payload.renderId,
        dollars: read.extraUsd,
      });
      return { done: { sent: true, dollars: read.extraUsd } };
    },
  };
}

export const renderExtraUsageHandler = createRenderExtraUsageHandler();
