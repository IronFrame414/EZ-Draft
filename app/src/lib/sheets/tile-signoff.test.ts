// EZD-734 (AC-EZD-734-1, -2; vault/build/assumptions/EZD-734.md Settled rows "A changed layout needs a new sign-off",
// "Where who signed and when shows"): the sign-off status. Expected values: the Settled texts "Tile layout signed off
// by {name} · {Mon D, YYYY}" and "Tile layout changed since sign-off"; the change rule is the EZD-139 rule by object
// id and data over the tile layouts and their host rooms and walls.
import { describe, expect, it } from 'vitest';
import type { StoredObject } from '../versions/cleanup';
import {
  isTileSheet,
  signoffDate,
  tileLayoutChanged,
  toTileSignoffRecord,
} from './tile-signoff';
import { tileSignoffLine } from './tile-signoff-line';

const ROOM = '11111111-1111-4111-8111-111111111111';
const WALL = '22222222-2222-4222-8222-222222222222';
const FLOOR_TILE = '33333333-3333-4333-8333-333333333333';
const WALL_TILE = '44444444-4444-4444-8444-444444444444';
const OTHER_ROOM = '55555555-5555-4555-8555-555555555555';
const CABINET = '66666666-6666-4666-8666-666666666666';

const tile = (id: string, host: Record<string, unknown>, tileWidth = 12): StoredObject => ({
  id,
  type: 'tile_layout',
  schema_version: 1,
  data: {
    geometry: { host, start: { x: 0, y: 0 } },
    status: 'new',
    level: 0,
    attributes: { pattern: 'straight', tileWidth, tileHeight: 24, joint: 0.125 },
  },
});
const room = (id: string, name = 'Bath'): StoredObject => ({ id, type: 'room', schema_version: 1, data: { name } });
const wall = (id: string, thickness = 4.5): StoredObject => ({ id, type: 'wall', schema_version: 1, data: { thickness } });
const cabinet = (width: number): StoredObject => ({ id: CABINET, type: 'base_cabinet', schema_version: 1, data: { width } });

const approved = (): StoredObject[] => [
  room(ROOM),
  wall(WALL),
  tile(FLOOR_TILE, { kind: 'floor', roomId: ROOM }),
  tile(WALL_TILE, { kind: 'wall', wallId: WALL, side: 'left', height: 96 }),
  room(OTHER_ROOM, 'Kitchen'),
  cabinet(30),
];

describe('EZD-734 tile layout sign-off status', () => {
  it('names A7.0 and the further floors A7.1 ... as tile sheets, not A4.0 or A7', () => {
    expect(isTileSheet('A7.0')).toBe(true);
    expect(isTileSheet('A7.1')).toBe(true);
    expect(isTileSheet('A4.0')).toBe(false);
    expect(isTileSheet('A7')).toBe(false);
    expect(isTileSheet('A17.0')).toBe(false);
  });

  it('AC-EZD-734-1 a signed-off layout shows who signed and when (the client\'s date)', () => {
    expect(
      tileSignoffLine({
        printedName: 'Jo Hendricks',
        approvedAt: '2026-12-09T15:00:00.000Z',
        timeZone: 'America/Chicago',
        changed: false,
      }),
    ).toEqual({ key: 'office.sheets.tile_signed', params: { name: 'Jo Hendricks', date: 'Dec 9, 2026' } });
    // 02:00 UTC on Dec 10 is still Dec 9 in Chicago.
    expect(signoffDate('2026-12-10T02:00:00.000Z', 'America/Chicago')).toBe('Dec 9, 2026');
    expect(tileSignoffLine(null)).toBeNull();
  });

  it('AC-EZD-734-2 a layout unchanged since the approved version stays signed', () => {
    expect(tileLayoutChanged(approved(), approved())).toBe(false);
    // Key order in the data does not count.
    const reordered = approved().map((o) => (o.id === ROOM ? { ...o, data: { name: 'Bath' } } : o));
    expect(tileLayoutChanged(approved(), reordered)).toBe(false);
  });

  it('AC-EZD-734-2 a changed tile layout, host room or host wall reads as changed', () => {
    const edit = (id: string, next: StoredObject) => approved().map((o) => (o.id === id ? next : o));
    expect(tileLayoutChanged(approved(), edit(FLOOR_TILE, tile(FLOOR_TILE, { kind: 'floor', roomId: ROOM }, 18)))).toBe(true);
    expect(tileLayoutChanged(approved(), edit(ROOM, room(ROOM, 'Primary bath')))).toBe(true);
    expect(tileLayoutChanged(approved(), edit(WALL, wall(WALL, 6)))).toBe(true);
  });

  it('AC-EZD-734-2 a tile layout added or removed since reads as changed', () => {
    expect(tileLayoutChanged(approved(), approved().filter((o) => o.id !== WALL_TILE))).toBe(true);
    const added = tile('77777777-7777-4777-8777-777777777777', { kind: 'floor', roomId: OTHER_ROOM });
    expect(tileLayoutChanged(approved(), [...approved(), added])).toBe(true);
  });

  it('a change to anything the tile layout does not sit on does not count', () => {
    const edited = approved().map((o) =>
      o.id === OTHER_ROOM ? room(OTHER_ROOM, 'Pantry') : o.id === CABINET ? cabinet(36) : o,
    );
    expect(tileLayoutChanged(approved(), edited)).toBe(false);
  });

  it('a changed layout shows the changed line, not the signer', () => {
    expect(
      tileSignoffLine({ printedName: 'Jo', approvedAt: '2026-12-09T15:00:00.000Z', timeZone: 'UTC', changed: true }),
    ).toEqual({ key: 'office.sheets.tile_changed' });
  });

  it('reads the approval record from the function answer, refusing anything malformed', () => {
    const raw = {
      printedName: 'Jo Hendricks',
      approvedAt: '2026-12-09T15:00:00+00:00',
      timeZone: 'America/Chicago',
      modelVersionId: ROOM,
    };
    expect(toTileSignoffRecord(raw)).toEqual(raw);
    expect(toTileSignoffRecord(null)).toBeNull();
    expect(toTileSignoffRecord({ ...raw, printedName: '' })).toBeNull();
    expect(toTileSignoffRecord({ ...raw, approvedAt: 'soon' })).toBeNull();
    expect(toTileSignoffRecord({ ...raw, modelVersionId: 3 })).toBeNull();
  });
});
