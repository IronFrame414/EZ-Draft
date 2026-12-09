// EZD-1420 (S22 Field tasks): the browser side of the field task routes (app/api/projects/[id]/field-tasks). Each
// call answers ok, or the route's error code ('network' when the request did not arrive). No zod in the editor's
// first load: answers are read with plain checks.
import type { FieldTasksList } from './office';

export type Answer<T> = { ok: true; body: T } | { ok: false; code: string };

type Fetch = typeof fetch;

const base = (projectId: string) => `/api/projects/${encodeURIComponent(projectId)}/field-tasks`;

async function call<T>(
  fetchImpl: Fetch,
  url: string,
  init: RequestInit,
  read: (body: unknown) => T | null,
): Promise<Answer<T>> {
  let res: Response;
  try {
    res = await fetchImpl(url, {
      ...init,
      headers: init.body === undefined ? undefined : { 'Content-Type': 'application/json' },
    });
  } catch {
    return { ok: false, code: 'network' };
  }
  const body: unknown = res.status === 204 ? {} : await res.json().catch(() => null);
  if (!res.ok) {
    const code = (body as { error?: { code?: unknown } } | null)?.error?.code;
    return { ok: false, code: typeof code === 'string' ? code : 'failed' };
  }
  const value = read(body);
  return value === null ? { ok: false, code: 'failed' } : { ok: true, body: value };
}

const isList = (b: unknown): b is FieldTasksList =>
  b !== null &&
  typeof b === 'object' &&
  Array.isArray((b as FieldTasksList).tasks) &&
  Array.isArray((b as FieldTasksList).templates) &&
  typeof (b as FieldTasksList).canEdit === 'boolean';

export function fetchFieldTasks(projectId: string, f: Fetch = fetch) {
  return call(f, base(projectId), { method: 'GET' }, (b) => (isList(b) ? b : null));
}

export type AddTask = {
  roomId: string;
  room: string;
  phase: string;
  phasePosition: number;
  text: string;
};

export function postFieldTask(projectId: string, task: AddTask, f: Fetch = fetch) {
  return call(f, base(projectId), { method: 'POST', body: JSON.stringify(task) }, (b) => {
    const id = (b as { id?: unknown } | null)?.id;
    return typeof id === 'string' ? id : null;
  });
}

export type TaskChange = { text?: string; linkedObjects?: string[]; position?: number };

export function putFieldTask(
  projectId: string,
  taskId: string,
  change: TaskChange,
  f: Fetch = fetch,
) {
  return call(
    f,
    `${base(projectId)}/${encodeURIComponent(taskId)}`,
    { method: 'PUT', body: JSON.stringify(change) },
    () => true,
  );
}

export function deleteFieldTask(projectId: string, taskId: string, f: Fetch = fetch) {
  return call(
    f,
    `${base(projectId)}/${encodeURIComponent(taskId)}`,
    { method: 'DELETE' },
    () => true,
  );
}

/** Publish the listed drafts, or every draft without ids. */
export function publishFieldTasks(
  projectId: string,
  ids: readonly string[] | undefined,
  f: Fetch = fetch,
) {
  return call(
    f,
    `${base(projectId)}/publish`,
    { method: 'POST', body: JSON.stringify(ids === undefined ? {} : { ids }) },
    (b) => {
      const n = (b as { published?: unknown } | null)?.published;
      return typeof n === 'number' ? n : null;
    },
  );
}

export function startFieldTaskDraft(projectId: string, f: Fetch = fetch) {
  return call(f, `${base(projectId)}/draft`, { method: 'POST' }, (b) => {
    const id = (b as { jobId?: unknown } | null)?.jobId;
    return typeof id === 'string' ? id : null;
  });
}

/** The job's status, or null when it could not be read. */
export async function fetchJobStatus(jobId: string, f: Fetch = fetch): Promise<string | null> {
  const r = await call(f, `/api/jobs/${encodeURIComponent(jobId)}`, { method: 'GET' }, (b) => {
    const s = (b as { job?: { status?: unknown } } | null)?.job?.status;
    return typeof s === 'string' ? s : null;
  });
  return r.ok ? r.body : null;
}

export type IssuedPack = { issueId: string; notified: number };

/** EZD-1421 (S22 Issue field pack): POST /api/projects/[id]/field-pack/issue. EZD-1411 (Q-0209): sent only after the
 * responsibility box is ticked, with { acknowledged: true }. */
export function issueFieldPack(projectId: string, f: Fetch = fetch) {
  return call(
    f,
    `/api/projects/${encodeURIComponent(projectId)}/field-pack/issue`,
    { method: 'POST', body: JSON.stringify({ acknowledged: true }) },
    (b) => {
      const o = b as { issueId?: unknown; notified?: unknown } | null;
      return typeof o?.issueId === 'string' && typeof o.notified === 'number'
        ? { issueId: o.issueId, notified: o.notified }
        : null;
    },
  );
}

/** The field pack's address on the phone, the link the crew's email carries (S22 "Copy link"). */
export const fieldPackPath = (projectId: string) =>
  `/projects/${encodeURIComponent(projectId)}/field`;
