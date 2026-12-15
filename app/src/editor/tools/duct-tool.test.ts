// EZD-743 AC-EZD-743-1, -2: drawing a duct run from the air handler to a supply register, its plan drawing, and its
// end following the register when the register moves. Expected values from vault/build/assumptions/EZD-743.md
// (Settled: points with straight segments drawn like the wall tool with typed lengths (Q-0561); a size typed as a round
// diameter (8") or width x height (14" x 8"); the ids of the equipment and register at its ends; an end follows its
// register; a double line at the duct width (round at its diameter) in the hidden-line weight, the size label centred
// on the longest segment) and EZD-731 (air handler 22" × 22", supply register 10" × 4", return 20" × 20").
// By hand: an air handler at (0, 0) covers x and y -11 to 11; a supply register at (96, 60) covers x 91 to 101, y 58
// to 62. A run pressed at (5, 5), (0, 60) and (95, 61) is (0, 0) → (0, 60) → (96, 60), start on the air handler, end
// on the register. Moving the register 24" east puts the run's end at (120, 60).
import { describe, expect, it } from 'vitest';
import { NO_NUMBERS, type ModelObject } from '@ezdraft/geometry';
import { ductRunItems } from '../../lazy/room-fields/details-drawing';
import {
  DEFAULT_DUCT_SPEC,
  hvacAt,
  initialDuctState,
  reduceDuct,
  type DuctContext,
  type DuctHvac,
  type DuctToolState,
} from './duct-tool';
import { ductChoice, mechanicalChoice, parseDuctSize, placeFixture } from './fixture-tool';
import { ductRunChange, mechanicalOn, moveEditChanges } from './model-changes';
import { clickOutcome } from './move-tool';
import type { ToolInput } from './tool-defs';
import { applyChanges, baseObjects, F1, idSeq, uid } from './test-utils/fixtures';

const AH = uid(1);
const REG = uid(2);
const RET = uid(3);
const RUN = uid(4);

const hvac = (id: string, kind: 'air_handler' | 'supply' | 'return', x: number, y: number) => {
  const c = placeFixture(mechanicalChoice(kind), { x, y }, {
    level: F1,
    objects: [],
    newId: () => id,
    status: 'new',
  });
  expect(c).not.toBeNull();
  return c!;
};

function world() {
  return applyChanges(baseObjects(), [
    hvac(AH, 'air_handler', 0, 0),
    hvac(REG, 'supply', 96, 60),
    hvac(RET, 'return', -60, 0),
  ]);
}

function ctx(): DuctContext {
  const hvacs = mechanicalOn(world(), F1).filter(
    (o): o is Extract<ModelObject, { type: 'hvac' }> => o.type === 'hvac',
  ) as DuctHvac[];
  return { level: F1, status: 'new', hvacs };
}

function run(inputs: ToolInput[], state: DuctToolState = initialDuctState()) {
  const c = ctx();
  const placed = [];
  let s = state;
  let exit = false;
  for (const i of inputs) {
    const step = reduceDuct(s, i, c);
    s = step.state;
    if (step.place !== null) placed.push(step.place);
    exit ||= step.exit;
  }
  return { state: s, placed, exit };
}

