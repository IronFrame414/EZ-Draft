// EZD-2240 (AC-EZD-2240-1): the worker card's numbers, for Settings > Render worker and its route
// (api/settings/render-models/worker). EZD-1714 (AC-EZD-1714-5): a company on credits (or in its trial) never gets
// cloudUsd, the sum of its cloud renders' provider cost. The two reads start together.
import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { WorkerSummary } from '../../lib/render-settings/models';
import type { Database } from '../db/database.types';
import { loadRenderCredits } from './credits';
import { loadWorkerSummary } from './worker';

export async function loadWorkerCard(client: SupabaseClient<Database>): Promise<WorkerSummary> {
  const [s, credits] = await Promise.all([loadWorkerSummary(client), loadRenderCredits(client)]);
  if (credits.mode !== 'none') delete s.cloudUsd;
  return s;
}
