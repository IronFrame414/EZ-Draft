// EZD-3138 (2.5D build spec "Rendering pipeline > Flow of one render" step 2: "EZ Draft builds a render job: ... lights
// from the model's light fixtures, the camera and the output size"; AC-EZD-3138-1, -2; vault/build/assumptions/
// EZD-3138.md): the bundle's third file, scene.json. Pure: the model's objects, the chosen camera and the output size in,
// the file out. Built with model.glb and materials.json at the press (lazy/render-setup/bundle.ts); the server checks
// it against scene-schema.ts before the job is queued.
//
// Every position is in the glTF's frame (model.glb, bundle-gltf.ts toExportMatrix): metres, Y up, plan x → X,
// plan y → −Z, height → Y, inches × 0.0254, a floor's elevation (scene3d floorElevations, the Defaults wall height as the
// 3D scene the glTF is drawn from) added to its objects' heights.
// - lights: one per non-demo light device (schema LIGHT_DEVICE_KINDS: recessed, pendant, sconce, ceiling fan with its
//   light), with its kind as `type` and its catalog item. A ceiling light sits at its plan point and the ceiling height
//   of its floor's room over that point (the 3D view's ceilingAt; 96" where no room covers it); a wall or run-side
//   light at its host's offset on the face (devicePlanPoint) and its height (deviceMountHeight, else the sconce's 66").
//   Light strength is not in the model; the scene script applies one fixed strength per type.
// - camera: a saved view's (or the current 3D camera's) position and target, converted, and its field of view in
//   degrees.
// - output: the width and height in pixels the press asked for. EZD-3145: and the render's sample count, from the
//   press's quality level (quality.ts qualityOutput), so Preview and Final differ in scene.json.
import { LIGHT_DEVICE_KINDS, type DeviceData, type ModelObject, type Point } from '@ezdraft/geometry';
import { deviceMountHeight, devicePlanPoint } from '@ezdraft/geometry/electrical';
import {
  ceilingHeightAt,
  floorElevations,
  roomCeiling3d,
  SOLID_DEFAULT_CEILING_IN,
  SOLID_DEVICE_HEIGHT_IN,
} from '@ezdraft/geometry/scene3d';
import { pointInRing } from '@ezdraft/geometry/rooms';
import { DEFAULT_WALL_HEIGHT_IN } from '@ezdraft/geometry/walls';

export const SCENE_FILE_VERSION = 1;
export const METRES_PER_INCH = 0.0254;

export type SceneLightType = (typeof LIGHT_DEVICE_KINDS)[number];
export type Vec3 = [number, number, number];

export type SceneLight = {
  /** The device's object id. */
  id: string;
  /** The device kind (its catalog type). */
  type: SceneLightType;
  /** The device's catalog item, null for none. */
  catalogItemId: string | null;
  /** Metres, the glTF's frame (Y up). */
  position: Vec3;
};

export type SceneCamera = { position: Vec3; target: Vec3; fov: number };
/** EZD-3145: `samples` is the render's sample count (quality.ts); a scene.json built before it has none. */
export type SceneOutput = { width: number; height: number; samples?: number };

export type SceneFile = {
  version: typeof SCENE_FILE_VERSION;
  lights: SceneLight[];
  camera: SceneCamera;
  output: SceneOutput;
};

/** The camera as a saved view holds it (camera-views cameraSchema): plan inches, Z up, field of view in degrees. */
export type SceneCameraInput = {
  readonly position: readonly [number, number, number];
  readonly target: readonly [number, number, number];
  readonly fov: number;
};

export type SceneObject = { readonly id: string; readonly type: string; readonly data: unknown };

const lower = (s: string) => s.toLowerCase();
const isLightKind = (k: unknown): k is SceneLightType =>
  typeof k === 'string' && (LIGHT_DEVICE_KINDS as readonly string[]).includes(k);
const levelOf = (data: unknown): string | null => {
  const l = (data as { level?: unknown } | null)?.level;
  return typeof l === 'string' ? lower(l) : null;
};
const isDemo = (data: unknown) => (data as { status?: unknown } | null)?.status === 'demo';
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** A plan point (inches) at `height` inches above level 0 in the glTF's frame (metres, Y up). */
export function toSceneFrame(x: number, y: number, height: number): Vec3 {
  return [x * METRES_PER_INCH, height * METRES_PER_INCH, 0 - y * METRES_PER_INCH];
}

