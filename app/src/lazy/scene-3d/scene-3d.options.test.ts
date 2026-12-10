// EZD-1010 (AC-EZD-1010-1 "Selecting option B shows B in the viewport"; S07 Option card; 03b rule 4; vault/build/
// assumptions/EZD-1010.md Settled "Which edits go where", "Current option"). Expected values are worked by hand: a 120"
// x 96" vaulted room of default walls (as scene-3d.ceiling.test.ts) with one Level-in-vault beam set, 6" wide and 8"
// high, its bottom at Height AFF: option A (the working copy) has it at 100", so its mesh spans z 100 to 108; option
// B's patch puts it at 90", so 90 to 98; option C's patch removes it.
import { CURRENT_SCHEMA_VERSION, createWallData, newRoomAttributes, type Point } from '@ezdraft/geometry';
import type { Mesh } from 'three';
import { describe, expect, it } from 'vitest';
import { createModelStore } from '../../editor/model/model-store';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { optionStatuses } from '../../lib/sends/composer';
import { createOptionView, duplicateCurrent } from './option-view';
import { createScene3d } from './scene';

const FLOOR = '10000000-0000-4000-8000-000000000001';
const W = [
  '20000000-0000-4000-8000-00000000000a',
  '20000000-0000-4000-8000-00000000000b',
  '20000000-0000-4000-8000-00000000000c',
  '20000000-0000-4000-8000-00000000000d',
];
const ROOM = '40000000-0000-4000-8000-000000000001';
const BEAM = '50000000-0000-4000-8000-000000000001';
const GROUP = '70000000-0000-4000-8000-000000000001';
const OPT_A = '80000000-0000-4000-8000-00000000000a';
const OPT_B = '80000000-0000-4000-8000-00000000000b';
const OPT_C = '80000000-0000-4000-8000-00000000000c';

const v = (type: string, data: unknown): ObjectValue => ({
  type,
  schemaVersion: CURRENT_SCHEMA_VERSION,
  data: data as Record<string, unknown>,
});

function wall(start: Point, end: Point) {
  const made = createWallData({ start, end, level: FLOOR, thicknessSide: 'right' });
  if (!made.ok) throw new Error('wall');
  return v('wall', made.data);
}

const beamData = (heightAff: number) => ({
  geometry: { roomId: ROOM, shift: { x: 0, y: 0 } },
  status: 'new',
  level: FLOOR,
  attributes: {
    placement: 'level_in_vault',
    heightAff,
    match: 'custom',
    matchRoomId: null,
    width: 6,
    height: 8,
    layout: { by: 'count', count: 1 },
    length: null,
    direction: 'across_ridge',
    endDetail: 'square',
  },
});

const option = (label: 'A' | 'B' | 'C', modelDelta: unknown[]) =>
  v('design_option', {
    groupId: GROUP,
    groupName: 'Family room · faux beams',
    label,
    name: `Option ${label}`,
    status: 'draft',
    modelDelta,
  });

function model(): Map<string, ObjectValue> {
  return new Map<string, ObjectValue>([
    [FLOOR, v('floor', { name: 'Floor 1', order: 1 })],
    [W[0]!, wall({ x: 0, y: 0 }, { x: 0, y: 96 })],
    [W[1]!, wall({ x: 0, y: 96 }, { x: 120, y: 96 })],
    [W[2]!, wall({ x: 120, y: 96 }, { x: 120, y: 0 })],
    [W[3]!, wall({ x: 120, y: 0 }, { x: 0, y: 0 })],
    [
      ROOM,
      v('room', {
        geometry: {
          boundary: [
            { x: 0, y: 0 },
            { x: 0, y: 96 },
            { x: 120, y: 96 },
            { x: 120, y: 0 },
          ],
        },
        status: 'existing',
        level: FLOOR,
        attributes: {
          ...newRoomAttributes('Family room'),
          ceilingType: 'vaulted',
          ceiling: {
            heightsBy: 'pitch',
            wallHeights: [],
            pointHeights: [],
            pitch: 4,
            ridge: { start: { x: 0, y: 48 }, end: { x: 120, y: 48 }, height: 112 },
          },
        },
        closureOverride: null,
      }),
    ],
    [BEAM, v('beam', beamData(100))],
    [OPT_A, option('A', [])],
    [OPT_B, option('B', [{ op: 'replace', object: { id: BEAM, type: 'beam', data: beamData(90) } }])],
    [OPT_C, option('C', [{ op: 'remove', id: BEAM }])],
  ]);
}

const heights = (mesh: unknown): Set<number> => {
  const p = (mesh as Mesh).geometry.getAttribute('position');
  const out = new Set<number>();
  for (let i = 0; i < p.count; i++) out.add(Math.round(p.getZ(i) * 1e6) / 1e6);
  return out;
};

