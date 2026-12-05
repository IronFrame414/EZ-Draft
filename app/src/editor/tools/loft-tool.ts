// EZD-647 (Q-0789; phase-57 EZD-647 "Loft (rectangle by drag inside a room, stored as its polygon)"; AC-EZD-647-3;
// vault/build/assumptions/EZD-644.md Settled "Footprints of lofts, pools and spas"; vault/build/assumptions/EZD-647.md
// Open "Loft inside a room"): the object the Fixtures tool's loft drag places. Pure: no React, no DOM.
//
// The drag is the pool's (pool-tool.ts reducePool): a press, drag and lift, or two clicks, give two corners. The loft
// is the rectangle between them, stored as its four corners, over the room of the open floor that holds the
// rectangle's middle; that room's id is stored. Off every room it places nothing and says so.
import {
  CURRENT_SCHEMA_VERSION,
  parseStoredObject,
  pointInRing,
  type LoftData,
  type ModelObject,
  type ObjectStatus,
  type Point,
} from '@ezdraft/geometry';
import type { MessageKey } from '../../server/messages/catalog';
import type { Change } from '../model/patches';
import { idKey } from '../shared/ids';
import { poolBoundary } from './pool-tool';

/** A new loft's values: 7 ft clear above and below (R3-146 check text), reached by a stair, not a sleeping loft. */
export const LOFT_DEFAULTS: Omit<LoftData['attributes'], 'roomId'> = {
  clearHeightAbove: 84,
  clearHeightBelow: 84,
  access: 'stair',
  sleepingLoft: false,
};

/** The id of the room of floor `level` that holds `p`, or null. */
export function roomAt(objects: readonly ModelObject[], level: string, p: Point): string | null {
  for (const o of objects)
    if (
      o.type === 'room' &&
      idKey(o.data.level) === idKey(level) &&
      pointInRing(p, o.data.geometry.boundary)
    )
      return o.id;
  return null;
}

/** The change that places a loft on the rectangle between two corners, or why it places nothing. */
export function placeLoft(
  a: Point,
  b: Point,
  ctx: {
    level: string;
    objects: readonly ModelObject[];
    newId: () => string;
    status: ObjectStatus;
  },
): { ok: true; change: Change } | { ok: false; messageKey: MessageKey | null } {
  const boundary = poolBoundary(a, b);
  if (boundary === null) return { ok: false, messageKey: null };
  const middle = {
    x: (boundary[0]!.x + boundary[2]!.x) / 2,
    y: (boundary[0]!.y + boundary[2]!.y) / 2,
  };
  const roomId = roomAt(ctx.objects, ctx.level, middle);
  if (roomId === null) return { ok: false, messageKey: 'office.fixtures.loft_outside_room' };
  const id = ctx.newId();
  const parsed = parseStoredObject({
    id,
    type: 'loft',
    schema_version: CURRENT_SCHEMA_VERSION,
    data: {
      geometry: { boundary },
      status: ctx.status,
      level: ctx.level,
      attributes: { roomId, ...LOFT_DEFAULTS },
    },
  });
  if (!parsed.ok) return { ok: false, messageKey: null };
  return {
    ok: true,
    change: {
      id,
      value: {
        type: 'loft',
        schemaVersion: CURRENT_SCHEMA_VERSION,
        data: parsed.object.data as unknown as Record<string, unknown>,
      },
    },
  };
}
