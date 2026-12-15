// EZD-1409, EZD-2025 (S17 Task row: checkbox, add photo, edit text; "Queued offline"), moved here unchanged from
// FieldPackScreen.tsx by EZD-1405 (11 Budgets download.field-pack): the Tasks tab's controls. They load with the tab
// (LazyPart.tsx); the screen keeps the state they change and hands it over as `TaskDeps`.
import type { Dispatch, SetStateAction } from 'react';
import type { useFieldSender, useOutboxActor } from '../components/outbox/OutboxDrain';
import { FIELD_PHOTO_MAX_BYTES, photoExtOf, type FieldAction } from '../lib/outbox/field-action';
import { createFieldQueue } from '../lib/outbox/field-queue';
import { localTaskPhotos, type LocalTaskPhoto } from './task-photos';
import type { CheckResult, PhotoResult, TaskActions } from './TasksPanel';
import type { TaskOverlay } from './tasks-view';

export type TaskDeps = {
  sync: NonNullable<ReturnType<typeof useFieldSender>['sync']>;
  actor: ReturnType<typeof useOutboxActor>;
  canCheck: boolean;
  canEdit: boolean;
  online: boolean;
  projectId: string;
  // Task id → this project's task check the office refused for good.
  refused: ReadonlyMap<string, FieldAction>;
  setRefused: Dispatch<SetStateAction<ReadonlyMap<string, FieldAction>>>;
  setChecked: Dispatch<SetStateAction<ReadonlyMap<string, number>>>;
  setPhotos: Dispatch<SetStateAction<ReadonlyMap<string, number>>>;
  setEdited: Dispatch<SetStateAction<TaskOverlay['edited']>>;
  // Reads the pack again, so the stored copy carries an edit.
  storePack: () => void;
};

export function taskActions(deps: TaskDeps): TaskActions {
  const { sync, actor, canCheck, canEdit, online, projectId, refused } = deps;
  const { setRefused, setChecked, setPhotos, setEdited, storePack } = deps;
  // Retry: the refused check goes back in the queue as it was, and is sent.
  const retry = async (taskId: string): Promise<CheckResult> => {
    const action = refused.get(taskId);
    if (action === undefined || actor === null) return 'failed';
    const queue = createFieldQueue(actor);
    try {
      await queue.requeue(action);
    } catch {
      return 'failed';
    } finally {
      queue.close();
    }
    setRefused((old) => {
      const next = new Map(old);
      next.delete(taskId);
      return next;
    });
    const at = Date.now();
    setChecked((old) => new Map(old).set(taskId, at));
    void sync.drain();
    return 'ok';
  };
  return {
    canCheck,
    canEdit,
    online,
    refused: new Set(refused.keys()),
    async check(taskId): Promise<CheckResult> {
      // A box ticked again after a refusal sends the refused check again, as Retry does (no second check).
      if (refused.has(taskId)) return retry(taskId);
      // Ticked only once the check is stored on the phone (storage full or private mode: not ticked).
      try {
        await sync.add({ projectId, kind: 'task_check', ops: { taskId, done: true } });
      } catch {
        return 'failed';
      }
      const at = Date.now();
      setChecked((old) => (old.has(taskId) ? old : new Map(old).set(taskId, at)));
      return 'ok';
    },
    retry,
    async addPhoto(taskId, file): Promise<PhotoResult> {
      const ext = photoExtOf(file.type);
      if (ext === null) return 'type';
      if (file.size > FIELD_PHOTO_MAX_BYTES) return 'size';
      try {
        await sync.add({ projectId, kind: 'task_photo', ops: { taskId }, photo: { blob: file, ext } });
      } catch {
        return 'failed';
      }
      setPhotos((old) => new Map(old).set(taskId, (old.get(taskId) ?? 0) + 1));
      return 'ok';
    },
    // EZD-2116 (AC-EZD-2116-2): this phone's task photos not yet sent, read from the queue.
    async queuedPhotos(taskId): Promise<LocalTaskPhoto[]> {
      if (actor === null) return [];
      const queue = createFieldQueue(actor);
      try {
        return localTaskPhotos(await queue.list(), projectId, taskId);
      } finally {
        queue.close();
      }
    },
        async edit(taskId, text) {
      try {
        const res = await fetch(
          `/api/projects/${encodeURIComponent(projectId)}/field-tasks/${encodeURIComponent(taskId)}`,
          {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'same-origin',
            body: JSON.stringify({ text }),
          },
        );
        if (!res.ok) return false;
        const body = (await res.json()) as { textEn: string; textEs: string | null };
        setEdited((old) => new Map(old).set(taskId, { textEn: body.textEn, textEs: body.textEs }));
        storePack();
        return true;
      } catch {
        return false;
      }
    },
  };
}
