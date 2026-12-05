// EZD-630 (vault/build/assumptions/EZD-630.md Settled "Panel position": the panel is placed on a wall from the
// Electrical device toolbar, as a "Panel" item, drawn with the standard panel mark; its facing is the room side of its
// host wall; a panel not placed gives cannot-check "Panel not placed on the plan"). Plan: a room 0..120 x 0..120 inside
// four walls whose thickness lies outside it; the panel starts where New circuit puts it, at (5, 5), on no wall.
import { parseStoredObject, type ModelObject, type Point } from '@ezdraft/geometry';
import { panelFrame } from '@ezdraft/geometry/code-check/rules/nec-100-230-1';
import { describe, expect, it } from 'vitest';
import type { ObjectValue } from '../../lib/outbox/model-api';
import type { MessageKey } from '../../server/messages/catalog';
import { en } from '../../server/messages/catalogs/en';
import { existingDetailItems } from '../ceiling/detail-marks';
import { createModelStore } from '../model/model-store';
import type { Objects } from '../model/patches';
import type { PlanPointerEvent } from '../plan/input';
import { baseObjects, F1, roomValue, uid, withWalls } from '../tools/test-utils/fixtures';
import { PANEL_MARK_DEPTH_IN, PANEL_MARK_WIDTH_IN } from './panel-place';
import { panelToolReceiver } from './panel-tool';
import { panelValue, PANEL_A, SUBPANEL_B } from './test-fixture';

const ROOM = uid(1);
const pt = (x: number, y: number): Point => ({ x, y });

function plan(withPanels = true): Map<string, ObjectValue> {
  let o: Objects = baseObjects();
  o = withWalls(o, 10, [pt(0, 0), pt(120, 0), pt(120, 120), pt(0, 120)], true, 'right');
  const m = new Map(o);
  m.set(ROOM, roomValue([pt(0, 0), pt(120, 0), pt(120, 120), pt(0, 120)], 'Laundry', null));
  if (withPanels) {
    m.set(PANEL_A, panelValue('Panel A', 200, null));
    m.set(SUBPANEL_B, panelValue('Panel B', 100, PANEL_A));
  }
  return m;
}
const thickness = () => (plan().get(uid(10))!.data as { attributes: { thickness: number } }).attributes.thickness;

const click = (x: number, y: number): PlanPointerEvent => ({
  kind: 'click',
  model: { x, y },
  screen: { x, y },
  pointerType: 'mouse',
  shiftKey: false,
  altKey: false,
  ctrlKey: false,
  metaKey: false,
});

function setup(withPanels = true) {
  const store = createModelStore({ objects: plan(withPanels) });
  let selected: readonly string[] = [];
  const messages: MessageKey[] = [];
  const receive = panelToolReceiver({
    store,
    chosenFloor: () => F1,
    select: (ids) => (selected = ids),
    onMessage: (k) => messages.push(k),
  });
  return { store, receive, selected: () => selected, messages };
}

function parsed(objects: Objects): ModelObject[] {
  const out: ModelObject[] = [];
  for (const [id, v] of objects) {
    const r = parseStoredObject({ id, type: v.type, schema_version: v.schemaVersion, data: v.data });
    if (r.ok) out.push(r.object);
  }
  return out;
}
const pointOf = (objects: Objects, id: string) => (objects.get(id)!.data as { geometry: { point: Point } }).geometry.point;
const frameOf = (objects: Objects, id: string) => {
  const list = parsed(objects);
  return panelFrame({ objects: list } as never, list.find((o) => o.id === id) as never);
};

describe('EZD-630 Panel tool', () => {
  it('a panel New circuit made (on no wall) is not placed, so the code rules cannot check it', () => {
    expect(frameOf(plan(), PANEL_A)).toBeNull();
  });

  it('a click inside the room by the bottom wall puts Panel A in that wall, facing the room, in one undo step', () => {
    const t = setup();
    t.receive(click(60, 3));
    const objects = t.store.getState().objects;
    // Half an inch behind the room face (y = 0).
    expect(pointOf(objects, PANEL_A)).toEqual({ x: 60, y: -0.5 });
    expect(t.selected()).toEqual([PANEL_A]);
    const f = frameOf(objects, PANEL_A);
    expect(f?.room?.id).toBe(ROOM);
    expect(f?.front.y).toBe(1);
    t.store.undo();
    expect(pointOf(t.store.getState().objects, PANEL_A)).toEqual({ x: 5, y: 5 });
  });

  it('a click outside the building by that wall puts it facing outdoors', () => {
    const t = setup();
    t.receive(click(60, -thickness() - 2));
    const objects = t.store.getState().objects;
    expect(pointOf(objects, PANEL_A).y).toBeCloseTo(-thickness() + 0.5, 6);
    const f = frameOf(objects, PANEL_A);
    expect(f).not.toBeNull();
    expect(f!.room).toBeNull();
  });

  it('the next click places the next panel not yet on a wall (Panel B); with both placed, Panel A moves', () => {
    const t = setup();
    t.receive(click(60, 3));
    t.receive(click(117, 60));
    let objects = t.store.getState().objects;
    expect(pointOf(objects, SUBPANEL_B)).toEqual({ x: 120.5, y: 60 });
    expect(frameOf(objects, SUBPANEL_B)?.room?.id).toBe(ROOM);
    t.receive(click(60, 117));
    objects = t.store.getState().objects;
    expect(pointOf(objects, PANEL_A)).toEqual({ x: 60, y: 120.5 });
  });

  it('a click away from every wall, or with no panel in the model, changes nothing and says why', () => {
    const t = setup();
    t.receive(click(60, 60));
    expect(pointOf(t.store.getState().objects, PANEL_A)).toEqual({ x: 5, y: 5 });
    expect(t.messages).toEqual(['office.electrical.panel_tool.on_wall']);
    const u = setup(false);
    u.receive(click(60, 3));
    expect(u.messages).toEqual(['office.electrical.panel_tool.no_panel']);
    expect(en['office.electrical.panel_tool.on_wall']).toBe('Click on a wall to place the panel');
    expect(en['office.electrical.tool.panel']).toBe('Panel');
  });

  it('a placed panel draws the panel mark: a 14 x 4 in. rectangle in the wall behind its face, with a diagonal', () => {
    const t = setup();
    t.receive(click(60, 3));
    const items = existingDetailItems(parsed(t.store.getState().objects), 8).filter((i) => i.objectId === PANEL_A);
    expect(items).toHaveLength(5);
    const xs = items.flatMap((i) => (i.kind === 'line' ? [i.from.x, i.to.x] : []));
    const ys = items.flatMap((i) => (i.kind === 'line' ? [i.from.y, i.to.y] : []));
    expect(Math.min(...xs)).toBeCloseTo(60 - PANEL_MARK_WIDTH_IN / 2, 6);
    expect(Math.max(...xs)).toBeCloseTo(60 + PANEL_MARK_WIDTH_IN / 2, 6);
    expect(Math.max(...ys)).toBeCloseTo(0, 6);
    expect(Math.min(...ys)).toBeCloseTo(-Math.min(PANEL_MARK_DEPTH_IN, thickness()), 6);
    // Panel B, still on no wall, draws nothing.
    expect(existingDetailItems(parsed(t.store.getState().objects), 8).filter((i) => i.objectId === SUBPANEL_B)).toEqual([]);
  });
});

