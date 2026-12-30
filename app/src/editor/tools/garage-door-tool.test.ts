// EZD-650 (phase-57 EZD-650 "Garage door as a third kind in the door and window tool, hosted on a wall like a door,
// with no swing"; AC-EZD-650-1; vault/build/assumptions/EZD-650.md Settled "Garage door number and schedule"): the
// Garage door tool places a 16 ft garage door on the wall under the pointer, numbered in the door series, with no
// swing; Space flips nothing; a typed offset places it as for a door.
import { NO_NUMBERS, openingOffsets, type OpeningObject, type Point, type WallObject } from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { DRIVERS } from './controller/registry';
import { isOpeningTool, openingKindOfTool } from './controller/opening';
import {
  initialOpeningToolState,
  reduceOpeningTool,
  type OpeningContext,
  type OpeningInput,
  type OpeningStep,
  type OpeningToolState,
} from './index';
import { DRAWING_RAIL_TOOLS, DRAWING_TOOLS, GARAGE_DOOR_TOOL } from './tool-defs';
import { baseObjects, idSeq, uid, wallsOf, withWalls } from './test-utils/fixtures';
import { toolForKey } from './rail-mode';

const p = (x: number, y: number): Point => ({ x, y });
const PPI = 8 / 3;
const toScreen = (q: Point): Point => ({ x: q.x * PPI, y: -q.y * PPI });
// A 24 ft by 20 ft garage; wall 1 runs 288 in. along x.
const W = withWalls(baseObjects(), 1, [p(0, 0), p(288, 0), p(288, 240), p(0, 240)], true);
const walls = (): WallObject[] => wallsOf(W);
const HOST = uid(1);
const host = (): WallObject => walls().find((w) => w.id === HOST)!;

const ptr = (kind: 'down' | 'move' | 'up', at: Point): OpeningInput => ({
  type: 'pointer',
  kind,
  at,
  screen: toScreen(at),
  touch: false,
  wallId: HOST,
});
type Ctx = { -readonly [K in keyof OpeningContext]: OpeningContext[K] };
function run(inputs: OpeningInput[], highs = NO_NUMBERS): { state: OpeningToolState; steps: OpeningStep[]; ctx: Ctx } {
  const ctx: Ctx = { newId: idSeq(100), walls: walls(), openings: [], highs, pixelsPerInch: PPI, status: 'new' };
  let state = initialOpeningToolState('garage_door');
  const steps: OpeningStep[] = [];
  for (const input of inputs) {
    const step = reduceOpeningTool(state, input, ctx);
    let next: OpeningObject[] = [...ctx.openings];
    for (const o of step.save) {
      const i = next.findIndex((x) => x.id === o.id);
      next = i >= 0 ? next.map((x, k) => (k === i ? o : x)) : [...next, o];
    }
    ctx.openings = next;
    state = step.state;
    steps.push(step);
  }
  return { state, steps, ctx };
}

describe('EZD-650 Garage door tool', () => {
  it('is the last drawing tool on the rail, with no key, and drives the opening reducer with kind garage_door', () => {
    // EZD-3040b: the Plan's Devices tool comes after it, last.
    // EZD-3061: and the Ceiling light and Floor and ceiling items tools after Devices.
    expect(DRAWING_RAIL_TOOLS.at(-4)?.id).toBe('garage-door');
    expect(DRAWING_RAIL_TOOLS.find((t) => t.id === 'garage-door')).toEqual({
      kind: 'tool',
      id: 'garage-door',
      icon: 'home_work',
      label: 'office.tool.garage_door',
    });
    expect(DRAWING_TOOLS['garage-door']).toBe(GARAGE_DOOR_TOOL);
    expect(GARAGE_DOOR_TOOL.fields.map((f) => f.id)).toEqual(['offsetLeft', 'offsetRight', 'width']);
    expect(DRIVERS['garage-door']).toBeDefined();
    expect(openingKindOfTool('garage-door')).toBe('garage_door');
    expect(openingKindOfTool('door')).toBe('door');
    expect(isOpeningTool({ id: 'garage-door', state: initialOpeningToolState('garage_door') })).toBe(true);
    // No plain letter turns it on (S03 lists no key; vault/build/assumptions/EZD-650.md); EZD-1708 gives it Shift+D.
    const key = (k: string) => ({ key: k, code: `Key${k.toUpperCase()}`, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, defaultPrevented: false, target: null });
    for (const k of 'abcdefghijklmnopqrstuvwxyz') expect(toolForKey(key(k) as never, true)).not.toBe('garage-door');
  });

  it('hovering a wall previews a 16 ft garage door on it; a click places it, New, in the door number series', () => {
    const r = run([ptr('move', p(144, 4)), ptr('down', p(144, 4)), ptr('up', p(144, 4))], { wall: 4, door: 2, window: 5 });
    const preview = r.steps[0]!.state.preview!;
    expect(preview.attributes).toMatchObject({ kind: 'garage_door', width: 192, height: 84, swing: null, hand: null });
    const placed = r.steps[2]!.save[0]!;
    expect(placed.data.geometry).toMatchObject({ hostWallId: HOST, center: p(144, 0) });
    expect(placed.data.status).toBe('new');
    expect(placed.data.attributes).toMatchObject({
      kind: 'garage_door',
      width: 192,
      height: 84,
      sillHeight: 0,
      swing: null,
      hand: null,
      number: 3,
      roughOpening: { width: 192, height: 84 },
    });
    expect(r.steps[2]!.select).toBe(uid(100));
  });

  it('Space flips nothing on a garage door', () => {
    const r = run([ptr('move', p(144, 4)), { type: 'space' }, ptr('down', p(144, 4)), ptr('up', p(144, 4)), { type: 'space' }]);
    expect(r.steps[1]!.state.flipped).toBe(false);
    expect(r.steps[4]!.save).toEqual([]);
    expect(r.ctx.openings[0]!.data.attributes.swing).toBeNull();
  });

  it('a typed left offset of 48 in. places it 48 in. from the corner, 192 in. wide', () => {
    const r = run([
      ptr('move', p(144, 4)),
      { type: 'typed', values: { offsetLeft: 48, offsetRight: null, width: null }, screen: null },
    ]);
    const placed = r.ctx.openings[0]!;
    expect(placed.data.attributes.width).toBe(192);
    expect(openingOffsets(placed, host(), walls())?.left).toBeCloseTo(48, 6);
  });
});
