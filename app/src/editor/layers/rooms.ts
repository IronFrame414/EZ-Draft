// EZD-218 (S03 Controls — left panel "Tab: Rooms", "Room row"; 03 Q-0664 "Rooms gain …"; AC-EZD-218-4): the rooms of
// the open floor as the left panel lists them, and one room field edit as one model change. No React.
import {
  formatAreaTenths,
  parseStoredObject,
  roomAreaTenthsSqFt,
  type CeilingType,
  type ObjectStatus,
  type RoomObject,
  type RoomType,
} from '@ezdraft/geometry';
import type { Objects } from '../model/patches';

export type RoomRow = {
  id: string;
  name: string;
  status: ObjectStatus;
  areaSqFt: number;
  // EZD-3026: the area as the list and inspector show it, one decimal (80.0, 1,234.5).
  areaText: string;
  roomType: RoomType | null;
  floorFinish: string;
  ceilingType: CeilingType | null;
};

export type RoomField = 'name' | 'roomType' | 'floorFinish' | 'ceilingType';

export function parsedRoom(id: string, objects: Objects): RoomObject | null {
  const v = objects.get(id);
  if (v === undefined || v.type !== 'room') return null;
  const r = parseStoredObject({ id, type: v.type, schema_version: v.schemaVersion, data: v.data });
  return r.ok && r.object.type === 'room' ? r.object : null;
}

// The open floor's rooms in stored order, each with its area in square feet to one decimal (halves up; EZD-3026).
export function roomRows(
  objects: Objects,
  floorId: string | null,
  area: (room: RoomObject) => number = (room) => roomAreaTenthsSqFt(room.data.geometry.boundary),
): RoomRow[] {
  if (floorId === null) return [];
  const floor = floorId.toLowerCase();
  const out: RoomRow[] = [];
  for (const id of objects.keys()) {
    const room = parsedRoom(id, objects);
    if (room === null || room.data.level.toLowerCase() !== floor) continue;
    const a = room.data.attributes;
    const sqFt = area(room);
    out.push({
      id: room.id,
      name: a.name,
      status: room.data.status,
      areaSqFt: sqFt,
      areaText: formatAreaTenths(sqFt),
      roomType: a.roomType,
      floorFinish: a.floorFinish,
      ceilingType: a.ceilingType,
    });
  }
  return out;
}

// EZD-2227 (CLAUDE.md rule 11): a room field's and its floor tile's changes are in room-edits.ts, which only the
// room fields (lazy/room-fields) import, so they stay out of the editor's first download; named here as before.
export {
  floorTileAddChange,
  floorTileChange,
  floorTileRow,
  roomAttributeChange,
  type FloorTileEdit,
  type FloorTileRow,
} from './room-edits';
