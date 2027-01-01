// EZD-3132 (2.5D build spec "Selections and materials > Wall zones": "A wall face splits horizontally into bands, such
// as wainscot to 36", tile to 48" and paint above"; "Placement behavior": elevation drags move "in 1" steps"; ticket
// spec_ref; AC-EZD-3132-1 to -3; vault/build/assumptions/EZD-3132.md): the band edits of one wall face, each one
// change on the wall (so one undo step when applied alone). Bands are the wall's `attributes.faces[side]` (EZD-3122,
// schema/wall.ts): tops rising from the floor, the last band with no top. A band line is the top of a band that has one.
//   - Add band: a typed top in feet and inches (parseLength) strictly between the floor and the wall's top, not on a
//     line already there. It splits the zone it falls in: a new band from the zone's bottom to the typed top takes the
//     zone's selection, and the zone keeps its id (so its slot and approvals) above the line. A face with no bands gets
//     two empty bands: its old finish (finishItemId) is not a selection.
//   - Move: a line's top, in whole inches, held 1" above the line (or floor) below and 1" below the line (or wall top)
//     above.
//   - Delete: the band under the line is removed, so the zone above runs down to the next line (or floor) with its own
//     selection. The last band of a face is removed with its line gone only through its neighbour: a lone band has no
//     line.
// Pure; model inches.
import { parseLength } from '@ezdraft/geometry';
import type { MessageKey } from '../../server/messages/catalog';
import type { ObjectValue } from '../../lib/outbox/model-api';
import type { Change, Objects } from '../model/patches';
import { idKey } from '../shared/ids';

export type WallFace = 'left' | 'right';
type Band = { id: string; top: number | null; selectionId: string | null };
type Attrs = Record<string, unknown>;

/** The drag and keyboard step of a band line, and how near it may come to its neighbours, inches. */
export const BAND_STEP_IN = 1;

/** One band line of a face: the band whose top it is, its height, and the lowest and highest it may move to. */
export type BandLine = { bandId: string; top: number; min: number; max: number };

export type BandEdit = { ok: true; change: Change; bandId: string } | { ok: false; message: MessageKey };

function findWall(objects: Objects, wallId: string): { id: string; value: ObjectValue } | null {
  const key = idKey(wallId);
  for (const [k, v] of objects) if (v.type === 'wall' && idKey(k) === key) return { id: k, value: v };
  return null;
}

const attrsOf = (v: ObjectValue): Attrs =>
  typeof v.data.attributes === 'object' && v.data.attributes !== null ? (v.data.attributes as Attrs) : {};

function bandsOf(attrs: Attrs, side: WallFace): Band[] {
  const faces = attrs.faces as Partial<Record<WallFace, Band[]>> | undefined;
  return faces?.[side] ?? [];
}

const heightOf = (attrs: Attrs): number => (typeof attrs.height === 'number' ? attrs.height : 0);

function withBands(wall: { id: string; value: ObjectValue }, side: WallFace, bands: Band[]): Change {
  const attrs = attrsOf(wall.value);
  const faces = attrs.faces as Partial<Record<WallFace, Band[]>> | undefined;
  const next = { left: faces?.left ?? [], right: faces?.right ?? [], [side]: bands };
  return {
    id: wall.id,
    value: { ...wall.value, data: { ...wall.value.data, attributes: { ...attrs, faces: next } } },
  };
}

/** The band lines of the `side` face of wall `wallId`, from the floor up; [] when it has none or is not a wall. */
export function bandLines(objects: Objects, wallId: string, side: WallFace): BandLine[] {
  const wall = findWall(objects, wallId);
  if (wall === null) return [];
  const attrs = attrsOf(wall.value);
  const bands = bandsOf(attrs, side);
  const height = heightOf(attrs);
  const out: BandLine[] = [];
  bands.forEach((b, i) => {
    if (b.top === null) return;
    const below = i === 0 ? 0 : (bands[i - 1]!.top ?? 0);
    const above = bands[i + 1]?.top ?? height;
    out.push({ bandId: b.id, top: b.top, min: below + BAND_STEP_IN, max: above - BAND_STEP_IN });
  });
  return out;
}

/** Add band: the change that splits the zone `text` (feet and inches) falls in, or the refusal's message. */
export function addBand(
  objects: Objects,
  wallId: string,
  side: WallFace,
  text: string,
  newId: () => string,
): BandEdit {
  const wall = findWall(objects, wallId);
  if (wall === null) return { ok: false, message: 'office.elevation_view.zones.gone' };
  const parsed = parseLength(text, 'other');
  if (!parsed.ok) return { ok: false, message: 'office.elevation_view.zones.height_format' };
  const top = parsed.inches;
  const attrs = attrsOf(wall.value);
  const height = heightOf(attrs);
  if (!(top > 0 && top < height)) return { ok: false, message: 'office.elevation_view.zones.height_range' };
  const bands = bandsOf(attrs, side);
  if (bands.some((b) => b.top === top)) return { ok: false, message: 'office.elevation_view.zones.height_taken' };
  const id = newId();
  if (bands.length === 0) {
    const next: Band[] = [
      { id, top, selectionId: null },
      { id: newId(), top: null, selectionId: null },
    ];
    return { ok: true, change: withBands(wall, side, next), bandId: id };
  }
  // The band the top falls in: the first whose top is above it (the last band has none).
  const at = bands.findIndex((b) => b.top === null || b.top > top);
  const split = bands[at]!;
  const next = [...bands.slice(0, at), { id, top, selectionId: split.selectionId }, ...bands.slice(at)];
  return { ok: true, change: withBands(wall, side, next), bandId: id };
}

/** `top` rounded to whole inches and held inside the line's room (BandLine min and max). */
export function clampBandTop(line: Pick<BandLine, 'min' | 'max'>, top: number): number {
  const whole = Math.round(top / BAND_STEP_IN) * BAND_STEP_IN;
  return Math.min(line.max, Math.max(line.min, whole));
}

/** Move: the change that puts the line of band `bandId` at `top` (rounded and held), or null when nothing changes. */
export function moveBand(
  objects: Objects,
  wallId: string,
  side: WallFace,
  bandId: string,
  top: number,
): Change | null {
  const wall = findWall(objects, wallId);
  if (wall === null || !Number.isFinite(top)) return null;
  const line = bandLines(objects, wallId, side).find((l) => l.bandId === bandId);
  if (line === undefined || line.max < line.min) return null;
  const to = clampBandTop(line, top);
  if (to === line.top) return null;
  const bands = bandsOf(attrsOf(wall.value), side).map((b) => (b.id === bandId ? { ...b, top: to } : b));
  return withBands(wall, side, bands);
}

/**
 * Delete: the change that removes the line of band `bandId` (the band under it goes, the zone above runs down with its
 * own selection), or null when there is no such line. Removing the last line leaves the face one band.
 */
export function deleteBand(objects: Objects, wallId: string, side: WallFace, bandId: string): Change | null {
  const wall = findWall(objects, wallId);
  if (wall === null) return null;
  const bands = bandsOf(attrsOf(wall.value), side);
  const band = bands.find((b) => b.id === bandId);
  if (band === undefined || band.top === null) return null;
  return withBands(
    wall,
    side,
    bands.filter((b) => b.id !== bandId),
  );
}

/** The Material section slot of a band (object-slots.ts keys). */
export const bandSlotKey = (side: WallFace, bandId: string): string => `faces.${side}.${bandId}`;
/** The Material section slot of an area zone. */
export const areaSlotKey = (side: WallFace, areaId: string): string => `faceAreas.${side}.${areaId}`;
