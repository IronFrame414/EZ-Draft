// EZD-2178 (S04 Controls "Tab: Saved | Left panel | Lists saved groups / runs from the company library; drag to place a
// copy | Copy is independent of the library version", "Right-click box | Canvas | Context menu: Swap box, Duplicate,
// Delete, Save as group"; audit 2026-12-17 N5; AC-EZD-2178-1; vault/build/assumptions/EZD-2178.md): cabinet saved
// groups. A group is stored through the company's saved-groups library (EZD-233, /api/saved-groups) as the saved
// members and a copy of their run listing only them, so each member keeps its row and order. Placing a group puts
// copies with new ids into the open run where it is let go (or into a new run on the wall it is let go by), as one
// edit. No React, no DOM.
import {
  CURRENT_SCHEMA_VERSION,
  cabinetRowOf,
  insertAtInCabinetRow,
  isCabinetRunMember,
  parseStoredObject,
  type CabinetRow,
  type CabinetRun,
  type CabinetRunMember,
  type ModelObject,
} from '@ezdraft/geometry';
import type { SavedGroupPayload } from '../../editor/edit/arrange-changes';
import { cabinetInsertIndex, type CabinetView } from '../../editor/cabinets/cabinet-view';
import { LIBRARY_DRAG_TYPE, readLibraryDrag, type LibraryDrag } from '../../editor/cabinets/cabinet-library';
import type { Change } from '../../editor/model/patches';
import { idKey } from '../../editor/shared/ids';
import { createValueStore } from '../../editor/shared/value-store';

export type CabinetGroupEntry = { id: string; name: string; data: SavedGroupPayload };

// A saved group dragged from the Saved tab carries its objects (the panel and the drawing are apart in the page).
export const CABINET_GROUP_DRAG_TYPE = 'application/x-ezdraft-cabinet-group';
export type CabinetGroupDrag = { kind: 'group'; payload: SavedGroupPayload };
// What the drawing takes from the library: a row or trim (EZD-403) or a saved group.
export type CabinetDrag = LibraryDrag | CabinetGroupDrag;
export const CABINET_DRAG_TYPES: readonly string[] = [LIBRARY_DRAG_TYPE, CABINET_GROUP_DRAG_TYPE];

const ROWS: readonly CabinetRow[] = ['base', 'upper'];

const item = (o: ModelObject) => ({
  id: o.id,
  type: o.type,
  schemaVersion: CURRENT_SCHEMA_VERSION,
  data: o.data as unknown as Record<string, unknown>,
});
const change = (o: ModelObject): Change => {
  const { id, ...value } = item(o);
  return { id, value };
};

// What Save as group stores for the run's members among `ids`: each member as it is, then the run listing only those
// members, each in its row and in run order. Null when none of `ids` is in the run.
export function cabinetGroupPayload(
  view: CabinetView,
  objects: readonly ModelObject[],
  ids: readonly string[],
): SavedGroupPayload | null {
  const want = new Set(ids.map(idKey));
  const byId = new Map(objects.filter(isCabinetRunMember).map((o) => [idKey(o.id), o]));
  const kept: Record<CabinetRow, string[]> = { base: [], upper: [] };
  const members: CabinetRunMember[] = [];
  for (const row of ROWS) {
    for (const id of view.run.data.attributes[row]) {
      const m = want.has(idKey(id)) ? byId.get(idKey(id)) : undefined;
      if (m === undefined) continue;
      kept[row].push(m.id);
      members.push(m);
    }
  }
  if (members.length === 0) return null;
  const run: CabinetRun = {
    ...view.run,
    data: { ...view.run.data, attributes: { ...view.run.data.attributes, ...kept } },
  };
  return { items: [...members.map(item), item(run)] };
}

