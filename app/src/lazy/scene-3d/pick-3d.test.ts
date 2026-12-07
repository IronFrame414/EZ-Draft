// EZD-1007 (S07 Controls "Click object", "Right-click object", "Apply finish"; Decision 7; vault/build/assumptions/
// EZD-1007.md Settled "Picking" ("click picks the smallest object, repeated clicks cycle outward"), "What Apply finish
// works on", "Object details and canvas tag" ("beams '{code} · {W×H} · {bottom AFF}' ... others their plan label and
// size")). The scene is a stub that answers a fixed hit list, smallest first. Expected lengths are written as the plan
// writes them at 1/16" (geometry length.test.ts T14: 120 → 10' 0", 150 → 12' 6").
import { Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { ObjectValue } from '../../lib/outbox/model-api';
import {
  createSelectionPick3d,
  createPick3d,
  finishChange,
  finishGroups,
  finishOf,
  finishTarget,
  tagText,
  type TagWords,
} from './pick-3d';
import type { Picked3d, PickSurface } from './scene';

const CAB = 'a0000000-0000-4000-8000-000000000001';
const WALL = 'a0000000-0000-4000-8000-000000000002';
const ROOM = 'a0000000-0000-4000-8000-000000000003';
const BEAM = 'a0000000-0000-4000-8000-000000000004';
const TOP = 'a0000000-0000-4000-8000-000000000005';
const ITEM = 'c0000000-0000-4000-8000-000000000001';

const hit = (id: string, type: string, surface: Picked3d['surface'] = null): Picked3d => ({
  id,
  type,
  surface,
  point: new Vector3(1, 2, 3),
});

function stubScene(hits: Picked3d[]) {
  return { pickObjects: vi.fn(() => hits) };
}

const ndc = { x: 0, y: 0 };

describe('EZD-1007 the 3D pick', () => {
  it('a click picks the smallest object; clicks at the same spot cycle outward and round', () => {
    const scene = stubScene([hit(CAB, 'cabinet_box'), hit(WALL, 'wall', 'right')]);
    const onPick = vi.fn();
    const pick = createPick3d({ scene, onPick });
    pick.click(ndc, { x: 100, y: 100 });
    expect(pick.get().picked?.id).toBe(CAB);
    pick.click(ndc, { x: 102, y: 101 });
    expect(pick.get().picked?.id).toBe(WALL);
    pick.click(ndc, { x: 101, y: 100 });
    expect(pick.get().picked?.id).toBe(CAB);
    // A click somewhere else starts again from the smallest (the same pick: the selection is not told again).
    pick.click(ndc, { x: 300, y: 100 });
    expect(pick.get().picked?.id).toBe(CAB);
    expect(onPick.mock.calls.map((c) => (c[0] as Picked3d | null)?.id)).toEqual([CAB, WALL, CAB]);
  });

  it('a double-click (second click within 300 ms) keeps the pick; a slower second click cycles', () => {
    const scene = stubScene([hit(CAB, 'cabinet_box'), hit(WALL, 'wall', 'right')]);
    const pick = createPick3d({ scene });
    pick.click(ndc, { x: 10, y: 10 }, 1000);
    pick.click(ndc, { x: 10, y: 10 }, 1100);
    expect(pick.get().picked?.id).toBe(CAB);
    pick.click(ndc, { x: 10, y: 10 }, 1500);
    expect(pick.get().picked?.id).toBe(WALL);
  });

  it('a click on nothing clears the pick and tells the selection', () => {
    const scene = stubScene([hit(WALL, 'wall', 'left')]);
    const onPick = vi.fn();
    const pick = createPick3d({ scene, onPick });
    pick.click(ndc, { x: 10, y: 10 });
    scene.pickObjects.mockReturnValue([]);
    pick.click(ndc, { x: 10, y: 10 });
    expect(pick.get().picked).toBeNull();
    expect(onPick).toHaveBeenLastCalledWith(null);
  });

  it('a right-click picks the object under it and opens the menu there; on nothing no menu opens', () => {
    const scene = stubScene([hit(WALL, 'wall', 'right')]);
    const pick = createPick3d({ scene });
    pick.openMenu(ndc, { x: 40, y: 50 });
    expect(pick.get()).toMatchObject({ picked: { id: WALL }, menu: { x: 40, y: 50 } });
    pick.closeMenu();
    expect(pick.get().menu).toBeNull();
    expect(pick.get().picked?.id).toBe(WALL);
    scene.pickObjects.mockReturnValue([]);
    pick.openMenu(ndc, { x: 1, y: 1 });
    expect(pick.get()).toMatchObject({ picked: null, menu: null });
  });

  it('a right-click on the picked object keeps it (not the smallest under the point)', () => {
    const scene = stubScene([hit(CAB, 'cabinet_box'), hit(WALL, 'wall', 'right')]);
    const pick = createPick3d({ scene });
    pick.click(ndc, { x: 5, y: 5 });
    pick.click(ndc, { x: 5, y: 5 });
    expect(pick.get().picked?.id).toBe(WALL);
    pick.openMenu(ndc, { x: 5, y: 5 });
    expect(pick.get().picked?.id).toBe(WALL);
  });

  it('Apply finish opens the Finish picker; a new pick closes it', () => {
    const scene = stubScene([hit(WALL, 'wall', 'right')]);
    const pick = createPick3d({ scene });
    pick.openMenu(ndc, { x: 5, y: 5 });
    pick.setFinishOpen(true);
    expect(pick.get()).toMatchObject({ menu: null, finishOpen: true });
    pick.click(ndc, { x: 50, y: 50 });
    expect(pick.get().finishOpen).toBe(false);
  });
});

const v = (type: string, attributes: Record<string, unknown>, rest: Record<string, unknown> = {}): ObjectValue => ({
  type,
  schemaVersion: 7,
  data: { status: 'existing', level: 'f', attributes, ...rest },
});

describe('EZD-1007 what Apply finish works on and what it writes', () => {
  it('wall faces, floors, ceilings, beam sets and tops take a finish; cabinets, fixtures and devices do not', () => {
    expect(finishTarget(hit(WALL, 'wall', 'left'))).toEqual({ kind: 'wall', id: WALL, face: 'left' });
    expect(finishTarget(hit(ROOM, 'room', 'floor'))).toEqual({ kind: 'floor', id: ROOM });
    expect(finishTarget(hit(ROOM, 'room', 'ceiling'))).toEqual({ kind: 'ceiling', id: ROOM });
    expect(finishTarget(hit(BEAM, 'beam'))).toEqual({ kind: 'beam', id: BEAM });
    expect(finishTarget(hit(TOP, 'countertop_piece'))).toEqual({ kind: 'top', id: TOP });
    for (const type of ['cabinet_box', 'fixture', 'electrical_device']) expect(finishTarget(hit(CAB, type))).toBeNull();
    expect(finishTarget(null)).toBeNull();
  });

  it('beam finishes pick from Trim and beams (Q-0768); tops from Countertops', () => {
    expect(finishGroups({ kind: 'beam', id: BEAM })).toEqual(['trim_beams']);
    expect(finishGroups({ kind: 'top', id: TOP })).toEqual(['countertops']);
  });

  it('a wall face finish is written on that face only; a wall with none reads none on both faces', () => {
    const objects = new Map([[WALL, v('wall', { thickness: 4.5 })]]);
    const t = { kind: 'wall' as const, id: WALL, face: 'right' as const };
    expect(finishOf(objects, t)).toBeNull();
    const change = finishChange(objects, t, ITEM)!;
    expect((change.value!.data.attributes as Record<string, unknown>).finishItemId).toEqual({
      left: null,
      right: ITEM,
    });
    expect((change.value!.data.attributes as Record<string, unknown>).thickness).toBe(4.5);
    const after = new Map([[WALL, change.value!]]);
    expect(finishOf(after, t)).toBe(ITEM);
    expect(finishOf(after, { ...t, face: 'left' })).toBeNull();
    // The same item again changes nothing; null takes it off.
    expect(finishChange(after, t, ITEM)).toBeNull();
    expect(
      (finishChange(after, t, null)!.value!.data.attributes as Record<string, unknown>).finishItemId,
    ).toEqual({ left: null, right: null });
  });

  it('floors, ceilings, beam sets and tops write their own fields', () => {
    const objects = new Map([
      [ROOM, v('room', { name: 'Kitchen' })],
      [BEAM, v('beam', { finishItemId: null })],
      [TOP, v('countertop_piece', { materialItemId: null })],
    ]);
    const attrs = (c: ReturnType<typeof finishChange>) => c!.value!.data.attributes as Record<string, unknown>;
    expect(attrs(finishChange(objects, { kind: 'floor', id: ROOM }, ITEM)).floorFinishItemId).toBe(ITEM);
    expect(attrs(finishChange(objects, { kind: 'ceiling', id: ROOM }, ITEM)).ceilingFinishItemId).toBe(ITEM);
    expect(attrs(finishChange(objects, { kind: 'beam', id: BEAM }, ITEM)).finishItemId).toBe(ITEM);
    expect(attrs(finishChange(objects, { kind: 'top', id: TOP }, ITEM)).materialItemId).toBe(ITEM);
  });
});

describe('EZD-1007 the canvas tag', () => {
  const words: TagWords = {
    beam: 'Faux beams',
    wall: (n) => (n === null ? 'Wall' : `Wall ${n}`),
    aff: (h) => `${h} AFF`,
    object: 'Object',
  };

  it('a beam set: name · W×H as the board writes a section · bottom of beam AFF from the model', () => {
    const objects = new Map([[BEAM, v('beam', { width: 6, height: 8, heightAff: 150 })]]);
    expect(tagText(objects, hit(BEAM, 'beam'), words)).toBe('Faux beams · 6×8 · 12\' 6" AFF');
  });

  it('a wall: its number and length; a room: its plan label', () => {
    const objects = new Map([
      [WALL, v('wall', { number: 3 }, { geometry: { start: { x: 0, y: 0 }, end: { x: 0, y: 120 } } })],
      [
        ROOM,
        v(
          'room',
          { name: 'Kitchen' },
          {
            geometry: {
              boundary: [
                { x: 0, y: 0 },
                { x: 120, y: 0 },
                { x: 120, y: 120 },
                { x: 0, y: 120 },
              ],
            },
          },
        ),
      ],
    ]);
    expect(tagText(objects, hit(WALL, 'wall', 'left'), words)).toBe('Wall 3 · 10\' 0"');
    // 120" x 120" is 100 square feet (rooms/area.ts formatRoomLabel).
    expect(tagText(objects, hit(ROOM, 'room', 'floor'), words)).toBe('KITCHEN · 100 SF');
  });

  it('a cabinet: its code and width; anything else "Object"', () => {
    const objects = new Map([
      [CAB, v('cabinet_box', { code: 'B36', width: 36 })],
      [TOP, v('fixture', {})],
    ]);
    expect(tagText(objects, hit(CAB, 'cabinet_box'), words)).toBe('B36 · 3\' 0"');
    expect(tagText(objects, hit(TOP, 'fixture'), words)).toBe('Object');
  });
});

// EZD-1007 (Settled "Object details and canvas tag": "The inspector shows the same panel as Plan for that object"):
// the pick follows the editor's selection back, so the Finish section and tag never stand under another object's panel.
describe('EZD-1007 the pick and the editor selection stay one', () => {
  const A = 'a0000000-0000-4000-8000-00000000000a';
  const B = 'a0000000-0000-4000-8000-00000000000b';
  const ROOM = 'a0000000-0000-4000-8000-00000000000c';
  // A selection that, like the editor's, keeps only ids it can select (here: not the room).
  function selection() {
    let ids: readonly string[] = [];
    const listeners = new Set<() => void>();
    const calls: string[] = [];
    const set = (next: readonly string[]) => {
      ids = next;
      for (const l of [...listeners]) l();
    };
    return {
      calls,
      select(want: readonly string[]) {
        calls.push(`select ${want.join(',')}`);
        set(want.filter((id) => id !== ROOM));
      },
      clear() {
        calls.push('clear');
        set([]);
      },
      getUi: () => ({ ids }),
      subscribe(l: () => void) {
        listeners.add(l);
        return () => listeners.delete(l);
      },
    };
  }
  const sceneOf = (id: string, type: string, surface: PickSurface) => ({
    pickObjects: () => [{ id, type, surface, point: new Vector3() }],
  });

  it('pick A, then B is selected in Plan: the pick is dropped and B stays selected', () => {
    const sel = selection();
    const { pick } = createSelectionPick3d({ scene: sceneOf(A, 'wall', 'right'), selection: sel });
    pick.click({ x: 0, y: 0 }, { x: 0, y: 0 });
    expect(pick.get().picked?.id).toBe(A);
    expect(sel.getUi().ids).toEqual([A]);
    pick.setFinishOpen(true);
    sel.select([B]);
    expect(pick.get()).toEqual({ picked: null, menu: null, finishOpen: false });
    expect(finishTarget(pick.get().picked)).toBeNull();
    expect(sel.getUi().ids).toEqual([B]);
    expect(sel.calls).toEqual([`select ${A}`, `select ${B}`]);
  });

  it('a pick of B after A keeps B picked and selected (the pick itself selecting is not a change from outside)', () => {
    const sel = selection();
    let hit = A;
    const scene = { pickObjects: () => [{ id: hit, type: 'wall', surface: 'right' as const, point: new Vector3() }] };
    const { pick } = createSelectionPick3d({ scene, selection: sel });
    pick.click({ x: 0, y: 0 }, { x: 0, y: 0 });
    hit = B;
    pick.openMenu({ x: 0.5, y: 0 }, { x: 400, y: 0 });
    expect(pick.get().picked?.id).toBe(B);
    expect(pick.get().menu).toEqual({ x: 400, y: 0 });
    expect(sel.getUi().ids).toEqual([B]);
    // And B is then followed: the selection emptied drops it.
    sel.clear();
    expect(pick.get().picked).toBeNull();
  });

  it('Escape or a delete (the selection emptied) drops the pick without clearing again', () => {
    const sel = selection();
    const { pick } = createSelectionPick3d({ scene: sceneOf(A, 'wall', 'left'), selection: sel });
    pick.click({ x: 0, y: 0 }, { x: 0, y: 0 });
    sel.clear();
    expect(pick.get().picked).toBeNull();
    expect(sel.calls).toEqual([`select ${A}`, 'clear']);
  });

  it('a floor the selection does not hold stays picked until the selection changes', () => {
    const sel = selection();
    const { pick } = createSelectionPick3d({ scene: sceneOf(ROOM, 'room', 'floor'), selection: sel });
    pick.click({ x: 0, y: 0 }, { x: 0, y: 0 });
    expect(sel.getUi().ids).toEqual([]);
    expect(pick.get().picked?.id).toBe(ROOM);
    sel.select([B]);
    expect(pick.get().picked).toBeNull();
  });

  it('after the stop the selection no longer reaches the pick', () => {
    const sel = selection();
    const { pick, stop } = createSelectionPick3d({ scene: sceneOf(A, 'wall', 'right'), selection: sel });
    pick.click({ x: 0, y: 0 }, { x: 0, y: 0 });
    stop();
    sel.select([B]);
    expect(pick.get().picked?.id).toBe(A);
  });
});
