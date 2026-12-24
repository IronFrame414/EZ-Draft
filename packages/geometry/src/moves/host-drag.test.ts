// EZD-3070 (AC-EZD-3070-1, -3; 2.5D build spec "Input and editing > Editing": "Dragging moves along the host (cabinets
// and openings along their wall, devices on the wall face, island cabinets and ceiling items freely)"). Expected values
// worked by hand from the ACs: roomWalls(144, 120) has W1 from (0, 0) to (144, 0) with its thickness outside, so its
// inside face is y = 0 and its inside length runs 0 to 144 (the corner walls W2 and W4 meet it at x = 144 and x = 0).
// The pointer moved 30" along and 20" away from W1 is the delta (30, 20); 20" is past the 10" capture and no other
// wall is within it. Past the wall's end is the delta (200, 20). A 36" door centred at 54 moves to 84; past the end
// its edge stops at 144, so its centre is 126. A 24" base cabinet starting at 24 moves to 54; past the end it starts
// at 120. A receptacle at offset 50 moves to 80, its 16" height kept; past the end it stops at 144. EZD-3019's zone
// rule: with a B18 at 60-78, the B24 dropped at 54-78 overlaps it and goes to the nearest free side, 36-60 (18" away;
// the far side 78-102 is 24" away); with no gap wide enough beside it, it returns to its start.
import { describe, expect, it } from 'vitest';
import type { CabinetRunMember } from '../cabinets/run';
import type { ModelObject, Point } from '../schema';
import { ID, LEVEL_1, roomWalls } from '../walls/test-utils/fixtures';
import type { WallObject } from '../walls/wall';
import { dragCabinet, dragDevice } from './host-drag';
import { moveSelection } from './selection';
import { slideOpening } from './slide';
import { openingObj } from './test-utils/fixtures';

const P = (x: number, y: number): Point => ({ x, y });
const ALONG_AND_AWAY = P(30, 20);
const PAST_END = P(200, 20);

const walls = () => roomWalls(144, 120);
const W1 = (): WallObject => walls().find((w) => w.id === ID.W1)!;

const DOOR = '00000000-0000-4000-8000-000000003071';
const B24_ID = '00000000-0000-4000-8000-000000003072';
const B18_ID = '00000000-0000-4000-8000-000000003073';
const REC = '00000000-0000-4000-8000-000000003074';
const ISL = '00000000-0000-4000-8000-000000003075';
const LIGHT = '00000000-0000-4000-8000-000000003076';
const RUN = '00000000-0000-4000-8000-000000003077';

const box = (
  id: string,
  code: string,
  width: number,
  geometry: NonNullable<CabinetRunMember['data']['geometry']>,
): CabinetRunMember =>
  ({
    id,
    type: 'cabinet_box',
    data: {
      geometry,
      status: 'new',
      level: LEVEL_1,
      attributes: {
        code,
        boxType: 'base',
        width,
        depth: 24,
        height: 34.5,
        faceLayout: 'door_1',
        hingeSide: 'left',
        finishedEnds: 'none',
        catalogItemId: null,
        finish: null,
        group: 'base',
        counter: true,
      },
    },
  }) as CabinetRunMember;

const onW1 = (id: string, code: string, width: number, offset: number) =>
  box(id, code, width, { host: { kind: 'wall', wallId: ID.W1, side: 'left' }, offset });

const receptacle = (offset: number): ModelObject =>
  ({
    id: REC,
    type: 'device',
    data: {
      geometry: { host: { kind: 'wall', wallId: ID.W1, side: 'left', offset, height: 16 } },
      status: 'new',
      level: LEVEL_1,
      attributes: { kind: 'receptacle_duplex' },
    },
  }) as unknown as ModelObject;

const ceilingLight = (x: number, y: number): ModelObject =>
  ({
    id: LIGHT,
    type: 'device',
    data: {
      geometry: { point: { x, y }, host: { kind: 'ceiling' } },
      status: 'new',
      level: LEVEL_1,
      attributes: { kind: 'recessed_light' },
    },
  }) as unknown as ModelObject;

const changedOne = (objects: ModelObject[], id: string, delta: Point): ModelObject => {
  const r = moveSelection(objects, [id], delta);
  expect(r.ok).toBe(true);
  if (!r.ok) throw new Error('refused');
  expect(r.changed).toHaveLength(1);
  return r.changed[0]!;
};

const geometryOf = (o: ModelObject) => (o.data as { geometry: Record<string, unknown> }).geometry;

