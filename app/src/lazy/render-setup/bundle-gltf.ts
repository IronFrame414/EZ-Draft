// EZD-3137 (AC-EZD-3137-1; bundle.ts has the rules): the bundle's binary glTF, one mesh per materials file surface,
// named by its key. Loaded by import() from bundle.ts only. What it takes from 'three' the 3D view already takes (one
// copy of three for the app, CLAUDE.md rule 11); the material class comes from three's source files, as model-export.ts.
import type { ModelDocument, OpeningData, WallData } from '@ezdraft/geometry';
import { hostedFacts } from '@ezdraft/geometry/code-check';
import {
  objectSolids,
  SOLID_COUNTERTOP_THICKNESS_IN,
  wallSolid,
  type BeamBox,
  type WallSolid,
} from '@ezdraft/geometry/scene3d';
import {
  BufferAttribute,
  BufferGeometry,
  Group,
  Mesh,
  Scene,
  ShapeUtils,
  Vector2,
  Vector3,
  type Object3D,
} from 'three';
import { MeshStandardMaterial } from 'three/src/materials/MeshStandardMaterial.js';
import type { Objects } from '../../editor/model/patches';
import { eyeDefaults, statusShown, type PhaseFilter } from '../../lib/plan/phase-view';
import type { MaterialsFileEntry } from '../../lib/selections/materials-file';

// The Proposed view's phase eyes (Q-0667): Existing and New shown, Demo hidden (model-export.ts).
const PROPOSED_EYES = eyeDefaults('proposed');
const proposedFilter: PhaseFilter & { subscribe(listener: () => void): () => void } = {
  version: () => 0,
  shown: (status) => statusShown(PROPOSED_EYES, status),
  subscribe: () => () => {},
};

/** The neutral gray of a surface with no color selection (the glTF carries no image). */
export const BUNDLE_NEUTRAL_HEX = '#bfbfbf';

type Xyz = { x: number; y: number; z: number };
const lower = (id: string) => id.toLowerCase();
const isDemo = (data: unknown) => (data as { status?: unknown } | null)?.status === 'demo';

/** Triangles of `node`'s own geometry (and, with `deep`, of every mesh under it) in world (plan inches, z up). */
function trianglesOf(node: Object3D, deep: boolean, keep?: (n: Vector3) => boolean): number[] {
  node.updateWorldMatrix(true, true);
  const out: number[] = [];
  const take = (m: Mesh) => {
    const g = m.geometry as BufferGeometry;
    const pos = g.getAttribute('position');
    if (pos === undefined) return;
    const index = g.index;
    const count = index !== null ? index.count : pos.count;
    const v = [new Vector3(), new Vector3(), new Vector3()];
    const e1 = new Vector3();
    const e2 = new Vector3();
    for (let c = 0; c + 2 < count; c += 3) {
      for (let k = 0; k < 3; k++) {
        const i = index !== null ? index.getX(c + k) : c + k;
        v[k]!.set(pos.getX(i), pos.getY(i), pos.getZ(i)).applyMatrix4(m.matrixWorld);
      }
      if (keep !== undefined) {
        const n = e1.subVectors(v[1]!, v[0]!).cross(e2.subVectors(v[2]!, v[0]!));
        if (n.lengthSq() === 0 || !keep(n.normalize())) continue;
      }
      for (const p of v) out.push(p.x, p.y, p.z);
    }
  };
  if (node instanceof Mesh) take(node);
  if (deep)
    node.traverse((n) => {
      if (n !== node && n instanceof Mesh && n.userData.face === undefined) take(n);
    });
  return out;
}

