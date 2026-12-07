'use client';
// EZD-1015 (vault/build/assumptions/EZD-1015.md Settled "Context loss on the shared renderer also stops Plan": "Plan
// keeps EZD-207a's inline error with Retry until restored, then redraws"; Q-0214 "Failed load: inline message with
// Retry"): while the shared canvas's WebGL context is lost, Plan shows the canvas-failed message with Retry (which
// starts the canvas again, as EZD-207a's); it goes when the browser restores the context. `PlanLost` is the editor's
// part (the 3D feature's row in Plan's state column), which finds the session's guard by the plan controller.
import { useSyncExternalStore, type ReactElement } from 'react';
import { InlineError } from '../../components/states/InlineError';
import { memoryGuardFor, type ContextGuard, type GuardedPlan } from './memory';

export function PlanContextLost({
  guard,
  onRetry,
}: {
  guard: ContextGuard;
  onRetry: () => void;
}): ReactElement | null {
  const lost = useSyncExternalStore(guard.subscribe, guard.lost, guard.lost);
  return lost ? <InlineError message="office.plan.canvas_failed" onRetry={onRetry} /> : null;
}

export function PlanLost({ plan }: { plan: GuardedPlan }): ReactElement {
  const guard = memoryGuardFor(plan);
  return <PlanContextLost guard={guard} onRetry={() => void guard.retry()} />;
}
