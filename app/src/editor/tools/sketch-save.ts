// EZD-2037 (Q-0916 "916 A"; S03 Sketch "Freehand pen on a markup layer"; 03c Tables markup; AC-EZD-2037-1..3;
// vault/build/assumptions/EZD-2037.md): the Sketch tool's saving, in the drawing engine (lazy, so the editor entry
// carries none of it). Strokes are markup rows (target plan, kind sketch, the floor drawn on) read through
// GET /api/projects/{id}/markups?target=plan, added with POST { kind: 'sketch', floorId, geometry: { shape },
// lockEpoch } and removed with EZD-907's DELETE, which needs Add markup and the edit lock as a cloud does.
// The server checks the shapes alone (no schema library here: the editor checks the shape it reads).
import type { Point, SketchShape } from '@ezdraft/geometry';
import { SKETCH_MAX_POINTS } from '../../server/markup/sketch-limits';

export type SketchSave = {
  projectId: string;
  // The epoch of the viewer's edit lock at the moment of a write.
  lockEpoch: () => number;
  fetch?: typeof fetch;
};

export type LoadedSketch = { id: string; floorId: string; shape: SketchShape };

export type SaveResult = { ok: true; id: string } | { ok: false; code: string };

const base = (projectId: string) => `/api/projects/${encodeURIComponent(projectId)}/markups`;
const fetchOf = (s: SketchSave): typeof fetch => s.fetch ?? ((...a) => fetch(...a));

const isPt = (v: unknown): v is Point =>
  typeof v === 'object' &&
  v !== null &&
  typeof (v as Point).x === 'number' &&
  typeof (v as Point).y === 'number';

/** A stored shape, or null when it is not one the Sketch tool draws. */
export function shapeOf(v: unknown): SketchShape | null {
  const s = v as Record<string, unknown> | null;
  if (typeof s !== 'object' || s === null) return null;
  switch (s.kind) {
    case 'line':
      return isPt(s.from) && isPt(s.to) ? { kind: 'line', from: s.from, to: s.to } : null;
    case 'circle':
      return isPt(s.center) && typeof s.radius === 'number'
        ? { kind: 'circle', center: s.center, radius: s.radius }
        : null;
    case 'arc':
      return isPt(s.center) &&
        typeof s.radius === 'number' &&
        typeof s.start === 'number' &&
        typeof s.sweep === 'number'
        ? { kind: 'arc', center: s.center, radius: s.radius, start: s.start, sweep: s.sweep }
        : null;
    case 'rectangle': {
      const c = s.corners;
      return Array.isArray(c) && c.length === 4 && c.every(isPt)
        ? { kind: 'rectangle', corners: [c[0], c[1], c[2], c[3]] }
        : null;
    }
    case 'raw': {
      const p = s.points;
      return Array.isArray(p) && p.length >= 2 && p.every(isPt)
        ? { kind: 'raw', points: [...p] }
        : null;
    }
    default:
      return null;
  }
}

// Coordinates to 1/100 inch: far finer than a plan draws, and short in the stored JSON.
const r2 = (n: number) => Math.round(n * 100) / 100;
const rp = (p: Point): Point => ({ x: r2(p.x), y: r2(p.y) });

/**
 * The shape as it is saved: coordinates to 1/100 inch, and a raw stroke longer than SKETCH_MAX_POINTS thinned to that
 * many evenly spaced points, first and last kept (the table's 16 KB geometry cap).
 */
export function shapeForSave(shape: SketchShape): SketchShape {
  switch (shape.kind) {
    case 'line':
      return { kind: 'line', from: rp(shape.from), to: rp(shape.to) };
    case 'circle':
      return { kind: 'circle', center: rp(shape.center), radius: r2(shape.radius) };
    case 'arc':
      return { ...shape, center: rp(shape.center), radius: r2(shape.radius) };
    case 'rectangle': {
      const [a, b, c, d] = shape.corners;
      return { kind: 'rectangle', corners: [rp(a), rp(b), rp(c), rp(d)] };
    }
    case 'raw': {
      const p = shape.points;
      if (p.length <= SKETCH_MAX_POINTS) return { kind: 'raw', points: p.map(rp) };
      const n = SKETCH_MAX_POINTS;
      const points = Array.from({ length: n }, (_, i) =>
        rp(p[Math.round((i * (p.length - 1)) / (n - 1))]!),
      );
      return { kind: 'raw', points };
    }
  }
}

/** The project's saved sketches on every floor, and whether the viewer holds Add markup; null when the read fails. */
export async function loadSketches(
  s: SketchSave,
): Promise<{ sketches: LoadedSketch[]; canAdd: boolean } | null> {
  try {
    const res = await fetchOf(s)(`${base(s.projectId)}?target=plan`, {
      credentials: 'same-origin',
      cache: 'no-store',
    });
    if (res.status !== 200) return null;
    const body = (await res.json()) as { markups?: unknown; canAdd?: unknown } | null;
    if (!body || !Array.isArray(body.markups)) return null;
    const sketches: LoadedSketch[] = [];
    for (const m of body.markups as Array<Record<string, unknown>>) {
      const g = m?.geometry as { shape?: unknown } | null | undefined;
      const shape = shapeOf(g?.shape);
      if (typeof m?.id === 'string' && typeof m.floorId === 'string' && shape !== null)
        sketches.push({ id: m.id, floorId: m.floorId, shape });
    }
    return { sketches, canAdd: body.canAdd === true };
  } catch {
    return null;
  }
}

async function codeOf(res: Response): Promise<string> {
  try {
    const b = (await res.json()) as { error?: { code?: unknown } };
    return typeof b.error?.code === 'string' ? b.error.code : 'failed';
  } catch {
    return 'failed';
  }
}

/** Saves one stroke on a floor. */
export async function saveSketch(
  s: SketchSave,
  floorId: string,
  shape: SketchShape,
): Promise<SaveResult> {
  try {
    const res = await fetchOf(s)(base(s.projectId), {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind: 'sketch',
        floorId,
        geometry: { shape: shapeForSave(shape) },
        lockEpoch: s.lockEpoch(),
      }),
    });
    if (res.status !== 201) return { ok: false, code: await codeOf(res) };
    const b = (await res.json()) as { id?: unknown };
    return typeof b.id === 'string' ? { ok: true, id: b.id } : { ok: false, code: 'failed' };
  } catch {
    return { ok: false, code: 'failed' };
  }
}

/** Removes one saved stroke (a hard delete). */
export async function deleteSketch(s: SketchSave, id: string): Promise<boolean> {
  try {
    const res = await fetchOf(s)(`${base(s.projectId)}/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lockEpoch: s.lockEpoch() }),
    });
    return res.status === 200;
  } catch {
    return false;
  }
}
