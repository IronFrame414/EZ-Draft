// EZD-1101 (docs/architecture.md Storage buckets and paths: renders `<tenant_id>/<project_id>/<render_id>/full|1600|400.<ext>`;
// vault/build/assumptions/EZD-1101.md Settled "Storage", "Thumbnail and preview"): the render files. The full output
// keeps the provider's format; the 1600 px preview and the 400 px thumbnail are JPEG.
export const RENDERS_BUCKET = 'renders';

export type RenderImageType = 'image/png' | 'image/jpeg' | 'image/webp';

const EXT: Record<RenderImageType, 'png' | 'jpg' | 'webp'> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
};

export type RenderFiles = {
  full: string;
  preview: string;
  thumb: string;
  guide: string;
  mask: string;
};

export function renderFiles(
  r: { tenantId: string; projectId: string; renderId: string },
  type: RenderImageType,
): RenderFiles {
  const dir = `${r.tenantId}/${r.projectId}/${r.renderId}`;
  return {
    full: `${dir}/full.${EXT[type]}`,
    preview: `${dir}/1600.jpg`,
    thumb: `${dir}/400.jpg`,
    guide: `${dir}/guide.png`,
    mask: `${dir}/mask.png`,
  };
}

// EZD-3137 (2.5D build spec "Rendering pipeline > Flow of one render" step 2: "the model exported as glTF, a materials
// file (each slot's selection, image and real size)"): a bundle render's two files, in its own folder's bundle/.
// EZD-3138 ("lights from the model's light fixtures, the camera and the output size"): and its scene.json.
export type BundleFiles = { gltf: string; materials: string; scene: string };

export function bundleFiles(r: { tenantId: string; projectId: string; renderId: string }): BundleFiles {
  const dir = `${r.tenantId}/${r.projectId}/${r.renderId}/bundle`;
  return { gltf: `${dir}/model.glb`, materials: `${dir}/materials.json`, scene: `${dir}/scene.json` };
}
