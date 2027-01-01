// EZD-3138 (ticket "The server checks scene.json against a schema before the job is queued"; AC-EZD-3138-3): the one
// shape of scene.json (scene.ts). Every level is strict, so an unknown field is refused; the camera is required; the
// output size is whole pixels, at least 1 and at most SCENE_OUTPUT_MAX_PX on a side. An empty light list is valid.
// EZD-3145: the output may carry its sample count (quality.ts), a whole number from 1 to SCENE_SAMPLES_MAX; the renders
// route also checks a bundle render's output against its quality level (quality.ts outputMatchesQuality).
// Read by the server only (the renders route's queue step), so full zod stays out of every page's first load.
import { z } from 'zod';
import { LIGHT_DEVICE_KINDS } from '@ezdraft/geometry/schema';

/** The largest output side the bundle accepts, in pixels (8K). */
export const SCENE_OUTPUT_MAX_PX = 8192;
/** EZD-3145: the most samples a scene.json may ask for. */
export const SCENE_SAMPLES_MAX = 65_536;
/** The most lights a scene.json may list. */
export const SCENE_LIGHTS_MAX = 2000;
/** The largest scene.json the server reads, in bytes. */
export const SCENE_FILE_MAX_BYTES = 1_048_576;

const finite = z.number().finite();
const xyz = z.tuple([finite, finite, finite]);
const side = z.number().int().min(1).max(SCENE_OUTPUT_MAX_PX);

export const sceneFileSchema = z.strictObject({
  // scene.ts SCENE_FILE_VERSION (scene.test.ts pins the two together; the builder stays out of the server's import).
  version: z.literal(1),
  lights: z
    .array(
      z.strictObject({
        id: z.string().min(1).max(64),
        type: z.enum(LIGHT_DEVICE_KINDS),
        catalogItemId: z.uuid().nullable(),
        position: xyz,
      }),
    )
    .max(SCENE_LIGHTS_MAX),
  camera: z.strictObject({ position: xyz, target: xyz, fov: finite.gt(0).lt(180) }),
  output: z.strictObject({
    width: side,
    height: side,
    samples: z.number().int().min(1).max(SCENE_SAMPLES_MAX).optional(),
  }),
});

export type SceneFileParsed = z.infer<typeof sceneFileSchema>;

/** EZD-3145: the scene.json `bytes` hold, null when they are not a valid one. */
export function parseSceneFile(bytes: Uint8Array | null): SceneFileParsed | null {
  if (bytes === null || bytes.byteLength > SCENE_FILE_MAX_BYTES) return null;
  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
  const parsed = sceneFileSchema.safeParse(json);
  return parsed.success ? parsed.data : null;
}

/** Whether `bytes` are a valid scene.json. */
export function sceneFileValid(bytes: Uint8Array | null): boolean {
  return parseSceneFile(bytes) !== null;
}
