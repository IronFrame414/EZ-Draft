// EZD-1102 (S15f; R26 R21; Q-0016; vault/build/assumptions.md EZD-1102): the render tiers, the image models a
// tier may use and the Settings > Render models data. Browser and server.
// The v1 list is Gemini only (R26 R21), plus the stub model outside production (EZD-1103 builds the adapters and
// confirms the model ids; vault/research/R-014.md). The database checks only the provider list and the model id
// shape (20261120090000_create_render_tier_model.sql), so this list can change without a migration.
import type { MessageKey } from '../../server/messages/catalog';

import { RENDER_TIERS, modelByKey } from './registry';
import type { OutputSize, RenderModel, RenderTier } from './registry';
import type { RenderCredits } from './credits';

// EZD-1103: the registry itself lives in registry.ts (no message keys, so the render job can import it).
export * from './registry';

export const tierLabel = (t: RenderTier): MessageKey => `office.render_models.tier.${t}`;
export const tierHint = (t: RenderTier): MessageKey => `office.render_models.tier_hint.${t}`;
export const outputLabel = (s: OutputSize): string => s.toUpperCase();

export function isRenderTier(v: unknown): v is RenderTier {
  return typeof v === 'string' && (RENDER_TIERS as readonly string[]).includes(v);
}

// One tier as the page shows it. costUsdPerRender is sent only with See company costs (13b R2).
export type TierSetting = {
  tier: RenderTier;
  model: string | null;
  costUsdPerRender?: number | null;
};

export type AllowanceSetting = {
  amountUsd: number;
  balanceUsd: number;
  refillAmountUsd: number;
  lastRefilledAt: string;
};

// EZD-1117 (board S15f "This period", "160 renders · $7.50", "Refill history", the refilled banner; vault/build/
// assumptions/EZD-1117.md Settled "Used this period ..."): spend since last_refilled_at and the refills, newest first.
export type TierSpend = { count: number; spentUsd: number };

export type AllowanceRefill = {
  /** When the refill happened (ISO). */
  at: string;
  refillUsd: number;
  /** The owners notified (name, else email). */
  notified: string[];
};

export type AllowanceSpend = {
  tiers: Record<RenderTier, TierSpend>;
  used: TierSpend;
  refills: AllowanceRefill[];
};

// GET and PATCH answer of /api/settings/render-models. `allowance` and `spend` are present only with See company
// costs (allowance null: never saved).
export type RenderModelsSettings = {
  tiers: TierSetting[];
  models: RenderModel[];
  costs: boolean;
  allowance?: AllowanceSetting | null;
  spend?: AllowanceSpend;
  // EZD-1104a: the Local render worker card (read with the page; no polling).
  worker?: WorkerSummary;
  // EZD-1714: a company on credits (or in its trial); absent for Worth Properties and a company not billed.
  credits?: RenderCredits;
};

// EZD-1104a (board S15f Local render worker; vault/build/assumptions/EZD-1104a.md Settled "Card numbers"): the card's
// numbers from render_worker_summary. `worker` is null with no connected worker ("Not connected"); `connected` is a
// heartbeat within the Defaults render_worker_timeout. `cloudUsd` is present only with See company costs.
export type WorkerSummary = {
  worker: null | {
    name: string;
    gpuLabel: string | null;
    gpuMemoryGb: number | null;
    workerVersion: string | null;
    runner: string | null;
    tiers: RenderTier[];
    routable: boolean;
    lastHeartbeatAt: string | null;
    connected: boolean;
  };
  /** The company name, for "link it to {company}". */
  company: string;
  localFirst: boolean;
  timeoutMinutes: number;
  lastJob: null | { finishedAt: string | null; tier: RenderTier };
  queue: number;
  localJobs: number;
  periodRenders: number;
  cloudRuns: number;
  cloudUsd?: number;
};

/**
 * Board S15f "Runs on": Local first when the switch is on and a connected worker that may take renders (not a stub
 * runner in production) lists the tier; otherwise Cloud (Settled "Runs on per tier").
 */
export function runsLocalFirst(s: WorkerSummary | undefined, tier: RenderTier): boolean {
  return (
    s !== undefined &&
    s.localFirst &&
    s.worker !== null &&
    s.worker.connected &&
    s.worker.routable &&
    s.worker.tiers.includes(tier)
  );
}

export type RenderModelsPatch = {
  tiers: { tier: RenderTier; model: string; costUsdPerRender?: number | null }[];
  allowance?: { amountUsd: number; refillAmountUsd: number };
};

export type PatchParse =
  | { ok: true; patch: RenderModelsPatch }
  | { ok: false; code: 'invalid_input' | 'tier_model_required' };

// A dollar figure: a finite number of zero or more (more than zero when `positive`) with at most two decimals,
// below $1,000,000 (S15f Validation "positive dollar values").
export function isDollars(v: unknown, positive: boolean): v is number {
  return (
    typeof v === 'number' &&
    Number.isFinite(v) &&
    v >= 0 &&
    v < 1_000_000 &&
    (!positive || v > 0) &&
    Math.abs(Math.round(v * 100) - v * 100) < 1e-6
  );
}

// The PATCH body `{ tiers, allowance? }`: every tier once with a model from `models` (AC-EZD-1102-1).
export function parseRenderModelsPatch(body: unknown, models: readonly RenderModel[]): PatchParse {
  const bad = { ok: false, code: 'invalid_input' } as const;
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return bad;
  const b = body as Record<string, unknown>;
  if (Object.keys(b).some((k) => k !== 'tiers' && k !== 'allowance')) return bad;
  if (!Array.isArray(b.tiers)) return bad;
  const seen = new Set<RenderTier>();
  const tiers: RenderModelsPatch['tiers'] = [];
  let missingModel = false;
  for (const raw of b.tiers as unknown[]) {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return bad;
    const t = raw as Record<string, unknown>;
    if (Object.keys(t).some((k) => k !== 'tier' && k !== 'model' && k !== 'costUsdPerRender'))
      return bad;
    if (!isRenderTier(t.tier) || seen.has(t.tier)) return bad;
    seen.add(t.tier);
    if (t.model === null || t.model === undefined || t.model === '') {
      missingModel = true;
      continue;
    }
    if (typeof t.model !== 'string' || modelByKey(t.model, models) === null) return bad;
    const item: RenderModelsPatch['tiers'][number] = { tier: t.tier, model: t.model };
    if ('costUsdPerRender' in t) {
      if (t.costUsdPerRender !== null && !isDollars(t.costUsdPerRender, false)) return bad;
      item.costUsdPerRender = t.costUsdPerRender as number | null;
    }
    tiers.push(item);
  }
  if (missingModel || seen.size !== RENDER_TIERS.length)
    return { ok: false, code: 'tier_model_required' };
  const patch: RenderModelsPatch = { tiers };
  if ('allowance' in b) {
    const a = b.allowance;
    if (typeof a !== 'object' || a === null || Array.isArray(a)) return bad;
    const r = a as Record<string, unknown>;
    if (Object.keys(r).some((k) => k !== 'amountUsd' && k !== 'refillAmountUsd')) return bad;
    if (!isDollars(r.amountUsd, true) || !isDollars(r.refillAmountUsd, true)) return bad;
    patch.allowance = { amountUsd: r.amountUsd, refillAmountUsd: r.refillAmountUsd };
  }
  return { ok: true, patch };
}

// Dollars as the board shows them: $0.03, $50.00, $1,250.00.
export function formatDollars(v: number): string {
  return `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

// EZD-1714: render credits (credits.ts, no message keys, so the Render screen can import it).
export * from './credits';
