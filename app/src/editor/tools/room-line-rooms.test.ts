// EZD-3026 (AC-EZD-3026-3, -4; 2.5D build spec "Rooms and areas": "Open plans: a room boundary can be closed with a
// non-wall room line the user draws"): the editor's wall edits read the level's room lines, so a U of walls closed
// by a room line makes a room, and a line across a room splits it. Expected values from the AC text: 120" x 96" =
// 80.0 SF; split in the middle, 60" x 96" = 40.0 SF each.
import {
  CURRENT_SCHEMA_VERSION,
  NO_NUMBERS,
  roomAreaTenthsSqFt,
  type Point,
} from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { wallEditChanges } from './model-changes';
import { toModelObjects } from './object-change';
import {
  applyChanges,
  baseObjects,
  F1,
  F2,
  idSeq,
  roomsOf,
  uid,
  wallsOf,
  withWalls,
} from './test-utils/fixtures';

const p = (x: number, y: number): Point => ({ x, y });

const roomLine = (start: Point, end: Point, level = F1): ObjectValue => ({
  type: 'room_line',
  schemaVersion: CURRENT_SCHEMA_VERSION,
  data: { geometry: { start, end }, level },
});

const LINE = uid(50);

describe('EZD-3026 room lines in the editor', () => {
  it('EZD-3026 E1 toModelObjects keeps the level’s room lines and drops another level’s', () => {
    const o = baseObjects();
    o.set(LINE, roomLine(p(0, 96), p(120, 96)));
    o.set(uid(51), roomLine(p(0, 0), p(10, 0), F2));
    const types = toModelObjects(o, F1).map((m) => [m.id, m.type]);
    expect(types).toEqual([[LINE, 'room_line']]);
  });

  it('EZD-3026 E2 a wall edit on a U closed by a room line makes one room of 80.0 SF', () => {
    const u = withWalls(baseObjects(), 1, [p(0, 96), p(0, 0), p(120, 0), p(120, 96)], false);
    const none = applyChanges(u, wallEditChanges(u, F1, wallsOf(u), idSeq(10), NO_NUMBERS));
    expect(roomsOf(none)).toEqual([]);

    const closed = new Map(u);
    closed.set(LINE, roomLine(p(120, 96), p(0, 96)));
    const after = applyChanges(
      closed,
      wallEditChanges(closed, F1, wallsOf(closed), idSeq(10), NO_NUMBERS),
    );
    const rooms = roomsOf(after);
    expect(rooms).toHaveLength(1);
    expect(roomAreaTenthsSqFt(rooms[0]!.data.geometry.boundary)).toBe(80);
  });

  it('EZD-3026 E3 a room line across the middle of a 120" x 96" room gives two rooms of 40.0 SF', () => {
    const box = withWalls(baseObjects(), 1, [p(0, 0), p(120, 0), p(120, 96), p(0, 96)], true);
    box.set(LINE, roomLine(p(60, 0), p(60, 96)));
    const after = applyChanges(box, wallEditChanges(box, F1, wallsOf(box), idSeq(10), NO_NUMBERS));
    const areas = roomsOf(after).map((r) => roomAreaTenthsSqFt(r.data.geometry.boundary));
    expect(areas).toEqual([40, 40]);
    expect(wallsOf(after)).toHaveLength(4);
  });
});
