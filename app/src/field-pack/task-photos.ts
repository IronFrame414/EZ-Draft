// EZD-2116 (S17 Task row; Data shown "field_task: ... photos"; States "Offline: tasks, photos ... queue as
// offline_change and sync on reconnect"; AC-EZD-2116-2 "the task row opens the same photos; photos still queued on
// that phone show from the device until they sync"): the pure parts of a task's photos on the phone. The photos shown
// are the task's synced ones (GET /api/projects/<id>/field-tasks/<task>/photos, oldest first), then this phone's
// task_photo actions the server list does not carry yet (a queued photo keeps its action id as its change id).
export type ServerTaskPhoto = { changeId: string; at: string; url: string };
export type LocalTaskPhoto = { changeId: string; photo: Blob };

export type TaskPhotoItem =
  // A synced photo: `thumb` is the listed signed link; `full` opens a fresh one.
  | { key: string; kind: 'server'; thumb: string; full: string }
  // A photo still on this phone.
  | { key: string; kind: 'local'; photo: Blob };

/** The task's photo route; with `open`, the route that redirects to a fresh signed link of that photo. */
export function taskPhotosPath(projectId: string, taskId: string, open?: string): string {
  const base = `/api/projects/${encodeURIComponent(projectId)}/field-tasks/${encodeURIComponent(taskId)}/photos`;
  return open === undefined ? base : `${base}?open=${encodeURIComponent(open)}`;
}

/** The synced photos, then this phone's that have not synced. */
export function taskPhotoItems(
  projectId: string,
  taskId: string,
  server: readonly ServerTaskPhoto[],
  local: readonly LocalTaskPhoto[],
): TaskPhotoItem[] {
  const synced = new Set(server.map((p) => p.changeId.toLowerCase()));
  return [
    ...server.map(
      (p): TaskPhotoItem => ({
        key: p.changeId,
        kind: 'server',
        thumb: p.url,
        full: taskPhotosPath(projectId, taskId, p.changeId),
      }),
    ),
    ...local
      .filter((p) => !synced.has(p.changeId.toLowerCase()))
      .map((p): TaskPhotoItem => ({ key: p.changeId, kind: 'local', photo: p.photo })),
  ];
}

/** This project's task_photo actions on the phone for one task, oldest first, with their photo. */
export function localTaskPhotos(
  actions: readonly { id: string; projectId: string; kind: string; ops: Record<string, unknown>; photo: { blob: Blob } | null }[],
  projectId: string,
  taskId: string,
): LocalTaskPhoto[] {
  const out: LocalTaskPhoto[] = [];
  for (const a of actions) {
    if (a.kind !== 'task_photo' || a.projectId !== projectId || a.photo === null) continue;
    if (typeof a.ops.taskId !== 'string' || a.ops.taskId.toLowerCase() !== taskId.toLowerCase()) continue;
    out.push({ changeId: a.id, photo: a.photo.blob });
  }
  return out;
}
