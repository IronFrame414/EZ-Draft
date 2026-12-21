// EZD-3093 (spec additions 2026-12-19-model-2-5d-build-spec.md "Libraries": "Vector 3D line drawings | An
// edge-projection add-on for three.js, such as three-edge-projection | Project model edges to 2D with hidden lines
// removed, for sheets"; 2026-12-19-model-2-5d-audit.md decision on spec Q4; AC-EZD-3093-2 to -5). The trial of
// three-edge-projection: the 3D solids of @ezdraft/geometry/scene3d (walls, cabinets, countertops, fixtures, devices)
// as three meshes, projected along a view with hidden lines removed, answered as 2D segments in sheet inches. No app
// feature reads it yet; it is a lazy module so the library never reaches a first load (CLAUDE.md rule 11).
//
// Like the path tracer (docs/architecture.md "Path tracer's own three"), it uses three's source modules, never the
// build the editor entry shares, and the app build's loader points the library's own `from 'three'` imports at the
// same modules (app/tools/pathtracer-three-loader.cjs, turbopack.rules in app/next.config.ts). It never imports
// three-mesh-bvh itself; the library builds its own BVH.
import {
  BufferAttribute,
  BufferGeometry,
  ExtrudeGeometry,
  Matrix4,
  Mesh,
  Path,
  Shape,
  Vector2,
} from 'three/src/Three.js';
import { ProjectionGenerator } from 'three-edge-projection';
import type { OpeningData, StoredObject, WallData } from '@ezdraft/geometry/schema';
import {
  objectSolids,
  wallSolid,
  type FacePoint,
  type SolidContext,
  type SolidSlab,
  type WallSolid,
} from '@ezdraft/geometry/scene3d';

export type Vec3 = readonly [number, number, number];
export type SheetPoint = { x: number; y: number };
export type SheetSegment = { a: SheetPoint; b: SheetPoint };

/**
 * A view for the projection: `right` is the sheet's +x and `up` its +y, both unit vectors in model space (x east,
 * y north, z up, inches). The viewer looks from right × up toward the model.
 */
export type ProjectionView = { right: Vec3; up: Vec3 };

/** The plan view: from above, north up. */
export const TOP_VIEW: ProjectionView = { right: [1, 0, 0], up: [0, 1, 0] };
/** The front view: from the south looking north, east to the right, up up. */
export const FRONT_VIEW: ProjectionView = { right: [1, 0, 0], up: [0, 0, 1] };

const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

// The library projects along three's +y, the viewer on the +y side, onto the x-z plane. This rotation takes model
// space to it: three x = sheet x, three y = toward the viewer, three z = minus sheet y (rows right, toward, -up form
// a proper rotation, so winding is kept).
function viewMatrix(view: ProjectionView): Matrix4 {
  const r = view.right;
  const u = view.up;
  const t = cross(r, u);
  return new Matrix4().set(
    r[0],
    r[1],
    r[2],
    0,
    t[0],
    t[1],
    t[2],
    0,
    -u[0],
    -u[1],
    -u[2],
    0,
    0,
    0,
    0,
    1,
  );
}

/**
 * A box (eight corners: the bottom four in order, then the top four, as scene3d's BeamBox) as a closed indexed mesh,
 * every triangle wound outward so coplanar triangles make no edge.
 */
export function boxGeometry(box: readonly Vec3[]): BufferGeometry {
  if (box.length !== 8) throw new RangeError('edge_projection_box_corners');
  const quads: [number, number, number, number][] = [
    [0, 1, 2, 3],
    [4, 5, 6, 7],
    [0, 1, 5, 4],
    [1, 2, 6, 5],
    [2, 3, 7, 6],
    [3, 0, 4, 7],
  ];
  const c = [0, 1, 2].map((k) => box.reduce((s, p) => s + p[k]!, 0) / 8) as unknown as Vec3;
  const index: number[] = [];
  const tri = (i: number, j: number, k: number) => {
    const a = box[i]!;
    const b = box[j]!;
    const d = box[k]!;
    const n = cross(
      [b[0] - a[0], b[1] - a[1], b[2] - a[2]],
      [d[0] - a[0], d[1] - a[1], d[2] - a[2]],
    );
    const out = (a[0] + b[0] + d[0]) / 3 - c[0];
    const outY = (a[1] + b[1] + d[1]) / 3 - c[1];
    const outZ = (a[2] + b[2] + d[2]) / 3 - c[2];
    if (n[0] * out + n[1] * outY + n[2] * outZ >= 0) index.push(i, j, k);
    else index.push(i, k, j);
  };
  for (const [a, b, d, e] of quads) {
    tri(a, b, d);
    tri(a, d, e);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(box.flatMap((p) => [...p])), 3));
  g.setIndex(index);
  return g;
}

const shapeOf = (
  outer: readonly { x: number; y: number }[],
  holes: readonly (readonly { x: number; y: number }[])[],
) => {
  const s = new Shape(outer.map((p) => new Vector2(p.x, p.y)));
  for (const h of holes) s.holes.push(new Path(h.map((p) => new Vector2(p.x, p.y))));
  return s;
};

