// EZD-1405 (board S17c3DPhone object card: tag, name, where, Width, Depth, Height, Finish; S17 "Company costs never
// shown"; vault/build/assumptions/EZD-1405.md Settled "3D tab contents" "the S17c object card (name, position, width,
// depth, height, finish, no price)"): what the field pack's 3D tab shows for a tapped object, pure. Sizes are whole
// inches and a fraction to the 1/16" (03g), as the board's card reads them (36", 34 1/2"), the finish is the typed finish or its catalog item's name, and no
// cost or price is read.
import { formatInches } from '../../lib/catalog/catalog';

export type CardObject = { type: string; data: Record<string, unknown> };
export type CardRoom = { id: string; name: string; box: { minX: number; minY: number; maxX: number; maxY: number }; level: string };

export type ObjectCardInfo = {
  id: string;
  // The cabinet code (SB36) or null.
  tag: string | null;
  name: string;
  // The room it stands in, or null.
  where: string | null;
  width: string | null;
  depth: string | null;
  height: string | null;
  finish: string | null;
};

const lower = (s: string) => s.toLowerCase();
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);
const len = (v: unknown): string | null => {
  const n = num(v);
  return n === null ? null : `${formatInches(n)}"`;
};
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);

// A point the object stands at: its own position, start or first boundary point, or (a run member) its run's start.
function pointOf(o: CardObject, objects: ReadonlyMap<string, CardObject>): { x: number; y: number } | null {
  const g = o.data.geometry as Record<string, unknown> | undefined;
  const pt = (v: unknown) =>
    v !== null && typeof v === 'object' && typeof (v as { x?: unknown }).x === 'number'
      ? (v as { x: number; y: number })
      : null;
  if (g !== undefined) {
    const p = pt(g.position) ?? pt(g.center) ?? pt(g.start) ?? pt(g.at);
    if (p !== null) return p;
    if (Array.isArray(g.boundary) && g.boundary.length > 0) return pt(g.boundary[0]);
    if (Array.isArray(g.points) && g.points.length > 0) return pt(g.points[0]);
    if (typeof g.runId === 'string') {
      const run = [...objects].find(([id]) => lower(id) === lower(g.runId as string))?.[1];
      if (run !== undefined) return pointOf(run, objects);
    }
  }
  return null;
}

function runOf(id: string, objects: ReadonlyMap<string, CardObject>): CardObject | undefined {
  for (const [, o] of objects) {
    if (o.type !== 'cabinet_run') continue;
    // A run lists its members by row (base, upper).
    const at = o.data.attributes as { base?: unknown; upper?: unknown } | undefined;
    const members = [
      ...(Array.isArray(at?.base) ? at.base : []),
      ...(Array.isArray(at?.upper) ? at.upper : []),
    ];
    if (members.some((m) => typeof m === 'string' && lower(m) === lower(id))) return o;
  }
  return undefined;
}

export function objectCard(
  id: string,
  objects: ReadonlyMap<string, CardObject>,
  rooms: readonly CardRoom[],
  finishNames: Readonly<Record<string, string>>,
  typeName: (type: string) => string,
): ObjectCardInfo | null {
  const o = objects.get(id) ?? [...objects].find(([k]) => lower(k) === lower(id))?.[1];
  if (o === undefined) return null;
  const a = (o.data.attributes ?? {}) as Record<string, unknown>;
  const tag = str(a.code);
  const name = str(a.name) ?? tag ?? typeName(o.type);
  const at = pointOf(o, objects) ?? (() => {
    const run = runOf(id, objects);
    return run === undefined ? null : pointOf(run, objects);
  })();
  const level = str(o.data.level);
  const room =
    at === null
      ? undefined
      : rooms.find(
          (r) =>
            (level === null || lower(r.level) === lower(level)) &&
            at.x >= r.box.minX &&
            at.x <= r.box.maxX &&
            at.y >= r.box.minY &&
            at.y <= r.box.maxY,
        );
  const catalogName = (v: unknown) => {
    const s = str(v);
    return s === null ? null : (finishNames[lower(s)] ?? null);
  };
  const finish =
    str(a.finish) ??
    catalogName(a.finishItemId) ??
    catalogName(a.finishCatalogItemId) ??
    catalogName(a.materialItemId) ??
    catalogName(a.catalogItemId);
  return {
    id,
    tag,
    name,
    where: room?.name ?? null,
    width: len(a.width),
    depth: len(a.depth),
    height: len(a.height),
    finish,
  };
}
