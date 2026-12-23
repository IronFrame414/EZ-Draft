// EZD-3092 AC fixture (AC-EZD-3092-1 to -3): the old version and a working copy in which one cabinet was added, one
// receptacle deleted, one door moved 12" along its wall and one wall's height changed. Built on the editor's ROOM and
// DOOR fixtures: walls uid(1) S (0,0)-(144,0), uid(2) E (144,0)-(144,120), uid(3) N, uid(4) W; door uid(50), 36" wide,
// on the east wall at (144, 60). Added: B15 uid(72) after B18 uid(71) in the north wall run uid(70), which starts at
// x = 20 and runs east, so the B15 spans x = 38 to 53 (20 + 18, + 15). Removed: receptacle uid(60) at (60, 0). Moved:
// the door to (144, 72), so it spans y = 54 to 90 (was 42 to 78). Changed: wall uid(1) from 96" to 108" high.
// EZD-3014b: in the new shapes (EZD-3005, EZD-3006, EZD-3008). The walls run counter-clockwise with their thickness
// outside, so the room is on each wall's left face, its stored line. The north wall runs west from (144, 120), against
// its run: B18 (x 20 to 38) is 144 - 38 = 106 from its start, B15 (x 38 to 53) 144 - 53 = 91. The receptacle is on
// the south wall's face, 60 from its start, at 16"; the door's offset moves with it, 60 to 72 up the east wall.
import { CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { DOOR, F1, uid } from '../tools/test-utils/fixtures';

export const WALL = uid(1);
export const DOOR_ID = uid(50);
export const RECEPTACLE = uid(60);
export const RUN = uid(70);
export const B18 = uid(71);
export const B15 = uid(72);

export const RUN_START_X = 20;
export const DOOR_OLD_Y = 60;
export const DOOR_NEW_Y = 72;
export const DOOR_WIDTH = 36;

type Data = Record<string, unknown>;

const value = (type: string, data: Data): ObjectValue => ({ type, schemaVersion: CURRENT_SCHEMA_VERSION, data });

const box = (code: string, width: number, offset: number): ObjectValue =>
  value('cabinet_box', {
    geometry: { host: { kind: 'wall', wallId: uid(3), side: 'left' }, offset },
    status: 'new',
    level: F1,
    attributes: {
      code,
      boxType: 'base',
      width,
      depth: 24,
      height: 34.5,
      faceLayout: 'drawer_door_1',
      hingeSide: 'left',
      finishedEnds: 'none',
      catalogItemId: null,
      finish: null,
    },
  });

const run = (base: string[]): ObjectValue =>
  value('cabinet_run', {
    geometry: { hostWallId: uid(3), start: { x: RUN_START_X, y: 120 }, axis: { x: 1, y: 0 } },
    level: F1,
    attributes: { name: 'North run', base, upper: [] },
  });

const receptacle = (): ObjectValue =>
  value('device', {
    geometry: {
      point: { x: 60, y: 0 },
      host: { kind: 'wall', wallId: WALL, side: 'left', offset: 60, height: 16 },
    },
    status: 'new',
    level: F1,
    attributes: { kind: 'receptacle_duplex' },
  });

const edit = (v: ObjectValue, f: (d: Data) => Data): ObjectValue => ({
  ...v,
  data: f(structuredClone(v.data) as Data),
});

const numbered = (v: ObjectValue, n: number) =>
  edit(v, (d) => ({ ...d, attributes: { ...(d.attributes as Data), number: n } }));

// The old version: the room, Door 1 at (144, 60), the receptacle and a run holding B18.
export function oldVersion(): Map<string, ObjectValue> {
  const m = new Map(DOOR);
  m.set(WALL, numbered(m.get(WALL)!, 1));
  m.set(DOOR_ID, numbered(m.get(DOOR_ID)!, 1));
  m.set(RECEPTACLE, receptacle());
  m.set(RUN, run([B18]));
  m.set(B18, box('B18', 18, 106));
  return m;
}

// The working copy: B15 added, the receptacle deleted, Door 1 moved 12" north along the east wall, Wall 1 108" high.
export function workingCopy(): Map<string, ObjectValue> {
  const m = oldVersion();
  m.delete(RECEPTACLE);
  m.set(RUN, run([B18, B15]));
  m.set(B15, box('B15', 15, 91));
  m.set(
    DOOR_ID,
    edit(m.get(DOOR_ID)!, (d) => ({
      ...d,
      geometry: { ...(d.geometry as Data), center: { x: 144, y: DOOR_NEW_Y }, offset: DOOR_NEW_Y },
    })),
  );
  m.set(
    WALL,
    edit(m.get(WALL)!, (d) => ({ ...d, attributes: { ...(d.attributes as Data), height: 108 } })),
  );
  return m;
}
