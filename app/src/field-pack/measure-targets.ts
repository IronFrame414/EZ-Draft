// EZD-1406 (S17 "Plan canvas: tap point | Sets point A, then B; snaps to walls, corners and cabinets"; "Highlighted
// object | Measured object (SB36) outlined in blue dashed"; vault/build/assumptions/EZD-1406.md Settled "Snaps"): what
// a Measure tab point snaps to, worked out on the server with the pack (server/field-pack/read.ts), so the phone's
// Measure tab holds no geometry code and snaps offline from its stored copy. Each wall is its outline between its two
// faces (wallFaceLines, the faces EZD-231's measure snaps to), each base row cabinet box, filler, panel, corner and
// shelf its footprint (cabinetFootprints, as the plan draws it). The phone snaps to their corners, side middles and
// sides (measure.ts snapPoint).
import { cabinetFootprints, wallFaceLines, type ModelObject, type Point } from '@ezdraft/geometry';
import type { MeasureTarget, MeasureTargetName } from './types';

const lower = (s: string) => s.toLowerCase();
// Model inches to the 1/1000", as the plan's marks (plan/marks.ts).
const n = (v: number) => Math.round(v * 1000) / 1000;
const flat = (points: readonly Point[]): number[] => points.flatMap((p) => [n(p.x), n(p.y)]);

const levelOf = (o: ModelObject): string | null => {
  const l = (o.data as { level?: unknown }).level;
  return typeof l === 'string' ? l : null;
};

const MEMBER_NAME: Record<string, MeasureTargetName> = {
  cabinet_filler: 'filler',
  cabinet_panel: 'panel',
  cabinet_corner: 'corner',
  cabinet_shelf: 'shelf',
};

function cabinetName(o: ModelObject | undefined): MeasureTargetName {
  if (o === undefined) return 'base';
  if (o.type === 'cabinet_box') {
    const t = o.data.attributes.boxType;
    // A box type "wall" is a wall cabinet, named apart from a wall.
    return t === 'wall' ? 'wall_cabinet' : t;
  }
  return MEMBER_NAME[o.type] ?? 'base';
}

function cabinetCode(o: ModelObject | undefined): string | null {
  const code = (o?.data as { attributes?: { code?: unknown } } | undefined)?.attributes?.code;
  return typeof code === 'string' && code.trim() !== '' ? code.trim() : null;
}

/** The snap targets of each floor, by floor id (lower case). */
export function measureTargets(objects: readonly ModelObject[]): Record<string, MeasureTarget[]> {
  const out: Record<string, MeasureTarget[]> = {};
  const add = (level: string, t: MeasureTarget) => (out[lower(level)] ??= []).push(t);
  const levels = new Set<string>();
  for (const o of objects) {
    const level = levelOf(o);
    if (level === null) continue;
    if (o.type === 'wall') {
      const { left, right } = wallFaceLines(o.data);
      add(level, {
        id: o.id,
        name: 'wall',
        code: null,
        outline: flat([left.start, left.end, right.end, right.start]),
      });
    } else if (o.type === 'cabinet_run') {
      levels.add(level);
    }
  }
  const byId = new Map(objects.map((o) => [lower(o.id), o]));
  for (const level of levels) {
    for (const f of cabinetFootprints(objects, level)) {
      const member = byId.get(lower(f.id));
      add(level, { id: f.id, name: cabinetName(member), code: cabinetCode(member), outline: flat(f.outline) });
    }
  }
  return out;
}
