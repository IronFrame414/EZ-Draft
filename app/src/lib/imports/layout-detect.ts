// EZD-3154 (spec "Starting a model" item 2: walls are "detected automatically and then confirmed"; AC-EZD-3154-3):
// starting wall detection on a plan image underlay (EZD-3073). The user picks Hand sketch (lengths from the written
// dimensions, EZD-3151) or Drawn to scale (the underlay's scale measures the walls). Drawn to scale is offered only
// when the underlay has a scale; without one the user is sent to set it from one known dimension. Both start the same
// import as POST /api/projects/[id]/imports with the plan image in layoutIds, and Drawn to scale also in toScaleIds;
// the answer's jobId opens the layout review (EZD-3152). Pure: no React.
import type { MessageKey } from '../../server/messages/catalog';

export type LayoutDetectMode = 'hand_sketch' | 'to_scale';

/** The modes offered for an underlay: Drawn to scale only when it has a scale. */
export function layoutDetectModes(hasScale: boolean): LayoutDetectMode[] {
  return hasScale ? ['hand_sketch', 'to_scale'] : ['hand_sketch'];
}

/** The import start's body for one plan image. */
export function layoutDetectBody(
  sourceFileId: string,
  mode: LayoutDetectMode,
): { sourceFileIds: string[]; layoutIds: string[]; toScaleIds?: string[] } {
  return {
    sourceFileIds: [sourceFileId],
    layoutIds: [sourceFileId],
    ...(mode === 'to_scale' ? { toScaleIds: [sourceFileId] } : {}),
  };
}

/** EZD-3155's GET /api/projects/[id]/imports/layout-read: whether an AI key is set, and the cost for See company costs. */
export type LayoutReadInfo = { aiKey: 'set' | 'not_set'; costUsd?: number };

/** What the start shows before detection: the no-key message or the cost line; null when it could not be read. */
export async function loadLayoutReadInfo(
  projectId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<LayoutReadInfo | null> {
  try {
    const res = await fetchImpl(`/api/projects/${projectId}/imports/layout-read`, {
      credentials: 'same-origin',
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const o = (await res.json()) as { aiKey?: unknown; costUsd?: unknown } | null;
    if (o === null || (o.aiKey !== 'set' && o.aiKey !== 'not_set')) return null;
    return typeof o.costUsd === 'number' ? { aiKey: o.aiKey, costUsd: o.costUsd } : { aiKey: o.aiKey };
  } catch {
    return null;
  }
}

export type LayoutDetectStart = { ok: true; jobId: string } | { ok: false; messageKey: MessageKey };

const ERROR_KEYS = new Set<string>([
  'error.layout_ai_key_not_set',
  'error.layout_scale_not_set',
  'error.not_authorized',
  'error.invalid_input',
]);

/** Starts detection; answers the import job's id, or the message to show. */
export async function startLayoutDetect(
  projectId: string,
  sourceFileId: string,
  mode: LayoutDetectMode,
  fetchImpl: typeof fetch = fetch,
): Promise<LayoutDetectStart> {
  try {
    const res = await fetchImpl(`/api/projects/${projectId}/imports`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify(layoutDetectBody(sourceFileId, mode)),
    });
    const body = (await res.json().catch(() => null)) as {
      jobId?: unknown;
      error?: { message_key?: unknown };
    } | null;
    if (res.status === 202 && typeof body?.jobId === 'string') return { ok: true, jobId: body.jobId };
    const key = body?.error?.message_key;
    if (typeof key === 'string' && ERROR_KEYS.has(key)) return { ok: false, messageKey: key as MessageKey };
    return { ok: false, messageKey: 'error.db_unavailable' };
  } catch {
    return { ok: false, messageKey: 'error.db_unavailable' };
  }
}
