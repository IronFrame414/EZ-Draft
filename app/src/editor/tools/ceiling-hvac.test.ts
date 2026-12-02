// EZD-512 HVAC objects (AC-EZD-512-1 "A diffuser in an ACT area snaps into a tile."; AC-EZD-512-2 "A ceiling with no
// HVAC objects gives no warning."; S05 Controls "HVAC diffuser or return | Ceiling rail | Places supply diffuser,
// return or exhaust fan. In ACT, snaps into a tile. | Edit model."; Q-0780 "Supply diffusers, returns and exhaust fans
// on the RCP (EZD-512) are placed only if the user wants them, print on A6.0 when placed, and nothing requires them";
// vault/build/assumptions/EZD-512.md Settled rows: kind `exhaust_fan` and `mount` (`ceiling`/`plan`, a stored register
// reads as `plan`), only `ceiling` items draw on the RCP, starting sizes supply 10" x 4", return 20" x 20", exhaust fan
// 10" x 10", new ones take the View's status, in ACT the centre snaps to the tile and the size is kept).
// Fixture: the EZD-511 grid room, 114" x 94" at the origin, balanced at half a tile: cross tees at x = 21, 45, 69, 93
// and mains at y = 23, 47, 71 (act-grid.test.tsx header, hand worked from the S05 rule). A click at (50, 50) is in the
// tile 45..69 by 47..71, whose centre is (57, 59). No browser.
import {
  isOffCeiling,
  parseStoredObject,
  plumbingRuleSets1,
  runCodeCheck,
  type ModelObject,
  type Point,
} from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { bathClearanceRuleSets } from '@ezdraft/geometry/checks';
import { CODE_EDITIONS } from '../../lib/code-edition/editions';
import { ceilingRuleSets } from '../../lib/code-check/ceiling-rules';
import { fbcResidentialCh3RuleSets } from '../../lib/code-check/fbc-residential-ch3-rules';
import { fbcResidentialCh3bRuleSets } from '../../lib/code-check/fbc-residential-ch3b-rules';
import { appRuleRegistry } from '../../lib/code-check/registry';
import { onRcp } from '../../lib/sheets/rcp-kinds';
import { orphanFlags } from '../../lib/sheets/issue-checklist';
import { flaggedCeilingIds, rcpList } from '../ceiling/rcp';
import { levelModelObjects } from '../inspector/inspector-edits';
import { createModelStore } from '../model/model-store';
import type { Objects } from '../model/patches';
import { planDrawingList } from '../plan/batches';
import type { PlanPointerEvent } from '../plan/input';
import { planDetailItems } from '../../lazy/room-fields/details-drawing';
import { placeActGrid } from './act-grid-edits';
import { DEVICE_TOOL_KINDS, createDeviceChoice } from './ceiling-device-tool';
import { deviceToolReceiver } from './ceiling-device-receiver';
import { placeCeilingDevice, type CeilingDeviceKind } from './fixture-tool';
import { DOOR, F1, roomValue, uid } from './test-utils/fixtures';

const P = (x: number, y: number): Point => ({ x, y });
const ROOM_ID = uid(60);
const GRID_ID = uid(90);
const HVAC_ID = uid(91);
const HALF = 0.5;

function room(): Map<string, ObjectValue> {
  const objects = new Map(DOOR);
  objects.set(ROOM_ID, roomValue([P(0, 0), P(114, 0), P(114, 94), P(0, 94)], 'Laundry', null));
  return objects;
}

function withGrid(objects = room()): Map<string, ObjectValue> {
  const r = placeActGrid(objects, F1, P(50, 50), 'new', () => GRID_ID, HALF);
  if (r.kind !== 'placed') throw new Error('not placed');
  const next = new Map(objects);
  next.set(r.change.id, r.change.value!);
  return next;
}

const floorList = (objects: Objects) =>
  planDrawingList(objects, { extraItems: planDetailItems }, null, null);

const click = (model: Point): PlanPointerEvent =>
  ({ kind: 'click', model }) as unknown as PlanPointerEvent;

function placeHvac(
  objects: Objects,
  kind: CeilingDeviceKind,
  at: Point,
  status: 'existing' | 'demo' | 'new' = 'new',
) {
  const store = createModelStore({ objects });
  const choice = createDeviceChoice();
  choice.set('hvac', kind);
  const selected: string[][] = [];
  deviceToolReceiver({
    store,
    tool: 'hvac',
    choice,
    chosenFloor: () => F1,
    newStatus: () => status,
    newId: () => HVAC_ID,
    select: (ids) => selected.push([...ids]),
    onMessage: () => {},
    place: placeCeilingDevice,
    actMinShare: () => HALF,
  })(click(at));
  return { objects: store.getState().objects, placed: store.getState().objects.get(HVAC_ID), selected };
}

const dataOf = (v: ObjectValue | undefined) =>
  v?.data as {
    geometry: { center: Point };
    status: string;
    attributes: { kind: string; width: number; depth: number; mount?: string };
  };