/** A countertop slab: its outline with holes, extruded from bottom to top. */
export function slabGeometry(slab: SolidSlab): BufferGeometry {
  const g = new ExtrudeGeometry(shapeOf(slab.outer, slab.holes), {
    depth: slab.top - slab.bottom,
    bevelEnabled: false,
  });
  g.translate(0, 0, slab.bottom);
  return g;
}

const fp = (p: FacePoint) => ({ x: p[0], y: p[1] });

/** A wall's face (its openings cut out), extruded through its thickness and set in place. */
export function wallGeometries(w: WallSolid): BufferGeometry[] {
  const shapes: Shape[] = [];
  const f = w.face;
  if (f.kind === 'outline')
    shapes.push(
      shapeOf(
        f.outer.map(fp),
        f.holes.map((h) => h.map(fp)),
      ),
    );
  else if (f.kind === 'rects') {
    for (const r of f.rects)
      shapes.push(
        shapeOf(
          [
            { x: r.x0, y: r.y0 },
            { x: r.x1, y: r.y0 },
            { x: r.x1, y: r.y1 },
            { x: r.x0, y: r.y1 },
          ],
          [],
        ),
      );
  } else for (const p of f.pieces) shapes.push(shapeOf(p.map(fp), []));
  // Face x along the wall, face y up, extrusion z through it: (along, up, through) is right-handed (wall-face.ts).
  const place = new Matrix4().set(
    w.along.x,
    0,
    w.through.x,
    w.origin.x,
    w.along.y,
    0,
    w.through.y,
    w.origin.y,
    0,
    1,
    0,
    0,
    0,
    0,
    0,
    1,
  );
  return shapes.map((s) =>
    new ExtrudeGeometry(s, { depth: w.thickness, bevelEnabled: false }).applyMatrix4(place),
  );
}

/**
 * The 3D solids of one floor's objects as meshes in model space: each wall (openings cut out, from wallSolid) and
 * each object solid's boxes, glass and slab (from objectSolids).
 * EZD-3094: `keep` picks the objects whose solids are drawn; the solids are still worked from every object (a run
 * placed on its wall, an opening cut in its wall), as the 3D view works them before it hides a row.
 */
export function modelGeometries(
  objects: readonly StoredObject[],
  ctx: SolidContext,
  keep: (object: StoredObject) => boolean = () => true,
): BufferGeometry[] {
  const out: BufferGeometry[] = [];
  const hosted = new Map<string, { data: OpeningData }[]>();
  for (const o of objects) {
    if (o.type !== 'opening') continue;
    const d = o.data as OpeningData;
    const host = d.geometry.hostWallId;
    if (host === null) continue;
    const list = hosted.get(host.toLowerCase()) ?? [];
    list.push({ data: d });
    hosted.set(host.toLowerCase(), list);
  }
  for (const o of objects) {
    if (o.type !== 'wall' || !keep(o)) continue;
    const solid = wallSolid({ data: o.data as WallData }, hosted.get(o.id.toLowerCase()) ?? []);
    if (solid !== null && solid.thickness > 0 && solid.height > 0)
      out.push(...wallGeometries(solid));
  }
  const solids = objectSolids(
    objects.map((o) => ({ id: o.id, type: o.type, data: o.data })),
    ctx,
  );
  const byId = new Map(objects.map((o) => [o.id, o]));
  for (const [id, s] of solids) {
    const o = byId.get(id);
    if (o !== undefined && !keep(o)) continue;
    for (const b of [...s.boxes, ...s.glass]) out.push(boxGeometry(b));
    if (s.slab !== null) out.push(slabGeometry(s.slab));
  }
  return out;
}

/** Below this length (inches) a projected segment is a point (an edge seen end on) and is dropped. */
export const EDGE_PROJECTION_MIN_SEGMENT_IN = 1e-6;

/**
 * The visible edges of `geometries` (model space) seen along `view`, hidden lines removed, as sheet segments in
 * inches (sheet x along view.right, sheet y along view.up). Runs to the end in one call.
 */
export function projectVisibleEdges(
  geometries: readonly BufferGeometry[],
  view: ProjectionView,
): SheetSegment[] {
  const m = viewMatrix(view);
  const meshes = geometries.map((g) => {
    const mesh = new Mesh(g.clone().applyMatrix4(m));
    mesh.updateMatrixWorld(true);
    return mesh;
  });
  const generator = new ProjectionGenerator();
  generator.iterationTime = Infinity;
  const task = generator.generate(meshes);
  let step = task.next();
  while (!step.done) step = task.next();
  const pos = step.value.visibleEdges.getLineGeometry().getAttribute('position');
  const out: SheetSegment[] = [];
  for (let i = 0; i + 1 < pos.count; i += 2) {
    const a = { x: pos.getX(i), y: -pos.getZ(i) };
    const b = { x: pos.getX(i + 1), y: -pos.getZ(i + 1) };
    if (Math.hypot(b.x - a.x, b.y - a.y) > EDGE_PROJECTION_MIN_SEGMENT_IN) out.push({ a, b });
  }
  for (const mesh of meshes) mesh.geometry.dispose();
  return out;
}