describe('EZD-743 the Duct run tool', () => {
  it('AC-1 a run drawn from the air handler to a supply register is tied to both and placed', () => {
    const r = run([
      { type: 'press', at: { x: 5, y: 5 } },
      { type: 'press', at: { x: 0, y: 60 } },
      { type: 'press', at: { x: 95, y: 61 } },
    ]);
    expect(r.placed).toEqual([
      {
        geometry: {
          points: [
            { x: 0, y: 0 },
            { x: 0, y: 60 },
            { x: 96, y: 60 },
          ],
        },
        status: 'new',
        level: F1,
        attributes: {
          kind: 'supply',
          size: { shape: 'round', diameter: 8 },
          startId: AH,
          endId: REG,
        },
      },
    ]);
    expect(r.state.points).toEqual([]);
    expect(r.state.startId).toBeNull();
  });

  it('a run ending on a return register is a return run; the chosen size is kept', () => {
    const spec = { size: { shape: 'rectangular' as const, width: 14, height: 8 } };
    const r = run(
      [
        { type: 'press', at: { x: 0, y: 0 } },
        { type: 'press', at: { x: -55, y: 4 } },
      ],
      initialDuctState(spec),
    );
    expect(r.placed[0]!.attributes).toEqual({
      kind: 'return',
      size: { shape: 'rectangular', width: 14, height: 8 },
      startId: AH,
      endId: RET,
    });
    expect(r.placed[0]!.geometry.points).toEqual([
      { x: 0, y: 0 },
      { x: -60, y: 0 },
    ]);
  });

  it('a typed length adds the next corner that far toward the pointer (Q-0561)', () => {
    const r = run([
      { type: 'press', at: { x: 0, y: 0 } },
      { type: 'move', at: { x: 0, y: 200 } },
      { type: 'typed', values: { length: 60, angle: null } },
    ]);
    expect(r.state.points).toEqual([
      { x: 0, y: 0 },
      { x: 0, y: 60 },
    ]);
    expect(r.placed).toEqual([]);
  });

  it('Enter places the run as drawn with no end tie; one point is dropped; Esc drops, then ends the tool', () => {
    const drawn = run([
      { type: 'press', at: { x: 0, y: 0 } },
      { type: 'press', at: { x: 0, y: 120 } },
      { type: 'enter' },
    ]);
    expect(drawn.placed).toHaveLength(1);
    expect(drawn.placed[0]!.attributes.endId).toBeNull();
    expect(drawn.placed[0]!.attributes.kind).toBe('supply');
    expect(run([{ type: 'press', at: { x: 0, y: 0 } }, { type: 'enter' }]).placed).toEqual([]);
    const esc = run([{ type: 'press', at: { x: 0, y: 0 } }, { type: 'escape' }]);
    expect(esc.state.points).toEqual([]);
    expect(esc.exit).toBe(false);
    expect(run([{ type: 'escape' }]).exit).toBe(true);
  });

  it('a double-click on the last corner places the run (the second press adds nothing)', () => {
    const r = run([
      { type: 'press', at: { x: 200, y: 200 } },
      { type: 'press', at: { x: 300, y: 200 } },
      { type: 'press', at: { x: 300, y: 200 } },
      { type: 'double' },
    ]);
    expect(r.placed).toHaveLength(1);
    expect(r.placed[0]!.geometry.points).toEqual([
      { x: 200, y: 200 },
      { x: 300, y: 200 },
    ]);
    expect(r.placed[0]!.attributes.startId).toBeNull();
  });

  it('finds the hvac object under a point by its outline', () => {
    const c = ctx();
    expect(hvacAt(c.hvacs, { x: 11, y: -11 })?.id).toBe(AH);
    expect(hvacAt(c.hvacs, { x: 12, y: 0 })).toBeNull();
    expect(hvacAt(c.hvacs, { x: 101, y: 62 })?.id).toBe(REG);
    expect(hvacAt(c.hvacs, { x: 96, y: 63 })).toBeNull();
  });

  it('starts at 8" round', () => {
    expect(DEFAULT_DUCT_SPEC).toEqual({ size: { shape: 'round', diameter: 8 } });
  });
});

