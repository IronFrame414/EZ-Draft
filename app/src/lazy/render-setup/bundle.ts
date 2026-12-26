// EZD-3137 (2.5D build spec "Rendering pipeline > Flow of one render" step 2: "EZ Draft builds a render job: the model
// exported as glTF, a materials file (each slot's selection, image and real size)"; AC-EZD-3137-1, -4;
// vault/build/assumptions/EZD-3137.md): a bundle render's two files, built in the browser when Render is pressed.
//
// - model.glb: the proposed model (Existing and New, demo hidden, as the 3D view's Proposed filter) as one binary glTF
//   in metres with Y up (plan x → X, plan y → −Z, height → Y, inches × 0.0254, model-export.ts toExportMatrix). Every
//   surface of the materials file (lib/selections/materials-file.ts, EZD-3133) that has a shape in the model is its own
//   mesh, named by its materials file key (object id, slot key and part), so the render worker finds each surface's
//   material by name:
//     - a wall face zone: its skin over its pieces, the openings cut out (scene-3d zoneSkinGeometry); the wall's own
//       ends, top and opening sides go with the first zone of the wall;
//     - a room's floor and ceiling, a soffit's or tray's faces: the 3D view's meshes;
//     - a cabinet box: its back, top and bottom (box), its front (fronts) and its two ends (end_panels), from the
//       box's place in its run (geometry objectSolids);
//     - a counter run: a 1 1/2" top over each of its boxes (S04 Height, SOLID_COUNTERTOP_THICKNESS_IN);
//     - a countertop piece, a fixture or appliance body, a light body: the 3D view's solid.
//   A surface with no shape in the model (room trim, cabinet hardware) and anything with no slot (door leaves, window
//   panes, beams) is not in the glTF.
// - materials.json: the materials file of the same model and the project's selections, less the surfaces with no mesh,
//   so its keys are exactly the glTF's mesh names. Images stay storage paths in it; the glTF embeds no image and no
//   texture (each mesh has a plain material named by its key, in the selection's color or a neutral gray).
//
// Loaded by import() from the Render press only (generate.ts), and it reaches the 3D scene and the exporter only by
// import(), so none of it is in any page's first load (CLAUDE.md rule 11; AC-EZD-3137-4).
import type { Objects } from '../../editor/model/patches';
import type { MaterialSelection } from '../../lib/selections/kinds';
import type { MaterialsFile, MaterialsFileEntry } from '../../lib/selections/materials-file';

export type RenderBundleFiles = {
  /** The binary glTF (model.glb). */
  readonly gltf: Uint8Array;
  /** The materials file's exact bytes (materials.json). */
  readonly materials: Uint8Array;
  /** The materials file the bytes hold. */
  readonly file: MaterialsFile;
};

/** The bundle of `objects` with the project's `selections`. */
export async function buildRenderBundle(
  objects: Objects,
  selections: readonly MaterialSelection[],
): Promise<RenderBundleFiles> {
  // The materials file builder by import() too: only the lazy 3D chunk imports it statically (EZD-3133).
  const [{ materialsFile, materialsFileJson, materialsFileKey }, { bundleGltf }] = await Promise.all([
    import('../../lib/selections/materials-file'),
    import('./bundle-gltf'),
  ]);
  const model = {
    objects: [...objects].map(([id, v]) => ({ id, type: v.type, data: v.data })),
  } as unknown as Parameters<typeof materialsFile>[0];
  const full = materialsFile(model, selections);
  const { gltf, keys } = await bundleGltf(objects, model, full.entries);
  const file: MaterialsFile = {
    version: full.version,
    entries: full.entries.filter((e) => keys.has(materialsFileKey(e))),
  };
  return { gltf, materials: new TextEncoder().encode(materialsFileJson(file)), file };
}

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

/** The project's selections (EZD-3124 route); throws when they cannot be read, so no bundle is built without them. */
export async function readProjectSelections(
  projectId: string,
  fetchImpl: Fetch,
): Promise<MaterialSelection[]> {
  const res = await fetchImpl(
    `/api/projects/${encodeURIComponent(projectId)}/material-selections`,
    { cache: 'no-store', credentials: 'same-origin' },
  );
  if (!res.ok) throw new Error(`render_bundle.selections_${res.status}`);
  const json = (await res.json()) as { selections?: unknown };
  if (!Array.isArray(json.selections)) throw new Error('render_bundle.selections');
  return json.selections as MaterialSelection[];
}

/** The press's bundle: the project's selections read now, then the files of the model as it is. */
export async function renderBundleFor(
  projectId: string,
  objects: Objects,
  fetchImpl: Fetch = (...a) => fetch(...a),
): Promise<RenderBundleFiles> {
  return buildRenderBundle(objects, await readProjectSelections(projectId, fetchImpl));
}

export type { MaterialsFileEntry };