describe('EZD-512 the HVAC diffuser or return tool', () => {
  it('places a supply diffuser, a return or an exhaust fan; the supply is the starting choice', () => {
    expect(DEVICE_TOOL_KINDS.hvac).toEqual(['supply', 'return', 'exhaust_fan']);
    expect(createDeviceChoice().get('hvac')).toBe('supply');
  });

  it('AC-EZD-512-1 a supply diffuser clicked in an ACT area snaps to the centre of the tile, its size kept', () => {
    const { placed, selected } = placeHvac(withGrid(), 'supply', P(50, 50));
    expect(placed?.type).toBe('hvac');
    const d = dataOf(placed);
    expect(d.geometry.center).toEqual({ x: 57, y: 59 });
    expect(d.attributes).toEqual({ kind: 'supply', width: 10, depth: 4, mount: 'ceiling' });
    expect(d.status).toBe('new');
    expect(selected).toEqual([[HVAC_ID]]);
  });

  it('AC-EZD-512-1 a return and an exhaust fan snap into the same tile at their own sizes', () => {
    const ret = dataOf(placeHvac(withGrid(), 'return', P(60, 65)).placed);
    expect(ret.geometry.center).toEqual({ x: 57, y: 59 });
    expect(ret.attributes).toEqual({ kind: 'return', width: 20, depth: 20, mount: 'ceiling' });
    const fan = dataOf(placeHvac(withGrid(), 'exhaust_fan', P(50, 50)).placed);
    expect(fan.geometry.center).toEqual({ x: 57, y: 59 });
    expect(fan.attributes).toEqual({ kind: 'exhaust_fan', width: 10, depth: 10, mount: 'ceiling' });
  });

  it('outside an ACT area the item is placed at the click, with the View status', () => {
    const d = dataOf(placeHvac(room(), 'supply', P(50, 50), 'existing').placed);
    expect(d.geometry.center).toEqual({ x: 50, y: 50 });
    expect(d.status).toBe('existing');
  });

  it('the placed item is a valid stored hvac object and draws on the RCP', () => {
    const { objects, placed } = placeHvac(withGrid(), 'exhaust_fan', P(50, 50));
    const parsed = parseStoredObject({
      id: HVAC_ID,
      type: 'hvac',
      schema_version: placed!.schemaVersion,
      data: placed!.data,
    });
    expect(parsed.ok).toBe(true);
    const list = rcpList(floorList(objects), objects);
    expect(list!.items.some((i) => i.objectId === HVAC_ID)).toBe(true);
  });
});

describe('EZD-512 ceiling versus plan registers', () => {
  const register = (mount?: 'ceiling' | 'plan') => ({
    geometry: { center: P(50, 50), axis: P(1, 0) },
    status: 'new',
    level: F1,
    attributes: { kind: 'supply', width: 10, depth: 4, ...(mount ? { mount } : {}) },
  });

  it('a stored register with no mount still parses and reads as a plan register, off the RCP', () => {
    const parsed = parseStoredObject({ id: HVAC_ID, type: 'hvac', schema_version: 1, data: register() });
    expect(parsed.ok).toBe(true);
    expect(onRcp('hvac', register())).toBe(false);
    expect(onRcp('hvac', register('plan'))).toBe(false);
    expect(onRcp('hvac', register('ceiling'))).toBe(true);
  });

  it('only a ceiling item is a hosted ceiling item: a plan register outside every room is not flagged', () => {
    const out = (mount?: 'ceiling' | 'plan') =>
      ({
        id: HVAC_ID,
        type: 'hvac',
        data: { ...register(mount), geometry: { center: P(300, 300), axis: P(1, 0) } },
      }) as unknown as ModelObject;
    const objects = levelModelObjects(room(), F1);
    expect(isOffCeiling(out(), objects)).toBe(false);
    expect(isOffCeiling(out('plan'), objects)).toBe(false);
    expect(isOffCeiling(out('ceiling'), objects)).toBe(true);
  });
});

describe('EZD-512 vents are optional (Q-0780)', () => {
  it('AC-EZD-512-2 a ceiling with no HVAC objects gives no warning', () => {
    const objects = withGrid();
    const all = levelModelObjects(objects, F1);
    expect(all.some((o) => o.type === 'hvac')).toBe(false);
    const results = runCodeCheck({
      model: { objects: all },
      edition: 'fbc9_nec2023',
      registry: appRuleRegistry(),
      verifiedRuleIds: new Set(),
      project: {},
    });
    // EZD-611b: the Florida Residential rules add checklist items and values to enter for the room; the ceiling
    // checks (company rules) still give nothing, and no rule gives a warning. EZD-2061: "no rule" is the rule sets
    // registered here (company, plumbing 1, Florida Residential Ch. 3 parts 1 and 2), so a rule set added later
    // tests itself and does not change this one.
    const underTest = new Set(
      [
        ...bathClearanceRuleSets(CODE_EDITIONS),
        ...ceilingRuleSets(CODE_EDITIONS),
        ...plumbingRuleSets1(CODE_EDITIONS),
        ...fbcResidentialCh3RuleSets(CODE_EDITIONS),
        ...fbcResidentialCh3bRuleSets(CODE_EDITIONS),
      ].flatMap((set) => set.rules.map((r) => r.id)),
    );
    expect(results.filter((r) => r.code === 'company')).toEqual([]);
    expect(results.filter((r) => underTest.has(r.ruleId) && r.status === 'fail')).toEqual([]);
    expect(orphanFlags(all)).toEqual([]);
    expect(flaggedCeilingIds(objects, F1).size).toBe(0);
    const list = rcpList(floorList(objects), objects);
    expect(list!.items.some((i) => i.layer === 'flagged')).toBe(false);
  });
});