describe('EZD-743 the panel size box', () => {
  it('reads one length as a round diameter and two joined by x as width x height', () => {
    expect(parseDuctSize('8')).toEqual({ shape: 'round', diameter: 8 });
    expect(parseDuctSize('8"')).toEqual({ shape: 'round', diameter: 8 });
    expect(parseDuctSize('14" x 8"')).toEqual({ shape: 'rectangular', width: 14, height: 8 });
    expect(parseDuctSize('14x8')).toEqual({ shape: 'rectangular', width: 14, height: 8 });
    expect(parseDuctSize("1' X 6 1/2\"")).toEqual({ shape: 'rectangular', width: 12, height: 6.5 });
  });

  it('refuses anything else', () => {
    for (const bad of ['', 'abc', '0', '8 x', '8 x 8 x 8', '12 6', '-8'])
      expect(parseDuctSize(bad)).toBeNull();
  });

  it('a duct choice never places an object by a click', () => {
    const c = placeFixture(ductChoice({ shape: 'round', diameter: 8 }), { x: 0, y: 0 }, {
      level: F1,
      objects: [],
      newId: idSeq(9),
    });
    expect(c).toBeNull();
  });
});

const runData = (points: { x: number; y: number }[], size: object) => ({
  id: RUN,
  type: 'duct_run' as const,
  data: {
    geometry: { points },
    status: 'new' as const,
    level: F1,
    attributes: { kind: 'supply' as const, size, startId: AH, endId: REG },
  },
});

describe('EZD-743 AC-1 a duct run on the plan', () => {
  it('an 8" round run (0, 0) → (96, 0) is two hidden lines 4" each side and 8"Ø at (48, 0)', () => {
    const o = runData(
      [
        { x: 0, y: 0 },
        { x: 96, y: 0 },
      ],
      { shape: 'round', diameter: 8 },
    ) as ModelObject;
    const items = ductRunItems([o], F1, 7);
    const lines = items.filter((i) => i.kind === 'line');
    expect(lines.map((l) => l.kind === 'line' && [l.from, l.to])).toEqual([
      [
        { x: 0, y: 4 },
        { x: 96, y: 4 },
      ],
      [
        { x: 0, y: -4 },
        { x: 96, y: -4 },
      ],
    ]);
    expect(lines.every((l) => l.kind === 'line' && l.role === 'hidden')).toBe(true);
    const text = items.filter((i) => i.kind === 'text');
    expect(text).toHaveLength(1);
    expect(text[0]).toMatchObject({ text: '8"Ø', at: { x: 48, y: 0 }, rotationDeg: 0 });
    expect(items.every((i) => i.layer === 'new' && i.objectId === RUN)).toBe(true);
  });

  it('a 14" x 8" run with a corner is mitred at its 14" width; the label sits on the longest segment', () => {
    const o = runData(
      [
        { x: 0, y: 0 },
        { x: 0, y: 60 },
        { x: 96, y: 60 },
      ],
      { shape: 'rectangular', width: 14, height: 8 },
    ) as ModelObject;
    const items = ductRunItems([o], F1, 7);
    const lines = items.filter((i) => i.kind === 'line');
    expect(lines).toHaveLength(4);
    const close = (p: { x: number; y: number }, x: number, y: number) =>
      Math.abs(p.x - x) < 1e-9 && Math.abs(p.y - y) < 1e-9;
    const ends = lines.flatMap((l) => (l.kind === 'line' ? [l.from, l.to] : []));
    // The outer side runs x = -7 then y = 67, meeting at (-7, 67); the inner side x = 7 then y = 53, at (7, 53).
    for (const [x, y] of [
      [-7, 0],
      [-7, 67],
      [96, 67],
      [7, 0],
      [7, 53],
      [96, 53],
    ] as const)
      expect(ends.some((p) => close(p, x, y))).toBe(true);
    expect(items.find((i) => i.kind === 'text')).toMatchObject({
      text: '14"x8"',
      at: { x: 48, y: 60 },
      rotationDeg: 0,
    });
  });

  it('a vertical run reads upright (its label turned to -90 or 90, never upside down)', () => {
    const o = runData(
      [
        { x: 0, y: 96 },
        { x: 0, y: 0 },
      ],
      { shape: 'round', diameter: 6 },
    ) as ModelObject;
    const text = ductRunItems([o], F1, 7).find((i) => i.kind === 'text');
    expect(text?.kind === 'text' && text.rotationDeg).toBe(90);
  });

  it('draws only the runs of the given floor', () => {
    const o = runData(
      [
        { x: 0, y: 0 },
        { x: 96, y: 0 },
      ],
      { shape: 'round', diameter: 8 },
    ) as ModelObject;
    expect(ductRunItems([o], uid(99), 7)).toEqual([]);
  });
});

