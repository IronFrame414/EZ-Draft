// EZD-3138 AC-EZD-3138-1, -2 (2.5D build spec "Flow of one render" step 2: "lights from the model's light fixtures,
// the camera and the output size"): scene.json, built by the pure renderSceneFile. Expected numbers are inches x 0.0254
// (the glTF's metres, bundle-gltf.ts toExportMatrix: plan x → X, height → Y, plan y → −Z).
import {
  createWallData,
  newRoomAttributes,
  parseModelDocument,
  type DeviceData,
  type RoomData,
  type StoredObject,
} from '@ezdraft/geometry';
import { CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry/schema';
import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { toExportMatrix } from '../../lazy/exporters/model-export';
import { renderSceneFile, SCENE_FILE_VERSION, sceneFileJson, type SceneObject } from './scene';
import { sceneFileSchema, sceneFileValid } from './scene-schema';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const FLOOR = id(1);
const NORTH = id(3);
const CATALOG = '55555555-5555-4555-8555-555555555555';

/** A 120" x 96" room on one floor, its four walls 108" high (so its ceiling is 108"), and `devices`. */
function model(devices: DeviceData[]): SceneObject[] {
  const stored: StoredObject[] = [];
  const push = (oid: string, type: string, data: unknown) =>
    stored.push({ id: oid, type, schema_version: CURRENT_SCHEMA_VERSION, data } as StoredObject);
  push(FLOOR, 'floor', { name: 'Floor 1', order: 1 });
  const wall = (n: number, start: { x: number; y: number }, end: { x: number; y: number }) => {
    const w = createWallData({ start, end, level: FLOOR, height: 108, thicknessSide: n === 3 ? 'left' : 'right' });
    if (!w.ok) throw new Error(w.reason);
    push(id(n), 'wall', w.data);
  };
  wall(2, { x: 0, y: 0 }, { x: 120, y: 0 });
  wall(3, { x: 0, y: 96 }, { x: 120, y: 96 });
  wall(4, { x: 0, y: 0 }, { x: 0, y: 96 });
  wall(5, { x: 120, y: 0 }, { x: 120, y: 96 });
  const room: RoomData = {
    geometry: { boundary: [{ x: 0, y: 0 }, { x: 120, y: 0 }, { x: 120, y: 96 }, { x: 0, y: 96 }] },
    status: 'existing',
    level: FLOOR,
    attributes: newRoomAttributes('Kitchen'),
    closureOverride: null,
  };
  push(id(6), 'room', room);
  devices.forEach((d, i) => push(id(10 + i), 'device', d));
  const parsed = parseModelDocument({ objects: stored });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
  return parsed.document.objects.map((o) => ({ id: o.id, type: o.type, data: o.data }));
}

const ceilingLight = (
  kind: DeviceData['attributes']['kind'],
  point: { x: number; y: number },
  status: DeviceData['status'] = 'new',
): DeviceData => ({
  geometry: { point, host: { kind: 'ceiling' } },
  status,
  level: FLOOR,
  attributes: { kind },
});

// The sconce at 66" (2.5D build spec "Device mounting defaults": wall sconce 66"), 30" along the north wall's face.
const SCONCE: DeviceData = {
  geometry: { host: { kind: 'wall', wallId: NORTH, side: 'right', offset: 30, height: 66 } },
  status: 'new',
  level: FLOOR,
  attributes: { kind: 'wall_sconce', catalogItemId: CATALOG },
};

const CAMERA = { position: [10, 20, 60] as const, target: [100, 50, 48] as const, fov: 50 };
const SIZE = { width: 1920, height: 1440 };

describe('EZD-3138 AC-EZD-3138-1 lights from the light fixtures', () => {
  const objects = model([
    ceilingLight('recessed_light', { x: 30, y: 24 }),
    ceilingLight('recessed_light', { x: 90, y: 72 }),
    SCONCE,
    ceilingLight('recessed_light', { x: 60, y: 48 }, 'demo'),
    // Not a light: never in the list.
    {
      geometry: { host: { kind: 'wall', wallId: NORTH, side: 'right', offset: 60, height: 16 } },
      status: 'new',
      level: FLOOR,
      attributes: { kind: 'receptacle_duplex' },
    },
  ]);
  const file = renderSceneFile(objects, CAMERA, SIZE);

  it('two recessed lights, one sconce at 66 in. and one demo light give three lights', () => {
    expect(file.lights).toHaveLength(3);
    expect(file.lights.map((l) => l.type)).toEqual(['recessed_light', 'recessed_light', 'wall_sconce']);
    expect(file.lights.map((l) => l.id)).toEqual([id(10), id(11), id(12)]);
  });

  it("each recessed light sits at its plan point and its room's ceiling height (108 in. = 2.7432 m)", () => {
    const [a, b] = file.lights;
    expect(a!.position[0]).toBeCloseTo(30 * 0.0254, 9);
    expect(a!.position[1]).toBeCloseTo(2.7432, 9);
    expect(a!.position[2]).toBeCloseTo(-24 * 0.0254, 9);
    expect(b!.position[0]).toBeCloseTo(90 * 0.0254, 9);
    expect(b!.position[1]).toBeCloseTo(2.7432, 9);
    expect(b!.position[2]).toBeCloseTo(-72 * 0.0254, 9);
    expect(a!.catalogItemId).toBeNull();
  });

  it("the sconce's height is 1.6764 m (66 x 0.0254), at its offset on the wall face, with its catalog item", () => {
    const s = file.lights[2]!;
    expect(s.position[1]).toBeCloseTo(1.6764, 9);
    // The wall's stored line is its inside face (audit decision 1): 30" from its start at (0, 96).
    expect(s.position[0]).toBeCloseTo(30 * 0.0254, 9);
    expect(s.position[2]).toBeCloseTo(-96 * 0.0254, 9);
    expect(s.catalogItemId).toBe(CATALOG);
  });

  it('a pendant and a ceiling fan are lights; a ceiling light outside every room hangs at 96 in.', () => {
    const more = renderSceneFile(
      model([ceilingLight('pendant', { x: 60, y: 48 }), ceilingLight('ceiling_fan', { x: 300, y: 300 })]),
      CAMERA,
      SIZE,
    );
    expect(more.lights.map((l) => l.type)).toEqual(['pendant', 'ceiling_fan']);
    expect(more.lights[0]!.position[1]).toBeCloseTo(2.7432, 9);
    expect(more.lights[1]!.position[1]).toBeCloseTo(96 * 0.0254, 9);
  });

  it('positions are in the glTF frame: the export matrix applied to the inch point', () => {
    const p = new Vector3(30, 24, 108).applyMatrix4(toExportMatrix());
    const got = file.lights[0]!.position;
    expect(got[0]).toBeCloseTo(p.x, 9);
    expect(got[1]).toBeCloseTo(p.y, 9);
    expect(got[2]).toBeCloseTo(p.z, 9);
  });

  it('a model with no lights gives an empty list', () => {
    expect(renderSceneFile(model([]), CAMERA, SIZE).lights).toEqual([]);
  });
});

describe('EZD-3138 AC-EZD-3138-2 the camera and the output size', () => {
  const file = renderSceneFile(model([]), CAMERA, SIZE);

  it("the camera is the view's position, target and field of view, converted to metres", () => {
    expect(file.camera.fov).toBe(50);
    const want = (x: number, y: number, z: number) => [x * 0.0254, z * 0.0254, -y * 0.0254];
    const close = (got: number[], exp: number[]) => got.forEach((v, i) => expect(v).toBeCloseTo(exp[i]!, 9));
    close(file.camera.position, want(10, 20, 60));
    close(file.camera.target, want(100, 50, 48));
    expect(Object.keys(file.camera).sort()).toEqual(['fov', 'position', 'target']);
  });

  it('the output size is the size requested', () => {
    expect(file.output).toEqual({ width: 1920, height: 1440 });
  });

  it('the file is valid against the server schema, and the version is the one the schema takes', () => {
    expect(file.version).toBe(SCENE_FILE_VERSION);
    expect(sceneFileSchema.safeParse(file).success).toBe(true);
    const bytes = new TextEncoder().encode(sceneFileJson(renderSceneFile(model([SCONCE]), CAMERA, SIZE)));
    expect(sceneFileValid(bytes)).toBe(true);
  });
});
