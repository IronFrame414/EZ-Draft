// EZD-703 (S13 Rail: Viewport "Add or edit a viewport; set scale per viewport"; 03b rule 3; S13 Permissions "Edit
// sheets (viewports ...): Edit model, plus edit lock"): the open set's viewports as the model holds them, and the
// model change one viewport edit makes. The set is the live sheet_set object of its kind (lowest id, as the server's
// set selector query reads it, app/src/server/sheets/sheets.ts); a set the model does not hold yet is the server's
// summary, and the first edit stores it as a new sheet_set object with the summary's fields.
// EZD-724: Dismiss on the "All dimensions typed" row writes the permit set the same way.
// EZD-704: so does placing or removing a note with the sheet rail.
import {
  CURRENT_SCHEMA_VERSION,
  parseStoredObject,
  type SheetAnnotation,
  type SheetSetData,
  type SheetSetKind,
} from '@ezdraft/geometry';
import type { Change, Objects } from '../../editor/model/patches';
import { defaultSheetSetData, type SheetFloor, type SheetSetSummary } from '../../lib/sheets/sheet-set';
import { changeViewports, sheetViewports, type SheetViewport, type ViewportChange } from '../../lib/sheets/viewport';
import { acknowledgeDimensions } from '../../lib/sheets/issue-checklist';
import { changeAnnotations, type AnnotationChange } from './sheet-annotations';
import { withoutRcpSheet } from '../../lib/sheets/rcp-sheet-removed';

export function liveSheetSet(objects: Objects, kind: SheetSetKind): { id: string; data: SheetSetData } | null {
  let hit: { id: string; data: SheetSetData } | null = null;
  for (const [id, v] of objects) {
    if (v.type !== 'sheet_set') continue;
    const r = parseStoredObject({ id, type: v.type, schema_version: v.schemaVersion, data: v.data });
    if (!r.ok || r.object.type !== 'sheet_set' || r.object.data.kind !== kind) continue;
    if (hit === null || id < hit.id) hit = { id, data: r.object.data };
  }
  return hit;
}

// The set's data: the live object's, else the summary's fields on the default set of its kind.
function setData(objects: Objects | null, set: SheetSetSummary): { id: string | null; data: SheetSetData } {
  const live = objects === null ? null : liveSheetSet(objects, set.kind);
  // EZD-3090a (AC-EZD-3090a-1): a set saved with the removed RCP sheet opens without it, so an edit saves it without.
  if (live !== null) return { id: live.id, data: withoutRcpSheet(live.data) };
  const data: SheetSetData = {
    ...defaultSheetSetData(set.kind),
    size: set.size,
    keyPlacement: set.keyPlacement,
    lastIssuedVersionId: set.lastIssuedVersionId,
  };
  if (set.viewports !== undefined && set.viewports !== null) data.viewports = set.viewports;
  if (set.viewportSheets !== undefined && set.viewportSheets !== null) data.viewportSheets = set.viewportSheets;
  return { id: set.id, data };
}

export function openSheetViewports(
  objects: Objects | null,
  set: SheetSetSummary,
  sheet: string,
  floors: readonly SheetFloor[] = [],
): SheetViewport[] {
  return sheetViewports(setData(objects, set).data, sheet, floors);
}

// The one-object change that makes `change` on `sheet`, or null when it names no viewport of the sheet.
export function viewportEditChange(
  objects: Objects,
  set: SheetSetSummary,
  sheet: string,
  change: ViewportChange,
  newId: () => string,
  floors: readonly SheetFloor[] = [],
  // EZD-3089: the sheet's viewports as shown, so a default written out keeps its fitted scale.
  shown: readonly Pick<SheetViewport, 'id' | 'kind' | 'scale'>[] = [],
): Change | null {
  const { id, data } = setData(objects, set);
  const changed = changeViewports(data, sheet, change, newId, floors, shown);
  if (changed === null) return null;
  return {
    id: id ?? newId(),
    value: { type: 'sheet_set', schemaVersion: CURRENT_SCHEMA_VERSION, data: { ...data, ...changed } },
  };
}

// EZD-724 (S13 Decision 3; AC-EZD-724-1): the one-object change Dismiss on "All dimensions typed" makes: the permit
// set (stored as a new object while it is the default) with the shown drawn-only dimensions acknowledged.
export function acknowledgeDimensionsChange(
  objects: Objects,
  set: SheetSetSummary,
  ids: readonly string[],
  newId: () => string,
): Change | null {
  if (set.kind !== 'permit' || ids.length === 0) return null;
  const { id, data } = setData(objects, set);
  return {
    id: id ?? newId(),
    value: {
      type: 'sheet_set',
      schemaVersion: CURRENT_SCHEMA_VERSION,
      data: acknowledgeDimensions(data, ids),
    },
  };
}

// EZD-704 (S13 Rail: Revision cloud, Keynote, Text, Callout; AC-EZD-704-1): the open set's notes, and the one-object
// change placing or removing one makes: the set (stored as a new object while it is the default) with its notes.
export function setAnnotations(objects: Objects | null, set: SheetSetSummary): SheetAnnotation[] {
  return setData(objects, set).data.annotations ?? [];
}

export function annotationEditChange(
  objects: Objects,
  set: SheetSetSummary,
  change: AnnotationChange,
  newId: () => string,
): Change | null {
  const { id, data } = setData(objects, set);
  const annotations = changeAnnotations(data, change);
  if (annotations === null) return null;
  return {
    id: id ?? newId(),
    value: { type: 'sheet_set', schemaVersion: CURRENT_SCHEMA_VERSION, data: { ...data, annotations } },
  };
}

// EZD-718 (Q-0200; vault/build/assumptions/EZD-718.md Settled rows "Clouds added or removed by hand", "Revision log
// rows"): the set's data as the model holds it, and the one-object change that writes `next` of it (stored as a new
// object while it is the default), or null when `next` gives null (nothing to change).
export function readSetData(objects: Objects | null, set: SheetSetSummary): SheetSetData {
  return setData(objects, set).data;
}

export function setDataChange(
  objects: Objects,
  set: SheetSetSummary,
  next: (data: SheetSetData) => SheetSetData | null,
  newId: () => string,
): Change | null {
  const { id, data } = setData(objects, set);
  const changed = next(data);
  if (changed === null) return null;
  return {
    id: id ?? newId(),
    value: { type: 'sheet_set', schemaVersion: CURRENT_SCHEMA_VERSION, data: changed },
  };
}
