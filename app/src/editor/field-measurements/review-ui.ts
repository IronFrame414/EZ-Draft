// EZD-1413 (S21 Field measurements review; board S21FieldMeasReview): the screen's shared state (the left panel list
// and the inspector read and change one store per editor page) and its two requests. No React here beyond the hook.
import { useSyncExternalStore } from 'react';
import {
  fieldMeasurementsUrl,
  type ApproveConflictView,
  type DecideAnswer,
  type DecideRequest,
  type FieldMeasurementView,
  type FieldMeasurementsView,
  type MeasurementStatus,
} from '../../lib/field-measurements/types';
import type { MessageKey } from '../../server/messages/catalog';

export type ScreenView = FieldMeasurementsView & { canDecide: boolean };

export type ReviewLoad = { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; view: ScreenView };

export type ReviewState = {
  load: ReviewLoad;
  filter: MeasurementStatus;
  selectedId: string | null;
  note: string;
  busy: boolean;
  error: MessageKey | null;
  /** The last Approve's conflict list, for the measurement it approved. */
  approved: { id: string; conflicts: ApproveConflictView[] } | null;
};

export type ReviewUi = {
  get(): ReviewState;
  update(patch: Partial<ReviewState>): void;
  subscribe(listener: () => void): () => void;
};

export function createReviewUi(): ReviewUi {
  let state: ReviewState = {
    load: { kind: 'loading' },
    filter: 'pending',
    selectedId: null,
    note: '',
    busy: false,
    error: null,
    approved: null,
  };
  const listeners = new Set<() => void>();
  return {
    get: () => state,
    update(patch) {
      state = { ...state, ...patch };
      for (const l of listeners) l();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export const useReviewUi = (ui: ReviewUi): ReviewState => useSyncExternalStore(ui.subscribe, ui.get, ui.get);

/** The measurements the filter shows, newest first (as read). */
export const shown = (view: ScreenView, filter: MeasurementStatus): FieldMeasurementView[] =>
  view.measurements.filter((m) => m.status === filter);

export const countOf = (view: ScreenView, status: MeasurementStatus): number =>
  view.measurements.filter((m) => m.status === status).length;

/** The selected measurement, else the filter's first. */
export function selectedOf(s: ReviewState): FieldMeasurementView | null {
  if (s.load.kind !== 'ready') return null;
  const list = shown(s.load.view, s.filter);
  return list.find((m) => m.id === s.selectedId) ?? list[0] ?? null;
}

export type Fetch = typeof fetch;

/** Reads the screen; keeps the filter and the selection. */
export async function loadReview(ui: ReviewUi, projectId: string, fetchImpl: Fetch = fetch): Promise<void> {
  if (ui.get().load.kind !== 'ready') ui.update({ load: { kind: 'loading' } });
  try {
    const res = await fetchImpl(fieldMeasurementsUrl(projectId), { headers: { accept: 'application/json' } });
    if (!res.ok) throw new Error(`field_measurements_${res.status}`);
    ui.update({ load: { kind: 'ready', view: (await res.json()) as ScreenView } });
  } catch {
    if (ui.get().load.kind !== 'ready') ui.update({ load: { kind: 'failed' } });
  }
}

/** Approve or Reject; the answer, or the refusal's message key. */
export async function decide(
  projectId: string,
  measurementId: string,
  body: DecideRequest,
  fetchImpl: Fetch = fetch,
): Promise<{ ok: true; answer: DecideAnswer } | { ok: false; message: MessageKey }> {
  try {
    const res = await fetchImpl(`${fieldMeasurementsUrl(projectId)}/${encodeURIComponent(measurementId)}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(body),
    });
    const json = (await res.json().catch(() => null)) as
      | DecideAnswer
      | { error?: { message_key?: string } }
      | null;
    if (res.ok && json !== null && 'status' in json) return { ok: true, answer: json };
    const key = json !== null && 'error' in json ? json.error?.message_key : undefined;
    return { ok: false, message: (key ?? 'office.field_measurements.decide_failed') as MessageKey };
  } catch {
    return { ok: false, message: 'office.field_measurements.decide_failed' };
  }
}

/** Lengths as the board shows them: a wall in feet and inches, a width in inches, to 1/16". */
export function inchesText(inches: number): string {
  const sixteenths = Math.round(Math.abs(inches) * 16);
  const whole = Math.floor(sixteenths / 16);
  let num = sixteenths - whole * 16;
  let den = 16;
  while (num > 0 && num % 2 === 0) {
    num /= 2;
    den /= 2;
  }
  if (num === 0) return `${whole}"`;
  return whole === 0 ? `${num}/${den}"` : `${whole} ${num}/${den}"`;
}

/** The difference with its sign: +1/4", −3/8", 0". */
export function deltaText(inches: number): string {
  const t = inchesText(inches);
  if (t === '0"') return t;
  return `${inches > 0 ? '+' : '−'}${t}`;
}
