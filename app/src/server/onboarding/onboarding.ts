// EZD-1713 (AC-EZD-1713-1; vault/build/assumptions/EZD-1713.md Settled "Onboarding steps"): where a new company
// is in onboarding. tenant.onboarding_step is the first unfinished step ('company', then 'team'); null when
// onboarding is finished, and for every company that never had one. The steps are the owner's: only a member
// with the Company settings switch is sent to them.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../db/database.types';

export type OnboardingStep = 'company' | 'team';

function toStep(value: unknown): OnboardingStep | null {
  return value === 'company' || value === 'team' ? value : null;
}

/** The signed-in member's company step (RLS shows only their own company); rejects on a database error. */
export async function loadOnboardingStep(
  client: SupabaseClient<Database>,
): Promise<OnboardingStep | null> {
  const { data, error } = await client.from('tenant').select('onboarding_step').maybeSingle();
  if (error) throw error;
  return toStep(data?.onboarding_step);
}

/** Finishes one step; answers the step now current (null when onboarding is finished). */
export async function advanceOnboarding(
  client: SupabaseClient<Database>,
  step: OnboardingStep,
): Promise<OnboardingStep | null> {
  const { data, error } = await client.rpc('onboarding_advance', { p_step: step });
  if (error) throw error;
  return toStep((data as { step?: unknown } | null)?.step);
}