/** Two triangles of a quad, wound to face away from `centre`. */
function quad(out: number[], [a, b, c, d]: readonly Xyz[], centre: Xyz): void {
  const u = { x: b!.x - a!.x, y: b!.y - a!.y, z: b!.z - a!.z };
  const w = { x: c!.x - a!.x, y: c!.y - a!.y, z: c!.z - a!.z };
  const n = { x: u.y * w.z - u.z * w.y, y: u.z * w.x - u.x * w.z, z: u.x * w.y - u.y * w.x };
  const m = { x: (a!.x + c!.x) / 2 - centre.x, y: (a!.y + c!.y) / 2 - centre.y, z: (a!.z + c!.z) / 2 - centre.z };
  const out1 = n.x * m.x + n.y * m.y + n.z * m.z >= 0;
  const order = out1 ? [a!, b!, c!, a!, c!, d!] : [a!, c!, b!, a!, d!, c!];
  for (const p of order) out.push(p.x, p.y, p.z);
}

const centreOf = (pts: readonly Xyz[]): Xyz => ({
  x: pts.reduce((s, p) => s + p.x, 0) / pts.length,
  y: pts.reduce((s, p) => s + p.y, 0) / pts.length,
  z: pts.reduce((s, p) => s + p.z, 0) / pts.length,
});

// A box's corners ([x, y, z] in plan inches) raised by its floor's elevation.
const lift = (b: BeamBox, z: number): Xyz[] => b.map(([x, y, h]) => ({ x, y, z: h + z }));

// A box's faces by its corners (object-solids quadBox: the plan quad at the bottom, then at the top). A cabinet's quad
// runs back left, back right, front right, front left (cabinetPlaces: depth 0 on the run's axis, toward its front).
const BOX_FACES = {
  back: [0, 1, 5, 4],
  bottom: [0, 1, 2, 3],
  top: [4, 5, 6, 7],
  endRight: [1, 2, 6, 5],
  front: [2, 3, 7, 6],
  endLeft: [3, 0, 4, 7],
} as const;

function faces(out: number[], box: readonly Xyz[], which: readonly (keyof typeof BOX_FACES)[]): void {
  const centre = centreOf(box);
  for (const f of which) quad(out, BOX_FACES[f].map((i) => box[i]!), centre);
}

/** A plan outline extruded from `bottom` to `top`: its sides, top and bottom. */
function prism(outline: readonly { x: number; y: number }[], bottom: number, top: number): number[] {
  const out: number[] = [];
  const ring = outline.map((p) => new Vector2(p.x, p.y));
  const centre = { ...centreOf(outline.map((p) => ({ ...p, z: 0 }))), z: (bottom + top) / 2 };
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % ring.length]!;
    quad(
      out,
      [
        { x: a.x, y: a.y, z: bottom },
        { x: b.x, y: b.y, z: bottom },
        { x: b.x, y: b.y, z: top },
        { x: a.x, y: a.y, z: top },
      ],
      centre,
    );
  }
  // The caps, wound to face up (top) and down (bottom) whichever way the outline runs.
  const ccw = ShapeUtils.area(ring) > 0;
  for (const [i, j, k] of ShapeUtils.triangulateShape(ring, [])) {
    const [p, q, r] = ccw ? [ring[i]!, ring[j]!, ring[k]!] : [ring[i]!, ring[k]!, ring[j]!];
    out.push(p.x, p.y, top, q.x, q.y, top, r.x, r.y, top);
    out.push(p.x, p.y, bottom, r.x, r.y, bottom, q.x, q.y, bottom);
  }
  return out;
}

const CABINET_SLOT_FACES: Readonly<Record<string, readonly (keyof typeof BOX_FACES)[]>> = {
  box: ['back', 'bottom', 'top'],
  fronts: ['front'],
  end_panels: ['endLeft', 'endRight'],
};

/**
 * The binary glTF of `objects`: one mesh for each of `entries` that has a shape in the model, named by its key.
 * `keys` lists the meshes written.
 */
