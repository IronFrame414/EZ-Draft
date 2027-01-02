// EZD-3024 (2.5D build spec "Input and editing > Editing": "Deleting a wall deletes the openings, cabinets and devices
// it hosts; the user is warned with the count first"; AC-EZD-3024-1 to -4): the Delete of selected walls that host
// anything, loaded by edit-controller.ts only then (11 Budgets: this code stays out of the editor's first download).
// When the walls host items the confirm dialog states their count first; Cancel leaves the model as it is. The delete
// is worked out again from the model after the answer, since it may have changed while the question was open.
import type { ObjectStatus } from '@ezdraft/geometry';
import { createdItemIds } from '@ezdraft/geometry/appliance-items';
import type { Change, Objects } from '../model/patches';
import { deleteChanges } from './edit-changes';
import type { EditDeps } from './edit-controller';
import { wallCascade } from './wall-hosted';
import { sameIds } from '../shared/ids';

// The selected ids Delete removes itself: those `base` (deleteChanges' output) deletes.
function targetsOf(base: readonly Change[], ids: readonly string[]): string[] {
  const gone = new Set(base.filter((c) => c.value === null).map((c) => c.id.toLowerCase()));
  return ids.filter((id) => gone.has(id.toLowerCase()));
}

/**
 * The objects Delete removes with the selected walls without their being chosen (0 when none). EZD-3038b: with
 * `status` new an existing wall is marked demo, not removed, so what it hosts stays and is not counted.
 */
export function deleteHosted(
  objects: Objects,
  level: string,
  ids: readonly string[],
  status: ObjectStatus = 'existing',
): number {
  // The new ids are not kept: only which selected ids go matters here.
  const base = deleteChanges(objects, level, ids, () => crypto.randomUUID(), status);
  return base.length === 0 ? 0 : wallCascade(objects, level, targetsOf(base, ids)).hosted.length;
}

// EZD-3059: whether deleting `ids` leaves a peninsula without its attached wall.
function detachesPeninsula(
  objects: Objects,
  level: string,
  ids: readonly string[],
  status: ObjectStatus,
): boolean {
  const base = deleteChanges(objects, level, ids, () => crypto.randomUUID(), status);
  return base.length > 0 && wallCascade(objects, level, targetsOf(base, ids)).detached.length > 0;
}

/**
 * Delete's changes with the selected walls' hosted items in the same change set, so one undo brings them back: the
 * hosted items are removed (not re-hosted or flagged, as deleteChanges leaves the openings of a wall it deletes) and
 * the cabinet runs that lose boxes keep the rest.
 */
export function wallDeleteChanges(
  objects: Objects,
  level: string,
  ids: readonly string[],
  newId: () => string,
  status: ObjectStatus = 'existing',
): Change[] {
  const base = deleteChanges(objects, level, ids, newId, status);
  if (base.length === 0) return base;
  const cascade = wallCascade(objects, level, targetsOf(base, ids));
  // EZD-3059: a peninsula against a deleted wall is kept and cleared of it, even when the wall hosts nothing.
  // A detached run's change already drops the members that go, so it stands in for any change Delete made to it.
  const freed = new Set(cascade.detached.map((c) => c.id.toLowerCase()));
  if (cascade.hosted.length === 0)
    return [...base.filter((c) => !freed.has(c.id.toLowerCase())), ...cascade.detached];
  const gone = new Set(cascade.hosted.map((id) => id.toLowerCase()));
  // EZD-2241 (AC-EZD-2241-3): a hosted appliance space takes the items its placing created (its circuit, supply and
  // drain) with it.
  const inBase = new Set(base.filter((c) => c.value === null).map((c) => c.id.toLowerCase()));
  const created = createdItemIds(objects, cascade.hosted).filter(
    (id) => !gone.has(id.toLowerCase()) && !inBase.has(id.toLowerCase()),
  );
  return [
    ...base.filter((c) => !gone.has(c.id.toLowerCase()) && !freed.has(c.id.toLowerCase())),
    ...cascade.hosted.map((id): Change => ({ id, value: null })),
    ...created.map((id): Change => ({ id, value: null })),
    ...cascade.runs,
    ...cascade.detached,
  ];
}

// One delete at a time per editor while its question is open.
const asking = new WeakSet<object>();

/**
 * The edit controller's Delete of `ids`: false when the selected walls host nothing (the controller deletes as before);
 * otherwise this takes the Delete, asks with the count first (Cancel leaves the model as it is) and `run` makes the
 * change one command.
 */
export function deleteWalls(
  ids: readonly string[],
  deps: EditDeps,
  levelOf: (objects: Objects) => string | null,
  run: (command: () => void) => void,
): boolean {
  const { store, selection } = deps;
  // The controller's own defaults (edit-controller.ts newId, newStatus).
  const newId = deps.newId ?? (() => crypto.randomUUID());
  const newStatus = deps.newStatus ?? (() => 'existing' as const);
  const read = () => {
    const objects = store.getState().objects;
    const level = levelOf(objects);
    return level === null ? null : { objects, level };
  };
  const first = read();
  if (first === null) return false;
  const count = deleteHosted(first.objects, first.level, ids, newStatus());
  // EZD-3059: walls that host nothing but have a peninsula against them are deleted here without the question
  // (nothing beyond the walls goes), so the peninsula's attached wall is cleared in the same edit.
  if (count === 0) {
    if (!detachesPeninsula(first.objects, first.level, ids, newStatus())) return false;
    run(() => {
      const now = read();
      if (now === null) return;
      const changes = wallDeleteChanges(now.objects, now.level, ids, newId, newStatus());
      if (changes.length === 0) return;
      // EZD-2226: a selection made since the press (a Delete that waited for this module) stays. Read before the edit:
      // the selection drops the ids it removes at once.
      const same = sameIds(selection.getUi().ids, ids);
      store.applyEdit(changes);
      if (same) selection.clear();
    });
    return true;
  }
  // A second Delete while the question is open does nothing.
  if (asking.has(deps)) return true;
  const go = () =>
    run(() => {
      const now = read();
      if (now === null) return;
      const changes = wallDeleteChanges(now.objects, now.level, ids, newId, newStatus());
      if (changes.length === 0) return;
      // EZD-2226: a selection made since the press (a Delete that waited for this module) stays. Read before the edit:
      // the selection drops the ids it removes at once.
      const same = sameIds(selection.getUi().ids, ids);
      store.applyEdit(changes);
      if (same) selection.clear();
    });
  if (deps.confirm === undefined) {
    go();
    return true;
  }
  asking.add(deps);
  deps
    .confirm({
      title: 'office.selection.delete_hosted_title',
      message: 'office.selection.delete_hosted_message',
      params: { count },
      confirmLabel: 'office.selection.delete',
      tone: 'danger',
    })
    .then(
      (choice) => {
        asking.delete(deps);
        if (choice === 'confirm') go();
      },
      () => asking.delete(deps),
    );
  return true;
}