describe('EZD-743 AC-EZD-743-2 moving the register moves the end of its duct run', () => {
  const placedRun = () => {
    const r = run([
      { type: 'press', at: { x: 0, y: 0 } },
      { type: 'press', at: { x: 0, y: 60 } },
      { type: 'press', at: { x: 96, y: 60 } },
    ]);
    return applyChanges(world(), [
      ductRunChange({ id: RUN, type: 'duct_run', data: r.placed[0]! }),
    ]);
  };

  it('a register moved 24" east is written with its run, whose end is now (120, 60)', () => {
    const objects = placedRun();
    const models = mechanicalOn(objects, F1);
    const outcome = clickOutcome(models, [REG], { x: 24, y: 0 });
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.changed).toHaveLength(1);
    const changes = moveEditChanges(objects, F1, outcome.changed, idSeq(50), NO_NUMBERS);
    const reg = changes.find((c) => c.id === REG);
    expect((reg!.value!.data as { geometry: { center: unknown } }).geometry.center).toEqual({
      x: 120,
      y: 60,
    });
    const after = changes.find((c) => c.id === RUN);
    expect(after).toBeDefined();
    expect((after!.value!.data as { geometry: { points: unknown } }).geometry.points).toEqual([
      { x: 0, y: 0 },
      { x: 0, y: 60 },
      { x: 120, y: 60 },
    ]);
    expect(applyChanges(objects, changes).get(RUN)?.data).toMatchObject({
      attributes: { startId: AH, endId: REG },
    });
  });

  it('moving the air handler moves the start; a register on no run moves alone', () => {
    const objects = placedRun();
    const models = mechanicalOn(objects, F1);
    const ah = clickOutcome(models, [AH], { x: 0, y: -12 });
    expect(ah.ok).toBe(true);
    if (!ah.ok) return;
    const changes = moveEditChanges(objects, F1, ah.changed, idSeq(50), NO_NUMBERS);
    const pts = (changes.find((c) => c.id === RUN)!.value!.data as { geometry: { points: unknown[] } })
      .geometry.points;
    expect(pts[0]).toEqual({ x: 0, y: -12 });
    expect(pts[2]).toEqual({ x: 96, y: 60 });
    const ret = clickOutcome(models, [RET], { x: 5, y: 5 });
    expect(ret.ok).toBe(true);
    if (!ret.ok) return;
    const alone = moveEditChanges(objects, F1, ret.changed, idSeq(50), NO_NUMBERS);
    expect(alone.map((c) => c.id)).toEqual([RET]);
  });

  it('a selected run and its register moved together keep their shape (the run is not shifted twice)', () => {
    const objects = placedRun();
    const models = mechanicalOn(objects, F1);
    const both = clickOutcome(models, [REG, RUN], { x: 10, y: 0 });
    expect(both.ok).toBe(true);
    if (!both.ok) return;
    const changes = moveEditChanges(objects, F1, both.changed, idSeq(50), NO_NUMBERS);
    expect(changes.filter((c) => c.id === RUN)).toHaveLength(1);
    expect(
      (changes.find((c) => c.id === RUN)!.value!.data as { geometry: { points: unknown } }).geometry
        .points,
    ).toEqual([
      // EZD-2114: the start stays on the air handler, which did not move.
      { x: 0, y: 0 },
      { x: 10, y: 60 },
      { x: 106, y: 60 },
    ]);
  });
});
