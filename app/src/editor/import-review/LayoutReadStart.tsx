'use client';

// EZD-3155 (decision "Spec Q3. Layout import"; ticket states (3) "No AI key" and (4) "Cost line"; AC-EZD-3155-2, -4):
// what the start of a layout read shows before detection starts, from GET /api/projects/[id]/imports/layout-read.
// With no AI key: the no-key message and Trace by hand (detection cannot start). Otherwise, for a member with See
// company costs only, one line with the estimated cost of the read (the server leaves costUsd out for everyone else,
// so nothing here can show it). The start control that mounts it (Hand sketch or Drawn to scale on an underlay) is
// EZD-3154's; until then nothing in the app starts a layout read (vault/build/assumptions/EZD-3155.md).
import { useEffect, useState, type ReactElement } from 'react';
import { formatUsd } from '../../lib/assistant/cost';
import { useT } from '../../lib/messages';
import { StateButton } from '../../components/states/StateButton';

export type LayoutReadStartData = { aiKey: 'set' | 'not_set'; costUsd?: number };

const isStart = (v: unknown): v is LayoutReadStartData => {
  if (typeof v !== 'object' || v === null) return false;
  const o = v as { aiKey?: unknown; costUsd?: unknown };
  return (o.aiKey === 'set' || o.aiKey === 'not_set') && (o.costUsd === undefined || typeof o.costUsd === 'number');
};

/** The start's data, or null when it could not be read. */
export async function loadLayoutReadStart(
  projectId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<LayoutReadStartData | null> {
  try {
    const res = await fetchImpl(`/api/projects/${projectId}/imports/layout-read`, {
      credentials: 'same-origin',
      cache: 'no-store',
    });
    if (!res.ok) {
      await res.text().catch(() => '');
      return null;
    }
    const body: unknown = await res.json();
    return isStart(body) ? body : null;
  } catch {
    return null;
  }
}

export function LayoutReadStartLine({
  start,
  onTraceByHand,
}: {
  start: LayoutReadStartData;
  onTraceByHand: () => void;
}): ReactElement | null {
  const t = useT();
  if (start.aiKey === 'not_set') {
    return (
      <div data-testid="layout-read-no-key" role="alert">
        <p>{t('error.layout_ai_key_not_set')}</p>
        <StateButton data-testid="layout-read-trace" onClick={onTraceByHand}>
          {t('office.review.layout_trace')}
        </StateButton>
      </div>
    );
  }
  if (start.costUsd === undefined) return null;
  return (
    <p data-testid="layout-read-cost">
      {t('office.review.layout_cost', { cost: formatUsd(Math.round(start.costUsd * 1_000_000)) })}
    </p>
  );
}

/** Reads the start's data for one project and shows it. */
export function LayoutReadStart({
  projectId,
  onTraceByHand,
  fetchImpl,
}: {
  projectId: string;
  onTraceByHand: () => void;
  fetchImpl?: typeof fetch;
}): ReactElement | null {
  const [start, setStart] = useState<LayoutReadStartData | null>(null);
  useEffect(() => {
    let stopped = false;
    void loadLayoutReadStart(projectId, fetchImpl).then((s) => {
      if (!stopped) setStart(s);
    });
    return () => {
      stopped = true;
    };
  }, [projectId, fetchImpl]);
  return start === null ? null : <LayoutReadStartLine start={start} onTraceByHand={onTraceByHand} />;
}
