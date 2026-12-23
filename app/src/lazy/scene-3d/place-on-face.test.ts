// EZD-3071 AC-EZD-3071-1 to -3: the 3D place on a face tool on the sample kitchen, through its click and drag handlers
// (Place3d.tsx placeHandlers) with a stub scene, and its pure parts (place-on-face.ts). Expected values are the
// spec's: a receptacle's default height 16" and a switch's 48" ("Device mounting defaults (editable)"), over a counter
// counter top + 6" (42" at a 36" counter, behavior test 4) as a GFCI with the notice "Over the counter: set to 42" and changed to GFCI" (UI requirements > Behavior; behavior tests 4 and 5), and drags in 1"
// steps (Tools by view; elevation drags snap to 1"). The sample kitchen (packages/geometry/src/fixtures/
// sample-kitchen.ts): the west wall runs south to north along x 0 from (0,0) with its thickness to its left (outside),
// so the room is on its right face; the north wall runs west to east along y D from (0,D), thickness to its left
// (north), room on its right; the north base row starts with a B18 at 0-18 and the west wall has no cabinets
// (device-toolbar.test.ts EZD-3023 block).
import { PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { SAMPLE_KITCHEN_INSIDE_DEPTH, sampleKitchenModel } from '@ezdraft/geometry';
import { createT } from '../../lib/messages';
import type { MessageParams } from '../../lib/messages/types';
import { en, type MessageKey } from '../../server/messages/catalogs/en';
import { createModelStore } from '../../editor/model/model-store';
import { placeHandlers } from './Place3d';
import {
  deviceHit,
  faceDragAt,
  faceDragChange,
  placeOnFace,
  rayOnPlane,
  startFaceDrag,
  wallFaceHit,
  type FaceHit,
} from './place-on-face';
import { createOptionView } from './option-view';
import { createPlaceTool3d } from './place-tool-3d';
import { CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry';

const D = SAMPLE_KITCHEN_INSIDE_DEPTH;
const NEW = 'd0000000-0000-4000-8000-0000000000a1';

function kitchen() {
  const store = createModelStore({
    objects: new Map(
      sampleKitchenModel().map((o) => [
        o.id,
        { type: o.type, schemaVersion: o.schema_version, data: o.data as Record<string, unknown> },
      ]),
    ),
  });
  const wallWhere = (test: (g: { start: { x: number; y: number }; end: { x: number; y: number } }) => boolean) => {
    for (const [id, v] of store.getState().objects)
      if (v.type === 'wall' && test((v.data as { geometry: never }).geometry)) return id;
    throw new Error('wall');
  };
  const west = wallWhere((g) => g.start.x === 0 && g.end.x === 0);
  const north = wallWhere((g) => g.start.y === D && g.end.y === D);
  return { store, west, north };
}

// A stub scene: the camera stands in the room at `eye`, and a click answers `hits`.
function harness(o: {
  hits: FaceHit[];
  eye?: { x: number; y: number; z: number };
  camera?: PerspectiveCamera;
  // The model the 3D scene shows, when it is not the working copy (a design option's, option-view.ts).
  shown?: (k: ReturnType<typeof kitchen>) => Pick<ReturnType<typeof kitchen>['store'], 'getState' | 'applyEdit'>;
}) {
  const k = kitchen();
  const shown = o.shown?.(k) ?? null;
  const messages: unknown[][] = [];
  const selected: (readonly string[])[] = [];
  let hits = o.hits;
  let eye = o.eye ?? { x: 70, y: 80, z: 60 };
  let ids = 0;
  const camera = o.camera ?? {
    get position() {
      return eye;
    },
  };
  const tool = createPlaceTool3d();
  const handlers = placeHandlers(
    {
      scene: {
        camera: camera as never,
        pickObjects: () => hits as never,
        elevationOf: () => 0,
      },
      tool,
      slot: {
        getState: () => ({
          tool: null,
          base: {
            store: k.store,
            chosenFloor: () => null,
            newStatus: () => 'new' as const,
            newId: () => (ids++ === 0 ? NEW : `d0000000-0000-4000-8000-0000000000b${ids}`),
            select: (s: readonly string[]) => selected.push(s),
            onMessage: (...args: unknown[]) => messages.push(args),
          },
        }),
      },
      mounting: () => ({}),
      store: shown,
    },
    () => {},
  );
  return {
    ...k,
    tool,
    handlers,
    messages,
    selected,
    setHits: (h: FaceHit[]) => (hits = h),
    setEye: (e: typeof eye) => (eye = e),
  };
}

const hostOf = (store: ReturnType<typeof kitchen>['store'], id: string) => {
  const v = store.getState().objects.get(id);
  return v === undefined
    ? undefined
    : {
        host: (v.data.geometry as { host?: unknown }).host,
        point: (v.data.geometry as { point?: unknown }).point,
        attributes: v.data.attributes as Record<string, unknown>,
      };
};

describe('EZD-3071 place a device on a wall face in 3D', () => {
  it('AC-EZD-3071-1: a receptacle clicked on the west wall face at 50" along and 70" up is on that wall at offset 50", height 16"', () => {
    const h = harness({ hits: [] });
    h.setHits([{ id: h.west, type: 'wall', surface: 'right', point: { x: 0, y: 50, z: 70 } }]);
    h.handlers.onPick({ x: 0, y: 0 }, { x: 0, y: 0 }, 0);
    const placed = hostOf(h.store, NEW);
    expect(placed?.host).toEqual({ kind: 'wall', wallId: h.west, side: 'right', offset: 50, height: 16 });
    expect(placed?.attributes).toEqual({ kind: 'receptacle_duplex' });
    // A hosted device keeps no free point and no attributes.height (EZD-3008).
    expect(placed?.point).toBeUndefined();
    expect(h.selected).toEqual([[NEW]]);
    expect(h.messages).toEqual([]);
  });

  it('AC-EZD-3071-2 (behavior test 4): clicked over the B18 counter on the north wall it lands at 42" as a GFCI, with the notice', () => {
    const h = harness({ hits: [] });
    h.setHits([{ id: h.north, type: 'wall', surface: 'right', point: { x: 9, y: D, z: 50 } }]);
    h.handlers.onPick({ x: 0, y: 0 }, { x: 0, y: 0 }, 0);
    const placed = hostOf(h.store, NEW);
    expect(placed?.host).toEqual({ kind: 'wall', wallId: h.north, side: 'right', offset: 9, height: 42 });
    expect(placed?.attributes).toEqual({ kind: 'receptacle_gfci' });
    expect(h.messages).toEqual([['office.ceiling.device.over_counter', { height: '42' }]]);
    const [key, params] = h.messages[0] as [MessageKey, MessageParams];
    expect(createT('en', en)(key, params)).toBe('Over the counter: set to 42" and changed to GFCI');
  });

  it('AC-EZD-3071-2 (behavior test 5): clicked on the west wall away from counters it lands at 16" as a standard receptacle', () => {
    const h = harness({ hits: [] });
    h.setHits([{ id: h.west, type: 'wall', surface: 'right', point: { x: 0, y: 100, z: 60 } }]);
    h.handlers.onPick({ x: 0, y: 0 }, { x: 0, y: 0 }, 0);
    const placed = hostOf(h.store, NEW);
    expect(placed?.host).toMatchObject({ wallId: h.west, offset: 100, height: 16 });
    expect(placed?.attributes).toEqual({ kind: 'receptacle_duplex' });
    expect(h.messages).toEqual([]);
  });

  it('a placement is one undo step; a switch takes its own default (48"); a ceiling-only kind is refused with the notice', () => {
    const h = harness({ hits: [] });
    h.setHits([{ id: h.west, type: 'wall', surface: 'right', point: { x: 0, y: 30, z: 20 } }]);
    const before = h.store.getState().past.length;
    h.tool.setKind('switch_single');
    h.handlers.onPick({ x: 0, y: 0 }, { x: 0, y: 0 }, 0);
    expect(h.store.getState().past.length).toBe(before + 1);
    expect(hostOf(h.store, NEW)?.host).toMatchObject({ offset: 30, height: 48 });
    h.store.undo();
    expect(h.store.getState().objects.has(NEW)).toBe(false);
    h.tool.setKind('recessed_light');
    h.handlers.onPick({ x: 0, y: 0 }, { x: 0, y: 0 }, 2000);
    expect(h.messages).toEqual([['office.ceiling.device.place_failed']]);
  });

  it('the second click of a double-click places nothing more', () => {
    const h = harness({ hits: [] });
    h.setHits([{ id: h.west, type: 'wall', surface: 'right', point: { x: 0, y: 50, z: 40 } }]);
    const before = h.store.getState().objects.size;
    h.handlers.onPick({ x: 0, y: 0 }, { x: 300, y: 200 }, 5000);
    h.handlers.onPick({ x: 0, y: 0 }, { x: 302, y: 201 }, 5200);
    expect(h.store.getState().objects.size).toBe(before + 1);
    // A later click places again.
    h.handlers.onPick({ x: 0, y: 0 }, { x: 302, y: 201 }, 6000);
    expect(h.store.getState().objects.size).toBe(before + 2);
  });

  it('a click on something in front of the wall, or on no wall face, places nothing', () => {
    const wall: FaceHit = { id: 'w', type: 'wall', surface: 'right', point: { x: 0, y: 50, z: 30 } };
    const cabinet: FaceHit = { id: 'c', type: 'cabinet_box', surface: null, point: { x: 20, y: 50, z: 30 } };
    const eye = { x: 100, y: 50, z: 30 };
    expect(wallFaceHit([cabinet, wall], eye)).toBeNull();
    expect(wallFaceHit([{ ...wall, surface: null }], eye)).toBeNull();
    expect(wallFaceHit([wall], eye)).toEqual({ wallId: 'w', side: 'right', point: wall.point });
  });

  it('the offset is held to the wall: a click past its end is at its length', () => {
    const k = kitchen();
    const placed = placeOnFace({
      objects: k.store.getState().objects,
      wallId: k.west,
      side: 'right',
      at: { x: 0, y: D + 3 },
      clickHeight: 40,
      kind: 'receptacle_duplex',
      mounting: {},
      newId: () => NEW,
      status: 'new',
    });
    const host = (placed?.change.value?.data.geometry as { host: { offset: number } }).host;
    expect(host.offset).toBe(D);
  });
});

describe('EZD-3071 drag a placed device on its face', () => {
  // The camera looks west at the west wall's room face (x 0) from x 100: a ray at plan (100, y) and height z meets
  // the face at (0, y, z).
  const westRay = (y: number, z: number) => ({ origin: { x: 100, y, z }, dir: { x: -1, y: 0, z: 0 } });

  it('the ray meets the face\'s vertical plane where it crosses it', () => {
    expect(rayOnPlane(westRay(50, 16), { x: 0, y: 0, z: 0 }, { x: -1, y: 0 })).toEqual({ x: 0, y: 50, z: 16 });
    // A ray along the face never meets it.
    expect(rayOnPlane({ origin: { x: 0, y: 0, z: 0 }, dir: { x: 0, y: 1, z: 0 } }, { x: 0, y: 0, z: 0 }, { x: -1, y: 0 })).toBeNull();
  });

  it('AC-EZD-3071-3: 7.4" along and 3.6" up changes the offset by 7" and the height by 4", as one undo step, on its wall', () => {
    const h = harness({ hits: [], eye: { x: 100, y: 50, z: 16 } });
    h.setHits([{ id: h.west, type: 'wall', surface: 'right', point: { x: 0, y: 50, z: 70 } }]);
    h.handlers.onPick({ x: 0, y: 0 }, { x: 0, y: 0 }, 0);
    expect(hostOf(h.store, NEW)?.host).toMatchObject({ offset: 50, height: 16 });
    const objects = h.store.getState().objects;
    const drag = startFaceDrag(objects, NEW, westRay(50, 16));
    expect(drag).not.toBeNull();
    const place = faceDragAt(drag!, westRay(57.4, 19.6));
    expect(place).toEqual({ offset: 57, height: 20 });
    const before = h.store.getState().past.length;
    h.store.applyEdit([faceDragChange(objects, drag!, place!)!]);
    expect(h.store.getState().past.length).toBe(before + 1);
    expect(hostOf(h.store, NEW)?.host).toEqual({ kind: 'wall', wallId: h.west, side: 'right', offset: 57, height: 20 });
    h.store.undo();
    expect(hostOf(h.store, NEW)?.host).toMatchObject({ offset: 50, height: 16 });
  });

  it('AC-EZD-3071-3 through the surface handlers: press on the device, moves, lift make one change on its wall', () => {
    // A camera in the room at (100, 50, 16) looking west at the west wall's room face, z up.
    const camera = new PerspectiveCamera(50, 1, 1, 10000);
    camera.up.set(0, 0, 1);
    camera.position.set(100, 50, 16);
    camera.lookAt(0, 50, 16);
    camera.updateMatrixWorld(true);
    const ndcOf = (x: number, y: number, z: number) => {
      const v = new Vector3(x, y, z).project(camera);
      return { x: v.x, y: v.y };
    };
    const h = harness({ hits: [], camera });
    h.setHits([{ id: h.west, type: 'wall', surface: 'right', point: { x: 0, y: 50, z: 70 } }]);
    h.handlers.onPick(ndcOf(0, 50, 70), { x: 0, y: 0 }, 1000);
    const before = h.store.getState().past.length;
    const onDevice: FaceHit[] = [
      { id: NEW, type: 'device', surface: null, point: { x: 1, y: 50, z: 16 } },
      { id: h.west, type: 'wall', surface: 'right', point: { x: 0, y: 50, z: 16 } },
    ];
    h.setHits(onDevice);
    expect(h.handlers.onGrab.start(ndcOf(0, 50, 16), { x: 0, y: 0 })).toBe(true);
    h.handlers.onGrab.move(ndcOf(0, 53.2, 18.1), { x: 0, y: 0 });
    h.handlers.onGrab.move(ndcOf(0, 57.4, 19.6), { x: 0, y: 0 });
    // Nothing changes until the lift.
    expect(h.store.getState().past.length).toBe(before);
    h.handlers.onGrab.end(true);
    expect(h.store.getState().past.length).toBe(before + 1);
    expect(hostOf(h.store, NEW)?.host).toEqual({ kind: 'wall', wallId: h.west, side: 'right', offset: 57, height: 20 });
    // A cancelled drag changes nothing.
    h.setHits(onDevice);
    expect(h.handlers.onGrab.start(ndcOf(0, 57, 20), { x: 0, y: 0 })).toBe(true);
    h.handlers.onGrab.move(ndcOf(0, 70, 30), { x: 0, y: 0 });
    h.handlers.onGrab.end(false);
    expect(h.store.getState().past.length).toBe(before + 1);
    // A press on the bare wall takes no drag (the orbit goes on).
    h.setHits([{ id: h.west, type: 'wall', surface: 'right', point: { x: 0, y: 50, z: 16 } }]);
    expect(h.handlers.onGrab.start(ndcOf(0, 50, 16), { x: 0, y: 0 })).toBe(false);
    expect(deviceHit(onDevice, { x: 100, y: 50, z: 16 })).toBe(NEW);
  });

  it('a drag holds the offset between the wall\'s ends and the height above the floor', () => {
    const h = harness({ hits: [] });
    h.setHits([{ id: h.west, type: 'wall', surface: 'right', point: { x: 0, y: 5, z: 70 } }]);
    h.handlers.onPick({ x: 0, y: 0 }, { x: 0, y: 0 }, 0);
    const drag = startFaceDrag(h.store.getState().objects, NEW, westRay(5, 16))!;
    expect(faceDragAt(drag, westRay(-20, -30))).toEqual({ offset: 0, height: 1 });
    expect(faceDragAt(drag, westRay(D + 40, 16))).toEqual({ offset: D, height: 16 });
    // No move, no change.
    expect(faceDragChange(h.store.getState().objects, drag, faceDragAt(drag, westRay(5.3, 16.2))!)).toBeNull();
  });

  it('only a wall-hosted device drags on a face', () => {
    const k = kitchen();
    expect(startFaceDrag(k.store.getState().objects, k.west, westRay(5, 16))).toBeNull();
    expect(startFaceDrag(k.store.getState().objects, NEW, westRay(5, 16))).toBeNull();
  });
});

// EZD-1010 Settled "Which edits go where": with option B or C shown, an edit becomes that option's patch and the
// working copy is unchanged. The tool reads and edits the model the scene shows (the option view's store).
describe('EZD-3071 with design option B shown', () => {
  const GROUP = '70000000-0000-4000-8000-000000000001';
  const OPT_A = '80000000-0000-4000-8000-00000000000a';
  const OPT_B = '80000000-0000-4000-8000-00000000000b';
  const option = (label: 'A' | 'B') => ({
    type: 'design_option',
    schemaVersion: CURRENT_SCHEMA_VERSION,
    data: { groupId: GROUP, groupName: 'Kitchen · outlets', label, name: `Option ${label}`, status: 'draft', modelDelta: [] },
  });

  it('a place and a drag become option B\'s patches and leave the working copy unchanged', () => {
    const camera = new PerspectiveCamera(50, 1, 1, 10000);
    camera.up.set(0, 0, 1);
    camera.position.set(100, 50, 16);
    camera.lookAt(0, 50, 16);
    camera.updateMatrixWorld(true);
    const ndcOf = (x: number, y: number, z: number) => {
      const p = new Vector3(x, y, z).project(camera);
      return { x: p.x, y: p.y };
    };
    let view: ReturnType<typeof createOptionView> | null = null;
    const h = harness({
      hits: [],
      camera,
      shown: (k) => {
        k.store.applyEdit([
          { id: OPT_A, value: option('A') },
          { id: OPT_B, value: option('B') },
        ]);
        view = createOptionView(k.store);
        view.select(OPT_B);
        return view.store;
      },
    });
    const v = view!;
    const deltaOfB = () => h.store.getState().objects.get(OPT_B)!.data.modelDelta as unknown[];
    const devices = () => [...h.store.getState().objects.values()].filter((x) => x.type === 'device');
    const before = devices();
    h.setHits([{ id: h.west, type: 'wall', surface: 'right', point: { x: 0, y: 50, z: 70 } }]);
    h.handlers.onPick(ndcOf(0, 50, 70), { x: 0, y: 0 }, 1000);
    // In B's model, not the working copy; one patch on B.
    expect(h.store.getState().objects.has(NEW)).toBe(false);
    expect(hostOf(v.store as never, NEW)?.host).toMatchObject({ wallId: h.west, offset: 50, height: 16 });
    expect(deltaOfB()).toHaveLength(1);
    // The device exists only in B, and drags there.
    h.setHits([
      { id: NEW, type: 'device', surface: null, point: { x: 1, y: 50, z: 16 } },
      { id: h.west, type: 'wall', surface: 'right', point: { x: 0, y: 50, z: 16 } },
    ]);
    expect(h.handlers.onGrab.start(ndcOf(0, 50, 16), { x: 0, y: 0 })).toBe(true);
    h.handlers.onGrab.move(ndcOf(0, 57.4, 19.6), { x: 0, y: 0 });
    h.handlers.onGrab.end(true);
    expect(hostOf(v.store as never, NEW)?.host).toMatchObject({ offset: 57, height: 20 });
    expect(h.store.getState().objects.has(NEW)).toBe(false);
    expect(deltaOfB()).toHaveLength(1);
    // The working copy's devices are the ones it had.
    expect(devices()).toEqual(before);
    v.dispose();
  });
});
