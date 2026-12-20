// EZD-3003 (AC-EZD-3003-4; 2.5D build spec "Project and levels": level.defaultWallHeight, default 96): a wall drawn
// with the Wall tool in a project whose wall_height is 108 is created 108" high. The value runs from the project's
// effective Defaults (its own value over the company's) through the drawing deps to the tool context.
import { CURRENT_SCHEMA_VERSION, createWallData, type Point } from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { wallHeightOf } from '../../lib/defaults/wall-height';
import { effectiveDefaults } from '../../lib/defaults/values';
import { createProjectDefaults } from '../project-defaults';
import { createModelStore } from '../model/model-store';
import type { PlanPointerEvent, PlanPointerReceiver } from '../plan/input';
import { createDrawingController, type DrawingHandle } from './drawing-controller';
import {
  initialRoomRectState,
  initialWallChainState,
  reduceRoomRect,
  reduceWallChain,
  toModelObjects,
  type ToolContext,
} from './index';
import { baseObjects, F1, idSeq, wallsOf, WHEN, WHO } from './test-utils/fixtures';

const PPI = 8 / 3;
const pt = (x: number, y: number): Point => ({ x, y });
const toScreen = (p: Point): Point => ({ x: p.x * PPI, y: -p.y * PPI });

function drawOneWall(wallHeight?: () => number | null) {
  const store = createModelStore({ objects: baseObjects() });
  let receiver: PlanPointerReceiver | null = null;
  const handle: DrawingHandle = {
    getCursor: () => null,
    getPixelsPerInch: () => PPI,
    modelToScreen: toScreen,
    onCameraChange: () => () => {},
    setPointerReceiver: (r) => void (receiver = r),
    setHoverMode: () => {},
    getHoveredWallId: () => null,
    wallAt: () => null,
  };
  const controller = createDrawingController({
    handle,
    store,
    viewer: { appUserId: WHO, canEdit: true },
    onMessage: () => {},
    newId: idSeq(100),
    now: () => WHEN,
    ...(wallHeight ? { wallHeight } : {}),
  });
  const send = (kind: PlanPointerEvent['kind'], x: number, y: number) => {
    if (receiver === null) throw new Error('no pointer receiver set');
    receiver({
      kind,
      model: pt(x, y),
      screen: toScreen(pt(x, y)),
      pointerType: 'mouse',
      shiftKey: false,
      altKey: false,
      ctrlKey: false,
      metaKey: false,
    });
  };
  controller.selectTool('wall');
  for (const x of [0, 120]) {
    send('down', x, 0);
    send('up', x, 0);
  }
  const walls = wallsOf(store.getState().objects);
  controller.dispose();
  return walls;
}

describe('EZD-3003 the Wall tool uses the project wall height', () => {
  it('a project whose wall_height is 108 (company 96) draws a 108" wall', () => {
    const defaults = createProjectDefaults({
      projectId: 'p',
      initial: effectiveDefaults({ wall_height: 96 }, { wall_height: 108 }),
    });
    const walls = drawOneWall(() => wallHeightOf(defaults.get()));
    expect(walls).toHaveLength(1);
    expect(walls[0]!.data.attributes.height).toBe(108);
    defaults.dispose();
  });

  it('with nothing stored the wall is 96"; without the dep it is 96"', () => {
    const defaults = createProjectDefaults({
      projectId: 'p',
      initial: effectiveDefaults({}, null),
    });
    expect(drawOneWall(() => wallHeightOf(defaults.get()))[0]!.data.attributes.height).toBe(96);
    expect(drawOneWall()[0]!.data.attributes.height).toBe(96);
    defaults.dispose();
  });

  it('wallHeightOf reads only a positive number', () => {
    expect(wallHeightOf({ wall_height: 108 })).toBe(108);
    expect(wallHeightOf({})).toBeNull();
    expect(wallHeightOf({ wall_height: 0 })).toBeNull();
    expect(wallHeightOf({ wall_height: '108' })).toBeNull();
  });

  it('the Wall and Room rectangle reducers give new walls the context height', () => {
    const ctx: ToolContext = {
      level: F1,
      newId: idSeq(1),
      objects: toModelObjects(baseObjects(), F1),
      wallHeight: 108,
    };
    let w = reduceWallChain(initialWallChainState(), { type: 'press', at: pt(0, 0) }, ctx);
    w = reduceWallChain(w.state, { type: 'release', at: pt(0, 0) }, ctx);
    w = reduceWallChain(w.state, { type: 'typed', values: { length: 120, angle: 0 } }, ctx);
    expect(w.walls.map((x) => x.data.attributes.height)).toEqual([108]);

    let r = reduceRoomRect(initialRoomRectState(), { type: 'press', at: pt(0, 0) }, ctx);
    r = reduceRoomRect(r.state, { type: 'release', at: pt(0, 0) }, ctx);
    r = reduceRoomRect(r.state, { type: 'press', at: pt(120, 96) }, ctx);
    expect(r.walls.map((x) => x.data.attributes.height)).toEqual([108, 108, 108, 108]);
  });

  it('createWallData takes a positive height, else 96"', () => {
    const base = { start: pt(0, 0), end: pt(120, 0), level: F1 };
    const h = (height?: number) => {
      const r = createWallData({ ...base, ...(height === undefined ? {} : { height }) });
      return r.ok ? r.data.attributes.height : null;
    };
    expect(h(108)).toBe(108);
    expect(h()).toBe(96);
    expect(h(0)).toBe(96);
    expect(h(-12)).toBe(96);
    expect(h(Number.NaN)).toBe(96);
    expect(CURRENT_SCHEMA_VERSION).toBe(9);
  });
});
