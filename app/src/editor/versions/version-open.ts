// EZD-122, EZD-139 (S20 "Version row: opens the version read-only on the canvas"): what opening a version does to the
// canvas, moved out of version-view.ts by EZD-2227 (CLAUDE.md rule 11) so it loads with the version compare
// (lazy/versions), which the version view already fetches beside the version it opens.
import type { ObjectValue } from '../../lib/outbox/model-api';
import { createModelStore, type ModelState, type ModelStore } from '../model/model-store';
import type { RoutedStore } from '../model/routed-store';

// A model store that takes no edits: every edit path answers no changed ids.
export function readOnlyStore(objects: Map<string, ObjectValue>, base: ModelState): ModelStore {
  const inner = createModelStore({ objects, numberHighs: base.numberHighs });
  return {
    ...inner,
    setState: () => {},
    applyEdit: () => [],
    undo: () => [],
    redo: () => [],
    applySavedNumbers: () => [],
    applyRemote: () => [],
  };
}

// The ids whose value differs between two object maps.
export function changedIds(a: ModelState['objects'], b: ModelState['objects']): string[] {
  const out: string[] = [];
  for (const [id, v] of a) if (b.get(id) !== v) out.push(id);
  for (const id of b.keys()) if (!a.has(id)) out.push(id);
  return out;
}

/** The version's objects as the model store holds them. */
export function versionObjects(
  list: readonly { id: string; type: ObjectValue['type']; schemaVersion: ObjectValue['schemaVersion']; data: ObjectValue['data'] }[],
): Map<string, ObjectValue> {
  const objects = new Map<string, ObjectValue>();
  for (const obj of list) objects.set(obj.id, { type: obj.type, schemaVersion: obj.schemaVersion, data: obj.data });
  return objects;
}

/** Points the routed store at `target` (the working copy when null), telling its listeners every changed id once. */
export function routeVersion(
  o: { routed: RoutedStore; base: ModelStore; reset: () => void },
  target: ModelStore | null,
): void {
  const from = o.routed.getState().objects;
  const to = (target ?? o.base).getState();
  o.reset();
  o.routed.route(target, { ...to, lastChangedIds: changedIds(from, to.objects) });
}
