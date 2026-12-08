// EZD-1409 (S17 Tab: Tasks "Task list grouped by trade phase (demo → rough-in → inspection → drywall → finish); badge
// = open tasks"; Task row; Data shown "field_task: text in the user's language (text_en / text_es), status, photos";
// Room chips "selects the room page"; vault/build/assumptions/EZD-1409.md): the Tasks tab's pure rules. The pack's
// tasks, with what this phone did since the pack was read laid over them (a check or photo queued or sent, a saved
// edit), filtered to the selected room and grouped by phase in phase order.
import type { FieldPackTask } from './types';

// What this phone did to the pack's tasks since it was read.
export type TaskOverlay = {
  // Task id → when it was checked (ms), by this user.
  checked: ReadonlyMap<string, number>;
  // Task id → photos added on this phone.
  photos: ReadonlyMap<string, number>;
  // Task id → the saved text.
  edited: ReadonlyMap<string, { textEn: string; textEs: string | null }>;
  // The signed-in user's name, shown as who checked a task checked here.
  me: string | null;
};

export const NO_OVERLAY: TaskOverlay = {
  checked: new Map(),
  photos: new Map(),
  edited: new Map(),
  me: null,
};

export function overlayTasks(tasks: readonly FieldPackTask[], o: TaskOverlay): FieldPackTask[] {
  return tasks.map((t) => {
    const at = o.checked.get(t.id);
    const edit = o.edited.get(t.id);
    return {
      ...t,
      ...(edit ? { textEn: edit.textEn, textEs: edit.textEs } : {}),
      done: t.done ?? (at === undefined ? null : { by: o.me, at: new Date(at).toISOString() }),
      photos: t.photos + (o.photos.get(t.id) ?? 0),
    };
  });
}

// EZD-2025 (AC-EZD-2025-3): the checks shown ticked: a check the office refused for good shows unticked.
export function shownChecks(
  checked: ReadonlyMap<string, number>,
  refused: ReadonlySet<string>,
): ReadonlyMap<string, number> {
  if (refused.size === 0) return checked;
  return new Map([...checked].filter(([task]) => !refused.has(task)));
}

export function openCount(tasks: readonly FieldPackTask[]): number {
  return tasks.filter((t) => t.done === null).length;
}
