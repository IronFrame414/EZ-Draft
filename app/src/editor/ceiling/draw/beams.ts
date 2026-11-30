// EZD-505 (S05 Controls "Beam"; S05 Validation "Level beams in a vault must sit below the ridge and at or above the
// wall plate; warn otherwise"; Q-0630 "The whole object turns error red"; AC-EZD-505-1): each beam set on a shown
// room draws its beams' outlines in its status colour, or all in error red while the set has a warning. Moved from
// rcp-list.ts (EZD-1917).
import {
  beamOutlines,
  beamSetWarnings,
  type DrawingItem,
  type DrawingLayer,
  type ModelObject,
} from '@ezdraft/geometry';
import { levelModelObjects } from '../../inspector/inspector-edits';
import type { Objects } from '../../model/patches';
import { STATUS_LAYER } from './parts/shared';
import type { CeilingDrawer } from './types';

/** The beam sets on the shown rooms: each beam's outline, on the flagged layer while the set warns. */
export function beamItems(
  objects: Objects,
  level: string,
  rooms: ReadonlySet<string>,
): DrawingItem[] {
  let hasBeams = false;
  for (const [, v] of objects) if (v.type === 'beam') hasBeams = true;
  if (!hasBeams) return [];
  const all = levelModelObjects(objects, level);
  const roomById = new Map<string, Extract<ModelObject, { type: 'room' }>>();
  for (const o of all) if (o.type === 'room') roomById.set(o.id.toLowerCase(), o);
  const items: DrawingItem[] = [];
  for (const o of all) {
    if (o.type !== 'beam') continue;
    const roomKey = o.data.geometry.roomId.toLowerCase();
    const room = roomById.get(roomKey);
    if (room === undefined || !rooms.has(roomKey)) continue;
    const layer: DrawingLayer =
      beamSetWarnings(o.data, all).length > 0 ? 'flagged' : (STATUS_LAYER[o.data.status] ?? 'new');
    for (const outline of beamOutlines(o.data, room.data))
      outline.forEach((from, i) =>
        items.push({
          kind: 'line',
          role: 'beyond',
          layer,
          objectId: o.id,
          from,
          to: outline[(i + 1) % outline.length]!,
        }),
      );
  }
  return items;
}

export const drawer: CeilingDrawer = {
  id: 'beams',
  order: 200,
  draw: ({ objects, level, rooms }) => beamItems(objects, level, rooms),
};
