// EZD-3094 (spec additions 2026-12-19-model-2-5d-build-spec.md "Export" and "Libraries"; AC-EZD-3094-3; EZD-235b
// serveJobs; the takeoff job is the pattern): the hidden-line drawing job a worker runs on one floor's stored objects
// and a 3D view's camera. An object that does not parse is left out, as the takeoff job leaves it out. Each room's
// ceiling gives the height over its outline, as in the 3D view (a ceiling-hung device hangs from it); a catalog
// item's height comes from `heights` when the page sends it. Input that is not a job, or a camera with no direction,
// throws, and serveJobs answers the request with worker.job_failed. The drawing's module and its library load by
// import() on the first job (EZD-020 import boundaries, as sheet-job.ts loads the RCP), inside this worker only.
import {
  CURRENT_SCHEMA_VERSION,
  ceilingHeightAt,
  parseStoredObject,
  pointInRing,
  roomCeiling3d,
  type ModelObject,
  type StoredObject,
} from '@ezdraft/geometry';
import type { SolidContext } from '@ezdraft/geometry/scene3d';
import type { HiddenLineCamera } from '../lazy/edge-projection/hidden-line';
import type { SheetSegment, Vec3 } from '../lazy/edge-projection';

export const HIDDEN_LINE_JOB = 'hidden_line';

export type HiddenLineJobInput = {
  objects: readonly StoredObject[];
  camera: HiddenLineCamera;
  /** Catalog item heights (inches) by item id, when known. */
  heights?: Readonly<Record<string, number>>;
};

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const vec = (v: unknown): Vec3 => {
  if (!Array.isArray(v) || v.length !== 3 || !v.every((n) => typeof n === 'number' && Number.isFinite(n)))
    throw new Error('hidden_line_input');
  return [v[0], v[1], v[2]] as Vec3;
};

function readCamera(v: unknown): HiddenLineCamera {
  if (!isRecord(v)) throw new Error('hidden_line_input');
  return { position: vec(v.position), target: vec(v.target), up: vec(v.up) };
}

/** The 3D view's heights: each room's ceiling over its outline, and the catalog heights the page sent. */
export function solidContextOf(
  objects: readonly ModelObject[],
  heights: Readonly<Record<string, number>>,
): SolidContext {
  const ceilings = objects
    .filter((o): o is Extract<ModelObject, { type: 'room' }> => o.type === 'room')
    .map((room) => roomCeiling3d(room, objects));
  const byItem = new Map(Object.entries(heights).map(([id, h]) => [id.toLowerCase(), h]));
  return {
    ceilingAt: (p) => {
      const over = ceilings.find((c) => pointInRing(p, c.boundary));
      return over === undefined ? null : ceilingHeightAt(over.surface, p);
    },
    heightOf: (itemId) => {
      const h = byItem.get(itemId.toLowerCase());
      return h !== undefined && Number.isFinite(h) && h > 0 ? h : null;
    },
  };
}

export async function runHiddenLine(input: unknown): Promise<SheetSegment[]> {
  if (!isRecord(input) || !Array.isArray(input.objects)) throw new Error('hidden_line_input');
  const camera = readCamera(input.camera);
  const heights: Record<string, number> = {};
  if (isRecord(input.heights))
    for (const [id, h] of Object.entries(input.heights)) if (typeof h === 'number') heights[id] = h;
  const parsed: ModelObject[] = [];
  for (const stored of input.objects as unknown[]) {
    if (!isRecord(stored)) continue;
    const p = parseStoredObject(stored as StoredObject);
    if (p.ok) parsed.push(p.object);
  }
  const objects: StoredObject[] = parsed.map((o) => ({
    id: o.id,
    type: o.type,
    schema_version: CURRENT_SCHEMA_VERSION,
    data: o.data,
  }));
  const { hiddenLineDrawing } = await import('../lazy/edge-projection/hidden-line');
  return hiddenLineDrawing(objects, camera, solidContextOf(parsed, heights));
}
