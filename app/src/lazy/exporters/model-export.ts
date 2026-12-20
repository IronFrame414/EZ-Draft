// EZD-1014 (08 Exports "3D for EZ Binder | GLB (compressed) | Lightweight for <model-viewer>", "iPhone AR | USDZ | AR
// Quick Look"; AC-EZD-1014-1, -2; vault/build/assumptions/EZD-1014.md Settled "Draco", "Units, axes and what is
// exported"): the 3D model files. The model is built by the 3D view's own scene (scene-3d/scene.ts, loaded with
// import(): another lazy module is reached only that way) from the open
// model's objects, as the Proposed view shows it (Existing and New, no Demo; Q-0667), with no design option patches,
// no scan mesh and no layer rows (every row as built). Only meshes are kept (no lights, edge lines, tile lines, section
// frame or frame probe). Each mesh is baked into metres with Y up (plan x → X, plan y → −Z, height → Y, inches ×
// 0.0254), indexed with its flat normals kept (Draco skips unindexed primitives) and given a MeshStandardMaterial in its 3D colour (the two
// exporters write Standard materials; the Lambert ones of the 3D view would be approximated). Catalog textures are not
// carried (vault/build/assumptions/EZD-1014.md Open "Textures"). GLTFExporter writes the GLB, which the Draco step
// (`dracoCompress`, workers/model-draco.ts, run in workers/model-export.worker.ts) rewrites with KHR_draco_mesh_compression; USDZExporter
// writes the USDZ (metersPerUnit 1, upAxis Y, so AR Quick Look shows it at true scale).
// What this module takes from 'three' the editor already loads; the bundler keeps one copy of three for the whole app,
// in the chunk the editor loads first, so anything more taken from it here grows the editor's first load (CLAUDE.md
// rule 11; the editor's 500,000 bytes). So the material class comes from three's source files (its own small copy,
// loaded only here), and the vertices are indexed by `indexedGeometry` below, not by three's BufferGeometryUtils
// (which brings the interleaved and instanced buffer classes with it).
import {
  BufferAttribute,
  BufferGeometry,
  Group,
  Matrix4,
  Mesh,
  Scene,
  type Material,
  type MeshLambertMaterial,
  type Object3D,
} from 'three';
import { MeshStandardMaterial } from 'three/src/materials/MeshStandardMaterial.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { USDZExporter } from 'three/addons/exporters/USDZExporter.js';
import type { Objects } from '../../editor/model/patches';
import { eyeDefaults, statusShown, type PhaseFilter } from '../../lib/plan/phase-view';

/** Inches to metres (glTF and USD are in metres here). */
export const METRES_PER_INCH = 0.0254;

// The Proposed view's phase eyes (Q-0667): Existing and New shown, Demo hidden. No type eyes: layers are ignored.
const PROPOSED_EYES = eyeDefaults('proposed');
const proposedFilter: PhaseFilter & { subscribe(listener: () => void): () => void } = {
  version: () => 0,
  shown: (status) => statusShown(PROPOSED_EYES, status),
  subscribe: () => () => {},
};

/** Plan inches with z up to metres with Y up: (x, y, z) → (x, z, −y) × 0.0254. */
export function toExportMatrix(): Matrix4 {
  return new Matrix4()
    .makeScale(METRES_PER_INCH, METRES_PER_INCH, METRES_PER_INCH)
    .multiply(new Matrix4().makeRotationX(-Math.PI / 2));
}

function standardOf(m: Material, cache: Map<Material, MeshStandardMaterial>): MeshStandardMaterial {
  const known = cache.get(m);
  if (known !== undefined) return known;
  const lambert = m as MeshLambertMaterial;
  const made = new MeshStandardMaterial({
    color: lambert.color?.clone(),
    opacity: m.opacity,
    transparent: m.transparent,
    side: m.side,
    roughness: 0.9,
    metalness: 0,
  });
  made.name = m.name;
  cache.set(m, made);
  return made;
}

/** Vertices closer than this on every axis (metres) and with the same normal are one vertex. */
const MERGE_STEP = 1e-6;

/**
 * The same triangles with each distinct vertex (position and normal) stored once and an index naming them: Draco skips
 * unindexed primitives. Corners of one flat face share its normal, so they join; corners of different faces do not.
 */