// The group's members by row, in order, read as the model reads them. A member its run does not list goes to the
// upper row when it is a wall box and to the base row otherwise.
export function cabinetGroupRows(payload: SavedGroupPayload): Record<CabinetRow, CabinetRunMember[]> {
  const members: CabinetRunMember[] = [];
  let run: CabinetRun | null = null;
  for (const i of payload.items) {
    const r = parseStoredObject({ id: i.id, type: i.type, schema_version: i.schemaVersion, data: i.data });
    if (!r.ok) continue;
    if (r.object.type === 'cabinet_run') run ??= r.object;
    else if (isCabinetRunMember(r.object)) members.push(r.object);
  }
  const rows: Record<CabinetRow, CabinetRunMember[]> = { base: [], upper: [] };
  const byId = new Map(members.map((m) => [idKey(m.id), m]));
  const listed = new Set<string>();
  if (run !== null) {
    for (const row of ROWS) {
      for (const id of run.data.attributes[row]) {
        const m = byId.get(idKey(id));
        if (m === undefined || listed.has(idKey(id))) continue;
        listed.add(idKey(id));
        rows[row].push(m);
      }
    }
  }
  for (const m of members) {
    if (listed.has(idKey(m.id))) continue;
    const upper = m.type === 'cabinet_box' && m.data.attributes.boxType === 'wall';
    rows[upper ? 'upper' : 'base'].push(m);
  }
  return rows;
}

// How much wall a group takes: its longer row.
export function cabinetGroupWidth(payload: SavedGroupPayload): number {
  const rows = cabinetGroupRows(payload);
  const total = (row: CabinetRow) => rows[row].reduce((s, m) => s + m.data.attributes.width, 0);
  return Math.max(total('base'), total('upper'));
}

// A copy of the group let go at `x` inches along the open run: each row's members, in order, from that row's drop
// place, with new ids, status New, on the run's floor. One edit (one undo step); `ids` are the copies. Nothing when the group has
// no member or the run cannot take them all (its most members): a group is placed whole or not at all.
export function cabinetGroupPlaceChanges(
  view: CabinetView,
  payload: SavedGroupPayload,
  x: number,
  newId: () => string,
): { changes: Change[]; ids: string[] } {
  const none = { changes: [], ids: [] };
  const rows = cabinetGroupRows(payload);
  let run: CabinetRun = view.run;
  const changes: Change[] = [];
  const ids: string[] = [];
  for (const row of ROWS) {
    let at = cabinetInsertIndex(view, row, x);
    for (const m of rows[row]) {
      const id = newId();
      const next = cabinetRowOf(run, id) === null ? insertAtInCabinetRow(run, row, at, id) : null;
      if (next === null) return none;
      run = next;
      at += 1;
      // Status New, as a library row places (vault/build/assumptions/EZD-2178.md).
      const data = { ...m.data, level: view.run.data.level, status: 'new' };
      changes.push(change({ ...m, id, data } as ModelObject));
      ids.push(id);
    }
  }
  if (ids.length === 0) return none;
  return { changes: [...changes, change(run)], ids };
}

// The drag the drawing was given: a saved group, or a library row or trim; null for anything else.
export function readCabinetDrag(data: Pick<DataTransfer, 'getData' | 'types'>): CabinetDrag | null {
  if (data.types.includes(CABINET_GROUP_DRAG_TYPE)) {
    try {
      const v = JSON.parse(data.getData(CABINET_GROUP_DRAG_TYPE)) as { items?: unknown };
      if (!Array.isArray(v.items)) return null;
      const payload = { items: v.items as SavedGroupPayload['items'] };
      const rows = cabinetGroupRows(payload);
      return rows.base.length + rows.upper.length > 0 ? { kind: 'group', payload } : null;
    } catch {
      return null;
    }
  }
  return readLibraryDrag(data.getData(LIBRARY_DRAG_TYPE));
}

export const isCabinetDragOver = (types: readonly string[]): boolean =>
  CABINET_DRAG_TYPES.some((t) => types.includes(t));

// The Cabinet library's groups (GET /api/saved-groups?library=cabinets: Edit model).
export async function fetchCabinetGroups(): Promise<CabinetGroupEntry[]> {
  const res = await fetch('/api/saved-groups?library=cabinets', { cache: 'no-store' });
  if (!res.ok) throw new Error(`saved_groups_${res.status}`);
  const body = (await res.json()) as { groups: CabinetGroupEntry[] };
  return body.groups;
}

// Counts saves made on the run screen, so the Saved tab reads the library again after one.
export const cabinetGroupSaves = createValueStore(0);