describe('EZD-3070 AC-EZD-3070-1: a hosted item moves only along its wall', () => {
  it('a door: 30" along and 20" away moves it 30" along, still on its wall', () => {
    const door = openingObj(DOOR, 'door', W1(), P(54, 0));
    const objects: ModelObject[] = [...walls(), door];
    const target = P(54 + ALONG_AND_AWAY.x, ALONG_AND_AWAY.y);
    const c = slideOpening({ opening: door, objects, target, captureIn: 10 });
    expect(c.x).toBeCloseTo(84, 9);
    expect(c.y).toBeCloseTo(0, 9);
  });

  it('a wall cabinet-run cabinet: its offset grows by 30", host and side kept', () => {
    const b24 = onW1(B24_ID, 'B24', 24, 24);
    const moved = changedOne([...walls(), b24], B24_ID, ALONG_AND_AWAY);
    expect(geometryOf(moved)).toEqual({
      host: { kind: 'wall', wallId: ID.W1, side: 'left' },
      offset: 54,
    });
  });

  it('a wall receptacle: its offset grows by 30", it stays on its wall', () => {
    const moved = changedOne([...walls(), receptacle(50)], REC, ALONG_AND_AWAY);
    expect(geometryOf(moved)).toEqual({
      host: { kind: 'wall', wallId: ID.W1, side: 'left', offset: 80, height: 16 },
    });
  });
});

describe('EZD-3070 AC-2 items: island cabinets and ceiling items move freely', () => {
  it('an island cabinet moves its plan position by the delta', () => {
    const isl = box(ISL, 'B24', 24, {
      host: { kind: 'run', runId: RUN },
      offset: 0,
      position: P(60, 60),
      rotation: 0,
    });
    const moved = changedOne([...walls(), isl], ISL, ALONG_AND_AWAY);
    expect(geometryOf(moved)).toEqual({
      host: { kind: 'run', runId: RUN },
      offset: 0,
      position: P(90, 80),
      rotation: 0,
    });
  });

  it('a ceiling light moves its plan point by the delta', () => {
    const moved = changedOne([...walls(), ceilingLight(50, 50)], LIGHT, ALONG_AND_AWAY);
    expect(geometryOf(moved)).toEqual({ point: P(80, 70), host: { kind: 'ceiling' } });
  });
});

describe('EZD-3070 AC-EZD-3070-3: a drag past the wall end stops at the inside end', () => {
  it('a door stops with its edge at the inside end', () => {
    const door = openingObj(DOOR, 'door', W1(), P(54, 0));
    const objects: ModelObject[] = [...walls(), door];
    const c = slideOpening({ opening: door, objects, target: P(54 + PAST_END.x, PAST_END.y), captureIn: 10 });
    expect(c.x).toBeCloseTo(144 - 18, 9);
    expect(c.y).toBeCloseTo(0, 9);
  });

  it('a cabinet stops with its edge at the inside end', () => {
    const moved = changedOne([...walls(), onW1(B24_ID, 'B24', 24, 24)], B24_ID, PAST_END);
    expect((geometryOf(moved) as { offset: number }).offset).toBeCloseTo(120, 9);
  });

  it('a wall receptacle stops at the inside end and keeps its height', () => {
    const moved = changedOne([...walls(), receptacle(50)], REC, PAST_END);
    expect(geometryOf(moved)).toEqual({
      host: { kind: 'wall', wallId: ID.W1, side: 'left', offset: 144, height: 16 },
    });
    const back = dragDevice(receptacle(50) as never, walls(), P(-200, -20)) as ModelObject | null;
    expect(back === null ? null : geometryOf(back)).toEqual({
      host: { kind: 'wall', wallId: ID.W1, side: 'left', offset: 0, height: 16 },
    });
  });
});

describe('EZD-3070 cabinet drags keep the EZD-3019 zone rule', () => {
  it('a drop on an occupied spot goes to the nearest free side', () => {
    const b24 = onW1(B24_ID, 'B24', 24, 24);
    const b18 = onW1(B18_ID, 'B18', 18, 60);
    const moved = dragCabinet(b24, [...walls(), b24, b18], ALONG_AND_AWAY);
    expect(moved?.data.geometry?.offset).toBeCloseTo(36, 9);
  });

  it('with no free side wide enough, it returns to its start', () => {
    const b24 = onW1(B24_ID, 'B24', 24, 0);
    const rest = onW1(B18_ID, 'B120', 120, 24);
    const objects: ModelObject[] = [...walls(), b24, rest];
    expect(dragCabinet(b24, objects, ALONG_AND_AWAY)).toBeNull();
    const r = moveSelection(objects, [B24_ID], ALONG_AND_AWAY);
    expect(r.ok && r.changed).toEqual([]);
  });
});
