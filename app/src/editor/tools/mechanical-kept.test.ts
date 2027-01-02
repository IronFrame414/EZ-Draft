// EZD-3091 (AC-EZD-3091-3; audit decision 2 keeps the mechanical layout and its code rules, only the sheets go): with
// the mechanical sheets removed, the Fixtures tool still places an air handler and a supply register on the plan, the
// Duct run tool still draws a run tied to both, and the mechanical code rules still run on them in a check. The
// existing mechanical tool and rule tests (duct-tool, mechanical-layer, selection-edit.duct-run, ceiling-hvac,
// fbc-mechanical-1, fbc-mechanical-2) are unchanged.
// Expected values: the air handler's starting size 22" x 22" (fixture-tool MECHANICAL_SIZES, EZD-731); M-004's check
// text "30 x 30 in." working space in front of the unit (vault/spec/code-rules.json; EZD-624 Settled). By hand: the
// room (0,0)-(120,120) has wall 1 along y = 0 (its body y -4.5 to 0). An air handler at (60, 30), axis +x, faces -y;
// its front face is y = 30 - 11 = 19, so its 30" space runs to y = -11, across wall 1: M-004 fails. At (60, 60) the
// space runs y 49 to 19, clear of every wall: no M-004 result.
import { describe, expect, it } from 'vitest';
import { runCodeCheck, type ModelObject, type Point } from '@ezdraft/geometry';
import { chain, roomObj } from '../../../../packages/geometry/src/rooms/test-utils/fixtures';
import { appRuleRegistry } from '../../lib/code-check/registry';
import { initialDuctState, reduceDuct, type DuctHvac } from './duct-tool';
import { mechanicalChoice, placeFixture } from './fixture-tool';
import { ductRunChange, mechanicalOn } from './model-changes';
import type { ToolInput } from './tool-defs';
import { applyChanges, baseObjects, F1, uid } from './test-utils/fixtures';

const AH = uid(300);
const REG = uid(301);
const RUN = uid(302);
const ROOM = uid(100);

const rect = (w: number, d: number): Point[] => [
  { x: 0, y: 0 },
  { x: w, y: 0 },
  { x: w, y: d },
  { x: 0, y: d },
];

const place = (id: string, kind: 'air_handler' | 'supply', at: Point) => {
  const c = placeFixture(mechanicalChoice(kind), at, { level: F1, objects: [], newId: () => id, status: 'new' });
  expect(c).not.toBeNull();
  return c!;
};

// The plan with the air handler at `ahAt`, a supply register and a duct run drawn between them with the tool.
function layout(ahAt: Point) {
  const objects = applyChanges(baseObjects(), [place(AH, 'air_handler', ahAt), place(REG, 'supply', { x: 100, y: 100 })]);
  const hvacs = mechanicalOn(objects, F1).filter((o) => o.type === 'hvac') as DuctHvac[];
  const ctx = { level: F1, status: 'new' as const, hvacs };
  const inputs: ToolInput[] = [
    { type: 'press', at: ahAt },
    { type: 'press', at: { x: ahAt.x, y: 100 } },
    { type: 'press', at: { x: 100, y: 100 } },
  ];
  let state = initialDuctState();
  const placed = [];
  for (const i of inputs) {
    const step = reduceDuct(state, i, ctx);
    state = step.state;
    if (step.place !== null) placed.push(step.place);
  }
  expect(placed).toHaveLength(1);
  return applyChanges(objects, [ductRunChange({ id: RUN, type: 'duct_run', data: placed[0]! })]);
}

const walls = (): ModelObject[] =>
  chain(1, rect(120, 120)).map((w) => ({ ...w, data: { ...w.data, status: 'existing' } }) as ModelObject);
const room = (): ModelObject => {
  const r = roomObj(ROOM, rect(120, 120), 'Room', F1);
  return { ...r, data: { ...r.data, status: 'existing', attributes: { ...r.data.attributes, roomType: 'living' } } } as ModelObject;
};

const check = (objects: ModelObject[]) =>
  runCodeCheck({
    model: { objects },
    edition: 'fbc9_nec2023',
    registry: appRuleRegistry(),
    verifiedRuleIds: new Set(),
    project: {},
  });

describe('EZD-3091 AC-EZD-3091-3 the mechanical layout and its code rules stay', () => {
  it('the tools place the air handler, the register and a duct run tied to both on the plan', () => {
    const mech = mechanicalOn(layout({ x: 60, y: 60 }), F1);
    expect(mech.find((o) => o.id === AH)).toMatchObject({ type: 'hvac', data: { attributes: { kind: 'air_handler', width: 22, depth: 22 } } });
    expect(mech.find((o) => o.id === REG)).toMatchObject({ type: 'hvac', data: { attributes: { kind: 'supply' } } });
    expect(mech.find((o) => o.id === RUN)).toMatchObject({ type: 'duct_run', data: { attributes: { startId: AH, endId: REG } } });
  });

  it('M-004 runs in a check on the placed air handler: its 30" front space across a wall fails, a clear one passes', () => {
    const model = (at: Point) => [...walls(), room(), ...mechanicalOn(layout(at), F1)];
    const m004 = (at: Point) => check(model(at)).filter((r) => r.ruleId === 'M-004');
    expect(m004({ x: 60, y: 30 })).toEqual([expect.objectContaining({ status: 'fail', objectId: AH })]);
    expect(m004({ x: 60, y: 60 })).toEqual([]);
  });
});