function elevations(objects: readonly SceneObject[]): Map<string, number> {
  const floors: { id: string; order: number; heightToNext: number | null }[] = [];
  const walls: { level: string; height: number }[] = [];
  for (const o of objects) {
    const d = o.data as Record<string, unknown> | null;
    if (o.type === 'floor') {
      const order = num(d?.order);
      if (order !== null) floors.push({ id: o.id, order, heightToNext: num(d?.heightToNext) });
    } else if (o.type === 'wall') {
      const h = num((d?.attributes as { height?: unknown } | undefined)?.height);
      const level = levelOf(d);
      if (level !== null && h !== null && h > 0) walls.push({ level, height: h });
    }
  }
  return floorElevations(floors, walls, DEFAULT_WALL_HEIGHT_IN);
}

/** The lights of `objects`, in the model's order. */
export function sceneLights(objects: readonly SceneObject[]): SceneLight[] {
  const all = objects as unknown as readonly ModelObject[];
  const elevation = elevations(objects);
  const onLevel = new Map<string | null, ModelObject[]>();
  for (const o of all) {
    const l = levelOf(o.data);
    onLevel.set(l, [...(onLevel.get(l) ?? []), o]);
  }
  const ceilingAt = (level: string | null, p: Point): number => {
    const here = onLevel.get(level) ?? [];
    for (const r of here) {
      if (r.type !== 'room' || isDemo(r.data)) continue;
      try {
        const c = roomCeiling3d(r as Extract<ModelObject, { type: 'room' }>, here);
        if (pointInRing(p, c.boundary)) return ceilingHeightAt(c.surface, p);
      } catch {
        // A room the ceiling code cannot read covers nothing (as the 3D view).
      }
    }
    return SOLID_DEFAULT_CEILING_IN;
  };
  const out: SceneLight[] = [];
  for (const o of all) {
    if (o.type !== 'device' || isDemo(o.data)) continue;
    const d = o.data as DeviceData;
    const kind = d.attributes?.kind;
    if (!isLightKind(kind)) continue;
    const point = devicePlanPoint({ data: d }, all);
    if (point === null) continue;
    const level = levelOf(d);
    const base = level === null ? 0 : (elevation.get(level) ?? 0);
    const host = d.geometry.host?.kind;
    const usual = SOLID_DEVICE_HEIGHT_IN[kind];
    const onWall = host === 'wall' || host === 'run_side' || (host === undefined && usual !== 'ceiling');
    const height = onWall
      ? (deviceMountHeight({ data: d }) ?? (typeof usual === 'number' ? usual : SOLID_DEFAULT_CEILING_IN))
      : ceilingAt(level, point);
    const catalog = d.attributes.catalogItemId;
    out.push({
      id: o.id,
      type: kind,
      catalogItemId: typeof catalog === 'string' ? catalog : null,
      position: toSceneFrame(point.x, point.y, base + height),
    });
  }
  return out;
}

/** The camera in the glTF's frame: position and target in metres, Y up; the field of view as it is, in degrees. */
export function sceneCamera(c: SceneCameraInput): SceneCamera {
  return {
    position: toSceneFrame(c.position[0], c.position[1], c.position[2]),
    target: toSceneFrame(c.target[0], c.target[1], c.target[2]),
    fov: c.fov,
  };
}

/** The scene.json of `objects` seen from `camera`, rendered at `output` pixels. */
export function renderSceneFile(
  objects: readonly SceneObject[],
  camera: SceneCameraInput,
  output: SceneOutput,
): SceneFile {
  return {
    version: SCENE_FILE_VERSION,
    lights: sceneLights(objects),
    camera: sceneCamera(camera),
    output: {
      width: output.width,
      height: output.height,
      ...(output.samples === undefined ? {} : { samples: output.samples }),
    },
  };
}

/** The file's exact bytes' text. */
export const sceneFileJson = (f: SceneFile): string => JSON.stringify(f);