describe('EZD-1010 design options in the 3D scene', () => {
  it('AC-EZD-1010-1: selecting option B shows B in the viewport; A shows the working copy; C its removal', () => {
    const base = createModelStore({ objects: model() });
    const view = createOptionView(base);
    const scene = createScene3d({ store: view.store });
    // The 3D tab opens on option A (the working copy).
    expect(view.getChoice().option?.data.label).toBe('A');
    expect(heights(scene.meshOf(BEAM))).toEqual(new Set([100, 108]));

    view.select(OPT_B);
    expect(view.getChoice().option?.id).toBe(OPT_B);
    expect(heights(scene.meshOf(BEAM))).toEqual(new Set([90, 98]));
    // Only the patched beam set is rebuilt; the walls keep their meshes.
    expect(scene.stats().lastRebuilt).toContain(BEAM);
    for (const id of W) expect(scene.stats().lastRebuilt).not.toContain(id);

    view.select(OPT_C);
    expect(scene.meshOf(BEAM)).toBeUndefined();

    view.select(OPT_A);
    expect(heights(scene.meshOf(BEAM))).toEqual(new Set([100, 108]));
    // The working copy never changed.
    expect((base.getState().objects.get(BEAM)!.data.attributes as { heightAff: number }).heightAff).toBe(100);
    scene.dispose();
    view.dispose();
  });

  it('with B selected an edit becomes B\'s patch, one undo step, and the working copy is unchanged', () => {
    const base = createModelStore({ objects: model() });
    const view = createOptionView(base);
    const scene = createScene3d({ store: view.store });
    view.select(OPT_B);
    view.store.applyEdit([{ id: BEAM, value: v('beam', beamData(84)) }]);
    expect(heights(scene.meshOf(BEAM))).toEqual(new Set([84, 92]));
    expect((base.getState().objects.get(BEAM)!.data.attributes as { heightAff: number }).heightAff).toBe(100);
    const delta = base.getState().objects.get(OPT_B)!.data.modelDelta as { op: string; object: { data: unknown } }[];
    expect(delta).toHaveLength(1);
    expect(delta[0]!.op).toBe('replace');
    expect(delta[0]!.object.data).toEqual(beamData(84));
    expect(base.getState().past).toHaveLength(1);
    // Undo puts B's patch back (90"), as one step.
    view.store.undo();
    expect(heights(scene.meshOf(BEAM))).toEqual(new Set([90, 98]));
    scene.dispose();
    view.dispose();
  });

  it('with A selected an edit goes to the working copy', () => {
    const base = createModelStore({ objects: model() });
    const view = createOptionView(base);
    view.store.applyEdit([{ id: BEAM, value: v('beam', beamData(96)) }]);
    expect((base.getState().objects.get(BEAM)!.data.attributes as { heightAff: number }).heightAff).toBe(96);
    expect(base.getState().objects.get(OPT_A)!.data.modelDelta).toEqual([]);
    view.dispose();
  });

  it('the current option is kept while the model changes, and a model with no options shows the working copy', () => {
    const base = createModelStore({ objects: model() });
    const view = createOptionView(base);
    view.select(OPT_B);
    base.applyEdit([{ id: W[0]!, value: wall({ x: 0, y: 0 }, { x: 0, y: 90 }) }]);
    expect(view.getChoice().option?.id).toBe(OPT_B);
    view.dispose();

    const plain = createModelStore({ objects: new Map([[FLOOR, v('floor', { name: 'Floor 1', order: 1 })]]) });
    const none = createOptionView(plain);
    expect(none.getChoice()).toMatchObject({ group: null, option: null, groups: [] });
    expect(none.store.getState().objects).toBe(plain.getState().objects);
    none.dispose();
  });
});

// EZD-1214 (S07 States "Option approved ... read only"; vault/build/assumptions/EZD-1214.md Settled "After approval"):
// once a signed approval decided the group, B's patches take no edit and Duplicate option adds nothing.
describe('EZD-1214 a decided option group is read only', () => {
  it('with B current and the group decided, an edit leaves B\'s patches and the working copy as they were', () => {
    const base = createModelStore({ objects: model() });
    const view = createOptionView(base);
    view.select(OPT_B);
    const before = base.getState().objects.get(OPT_B)!.data.modelDelta;
    optionStatuses.set([
      {
        groupId: GROUP,
        versionNo: 1,
        options: [
          { optionId: OPT_A, label: 'A', status: 'archived' },
          { optionId: OPT_B, label: 'B', status: 'approved' },
        ],
      },
    ]);
    try {
      expect(view.store.applyEdit([{ id: BEAM, value: v('beam', beamData(84)) }])).toEqual([]);
      expect(base.getState().objects.get(OPT_B)!.data.modelDelta).toBe(before);
      expect(base.getState().past).toHaveLength(0);
      const copy = { copy: async () => true };
      expect(duplicateCurrent(view, base, copy, '80000000-0000-4000-8000-0000000000dd')).toBeNull();
      expect(base.getState().objects.has('80000000-0000-4000-8000-0000000000dd')).toBe(false);
      // Only sent: B takes the edit again.
      optionStatuses.set([{ groupId: GROUP, versionNo: 1 }]);
      view.store.applyEdit([{ id: BEAM, value: v('beam', beamData(84)) }]);
      expect(base.getState().objects.get(OPT_B)!.data.modelDelta).not.toBe(before);
    } finally {
      optionStatuses.set([]);
      view.dispose();
    }
  });
});