export async function bundleGltf(
  objects: Objects,
  model: ModelDocument,
  entries: readonly MaterialsFileEntry[],
): Promise<{ gltf: Uint8Array; keys: Set<string> }> {
  const [{ createScene3d }, { toExportMatrix }, sel, { GLTFExporter }, { materialsFileKey }] = await Promise.all([
    import('../scene-3d/scene'),
    import('../exporters/model-export'),
    import('../scene-3d/selection-materials'),
    import('three/addons/exporters/GLTFExporter.js'),
    import('../../lib/selections/materials-file'),
  ]);
  const scene3d = createScene3d({
    store: { getState: () => ({ objects }), subscribe: () => () => {} },
    phase: proposedFilter,
  });
  const byId = new Map([...objects].map(([id, v]) => [lower(id), { id, ...v }]));
  const elevation = (id: string) => {
    const level = (byId.get(lower(id))?.data as { level?: unknown } | undefined)?.level;
    return typeof level === 'string' ? (scene3d.elevationOf(level) ?? 0) : 0;
  };
  const triangles = new Map<string, number[]>();
  const add = (key: string, tris: readonly number[]) => {
    if (tris.length < 9) return;
    const list = triangles.get(key) ?? [];
    list.push(...tris);
    triangles.set(key, list);
  };
  try {
    scene3d.object.updateMatrixWorld(true);
    // Cabinet boxes' places, for their slots and the counter runs over them.
    const sources = [...objects]
      .filter(([, v]) => !isDemo(v.data))
      .map(([id, v]) => ({ id, type: v.type, data: v.data }));
    const solids = objectSolids(sources as Parameters<typeof objectSolids>[0], {
      ceilingAt: () => null,
      heightOf: () => null,
    });
    const solidOf = (id: string) => {
      for (const [k, s] of solids) if (lower(k) === lower(id)) return s;
      return undefined;
    };
    const counterRuns = hostedFacts(model).counterRuns;

    // Each wall's solid and openings, worked once.
    const walls = new Map<string, { solid: WallSolid; holes: { lo: number; hi: number; bottom: number; top: number }[] } | null>();
    const wallOf = (wallId: string) => {
      const k = lower(wallId);
      if (walls.has(k)) return walls.get(k)!;
      const wall = byId.get(k);
      let made: { solid: WallSolid; holes: { lo: number; hi: number; bottom: number; top: number }[] } | null = null;
      if (wall !== undefined && wall.type === 'wall') {
        const openings = [...objects]
          .filter(([, v]) => v.type === 'opening' && !isDemo(v.data))
          .filter(([, v]) => {
            const host = (v.data.geometry as { hostWallId?: unknown } | undefined)?.hostWallId;
            return typeof host === 'string' && lower(host) === k;
          })
          .sort(([a], [b]) => (a < b ? -1 : 1))
          .map(([, v]) => ({ data: v.data as unknown as OpeningData }));
        const solid = wallSolid({ data: wall.data as unknown as WallData }, openings);
        if (solid !== null) {
          const start = (wall.data as unknown as WallData).geometry.start;
          const holes = openings.map(({ data: d }) => {
            const at =
              (d.geometry.center.x - start.x) * solid.along.x + (d.geometry.center.y - start.y) * solid.along.y;
            const lo = at - d.attributes.width / 2;
            return {
              lo,
              hi: lo + d.attributes.width,
              bottom: d.attributes.sillHeight,
              top: d.attributes.sillHeight + d.attributes.height,
            };
          });
          made = { solid, holes };
        }
      }
      walls.set(k, made);
      return made;
    };
    const wallBodyGiven = new Set<string>();

    for (const e of entries) {
      const key = materialsFileKey(e);
      const id = e.objectId;
      const type = byId.get(lower(id))?.type;
      if (e.zone !== null) {
        // A wall face zone: its skin; the wall's ends, top and opening sides go with the wall's first zone.
        const w = wallOf(id);
        if (w === null) continue;
        const lift = e.zone.kind === 'band' ? sel.BAND_SKIN_IN : sel.AREA_SKIN_IN;
        const g = sel.zoneSkinGeometry(w.solid, e.zone, w.holes, lift);
        if (g === null) continue;
        const skin = new Mesh(g);
        skin.position.z = elevation(id);
        add(key, trianglesOf(skin, false));
        g.dispose();
        if (!wallBodyGiven.has(lower(id))) {
          const body = scene3d.meshOf(id);
          if (body !== undefined) {
            const t = w.solid.through;
            add(key, trianglesOf(body, false, (n) => Math.abs(n.x * t.x + n.y * t.y) < 0.999));
            wallBodyGiven.add(lower(id));
          }
        }
        continue;
      }
      if (type === 'room') {
        const node = e.slot === 'floor' ? scene3d.meshOf(id) : e.slot === 'ceiling' ? scene3d.ceilingOf(id) : undefined;
        if (node !== undefined) add(key, trianglesOf(node, true));
        continue;
      }
      if (type === 'soffit' || type === 'ceiling_shape') {
        const node = scene3d.meshOf(id);
        if (node !== undefined) add(key, trianglesOf(node, true));
        continue;
      }
      if (type === 'cabinet_box') {
        const which = CABINET_SLOT_FACES[e.slot];
        const box = solidOf(id)?.boxes[0];
        if (which === undefined || box === undefined) continue;
        const out: number[] = [];
        faces(out, lift(box, elevation(id)), which);
        add(key, out);
        continue;
      }
      if (type === 'cabinet_run' && e.slot === 'counter' && e.partId !== null) {
        // A counter run's top: its outline (code-check hosted-facts, the one definition of a counter run), 1 1/2"
        // thick under the counter's top height.
        const run = counterRuns.find(
          (r) => r.memberIds[0] !== undefined && lower(r.memberIds[0]) === lower(e.partId!),
        );
        if (run === undefined || run.outline.length < 3) continue;
        const z = typeof run.level === 'string' ? (scene3d.elevationOf(run.level) ?? 0) : 0;
        add(key, prism(run.outline, z + run.top - SOLID_COUNTERTOP_THICKNESS_IN, z + run.top));
        continue;
      }
      // A countertop piece, a fixture or appliance body, a light body: the 3D view's solid.
      const node = scene3d.meshOf(id);
      if (node !== undefined) add(key, trianglesOf(node, true));
    }
  } finally {
    scene3d.dispose();
  }

  // Into metres, Y up; one mesh per key, in the materials file's order.
  const axis = toExportMatrix();
  const out = new Scene();
  out.name = 'model';
  const group = new Group();
  group.name = 'model';
  out.add(group);
  const keys = new Set<string>();
  for (const e of entries) {
    const key = materialsFileKey(e);
    const tris = triangles.get(key);
    if (tris === undefined || keys.has(key)) continue;
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(tris), 3));
    g.applyMatrix4(axis);
    g.computeVertexNormals();
    const material = new MeshStandardMaterial({
      color: e.material !== 'neutral' && e.material.type === 'color' ? e.material.hex : BUNDLE_NEUTRAL_HEX,
      roughness: 0.9,
      metalness: 0,
    });
    material.name = key;
    const mesh = new Mesh(g, material);
    mesh.name = key;
    group.add(mesh);
    keys.add(key);
  }
  try {
    // The mesh takes the key as its name too (GLTFExporter names only the node).
    const exporter = new GLTFExporter().register(() => ({
      writeMesh(mesh: Mesh, def: { name?: string }) {
        def.name = mesh.name;
      },
    }));
    const written = await exporter.parseAsync(out, { binary: true, onlyVisible: true });
    if (!(written instanceof ArrayBuffer)) throw new Error('render_bundle.glb_not_binary');
    return { gltf: new Uint8Array(written), keys };
  } finally {
    out.traverse((n) => {
      if (n instanceof Mesh) {
        (n.geometry as BufferGeometry).dispose();
        (n.material as MeshStandardMaterial).dispose();
      }
    });
  }
}