export function indexedGeometry(g: BufferGeometry): BufferGeometry {
  const pos = g.getAttribute('position');
  const nor = g.getAttribute('normal');
  const order = g.index;
  const corners = order !== null ? order.count : pos.count;
  const known = new Map<string, number>();
  const positions: number[] = [];
  const normals: number[] = [];
  const index = new Uint32Array(corners);
  const cell = (v: number) => Math.round(v / MERGE_STEP);
  for (let c = 0; c < corners; c += 1) {
    const i = order !== null ? order.getX(c) : c;
    const p = [pos.getX(i), pos.getY(i), pos.getZ(i)] as const;
    const n = [nor.getX(i), nor.getY(i), nor.getZ(i)] as const;
    const key = `${cell(p[0])},${cell(p[1])},${cell(p[2])},${cell(n[0])},${cell(n[1])},${cell(n[2])}`;
    let at = known.get(key);
    if (at === undefined) {
      at = positions.length / 3;
      known.set(key, at);
      positions.push(...p);
      normals.push(...n);
    }
    index[c] = at;
  }
  const out = new BufferGeometry();
  out.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  out.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3));
  out.setIndex(new BufferAttribute(index, 1));
  return out;
}

function isShown(node: Object3D): boolean {
  for (let n: Object3D | null = node; n !== null; n = n.parent) if (!n.visible) return false;
  return true;
}

/**
 * The export scene of a model: one mesh per drawn mesh of the 3D view, in metres with Y up. The caller disposes it
 * with `disposeExportScene` once written.
 */
export async function buildExportScene(objects: Objects): Promise<Scene> {
  const { createScene3d } = await import('../scene-3d/scene');
  const scene3d = createScene3d({
    store: { getState: () => ({ objects }), subscribe: () => () => {} },
    phase: proposedFilter,
  });
  // EZD-3072: the model files keep the objects' own colours, not the 3D view's finishes-off gray
  // (vault/build/assumptions/EZD-3072.md).
  scene3d.display.setFinishes(true);
  try {
    const root = scene3d.object;
    root.updateMatrixWorld(true);
    const axis = toExportMatrix();
    const materials = new Map<Material, MeshStandardMaterial>();
    const out = new Scene();
    out.name = 'model';
    const meshes = new Group();
    meshes.name = 'model';
    out.add(meshes);
    let n = 0;
    root.traverse((node) => {
      if (!(node instanceof Mesh) || !isShown(node)) return;
      const drawn = node as Mesh;
      const source = drawn.geometry as BufferGeometry;
      const pos = source.getAttribute('position');
      if (pos === undefined || pos.count < 3) return;
      const g = new BufferGeometry();
      g.setAttribute('position', (pos as BufferAttribute).clone());
      if (source.index !== null) g.setIndex(source.index.clone());
      // The 3D view's flat normals (one per face), so merging joins only corners of the same face and edges stay sharp.
      const normal = source.getAttribute('normal');
      if (normal !== undefined) g.setAttribute('normal', (normal as BufferAttribute).clone());
      else g.computeVertexNormals();
      g.applyMatrix4(new Matrix4().copy(axis).multiply(node.matrixWorld));
      const indexed = indexedGeometry(g);
      g.dispose();
      const material = Array.isArray(drawn.material)
        ? drawn.material.map((m: Material) => standardOf(m, materials))
        : standardOf(drawn.material as Material, materials);
      const mesh = new Mesh(indexed, material);
      mesh.name = node.name || node.parent?.name || `mesh-${n}`;
      n += 1;
      meshes.add(mesh);
    });
    return out;
  } finally {
    scene3d.dispose();
  }
}

export function disposeExportScene(scene: Scene): void {
  const materials = new Set<Material>();
  scene.traverse((node) => {
    if (!(node instanceof Mesh)) return;
    (node.geometry as BufferGeometry).dispose();
    for (const m of Array.isArray(node.material) ? node.material : [node.material]) materials.add(m as Material);
  });
  for (const m of materials) m.dispose();
}

/** The model as a GLB (no compression yet). */
export async function writeGlb(scene: Scene): Promise<Uint8Array> {
  const out = await new GLTFExporter().parseAsync(scene, { binary: true, onlyVisible: true });
  if (!(out instanceof ArrayBuffer)) throw new Error('glb_not_binary');
  return new Uint8Array(out);
}

/** The model as a USDZ archive (the .usda first, every file stored and 64-byte aligned). */
export async function writeUsdz(scene: Scene): Promise<Uint8Array> {
  return new USDZExporter().parseAsync(scene, { quickLookCompatible: true });
}
