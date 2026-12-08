// EZD-1014 (08 Exports "3D for EZ Binder | GLB", "iPhone AR | USDZ"; vault/build/assumptions/EZD-1014.md Settled "Which
// version and where the files go", "model.exported payload and download"): the server side of the 3D model export.
// The browser builds both files (lazy/exporters) and writes them straight to Storage with upload URLs signed here
// (storage_exports_model_insert); complete checks both are there and within 52,428,800 bytes, and answers 900 s
// signed downloads. Paths: exports/<tenant_id>/<project_id>/model/<model_version_id>/model.glb and model.usdz. Every
// read and signature is under the member's session (RLS and the storage policies apply).
import type { SignedUpload } from '../../lib/storage/upload';
import {
  StorageError,
  createSignedUpload,
  signedDownloadUrl,
  statObject,
  type DbClient,
} from '../storage/objects';

/** The largest model file stored (the global Storage upload limit, 50 MiB). */
export const MODEL_FILE_MAX_BYTES = 52_428_800;

export const MODEL_FILE_KINDS = ['glb', 'usdz'] as const;
export type ModelFileKind = (typeof MODEL_FILE_KINDS)[number];

export type ModelExportPaths = Readonly<Record<ModelFileKind, string>>;

export function modelExportPaths(tenantId: string, projectId: string, versionId: string): ModelExportPaths {
  const dir = `${tenantId}/${projectId}/model/${versionId}`.toLowerCase();
  return { glb: `${dir}/model.glb`, usdz: `${dir}/model.usdz` };
}

// Characters a file name cannot hold on Windows or macOS, and control characters.
const UNSAFE = /[\\/:*?"<>|\p{Cc}]+/gu;

/** The name a file downloads as: the project's name and the file's kind ("12 Oak St.glb"). */
export function modelFileName(projectName: string, kind: ModelFileKind): string {
  const base = projectName.replace(UNSAFE, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'model';
  return `${base}.${kind}`;
}

export type ModelProject = { id: string; tenantId: string; name: string };

/** The project as the member's session reads it; null when RLS hides it. */
export async function readModelProject(client: DbClient, projectId: string): Promise<ModelProject | null> {
  const r = await client.from('project').select('id, tenant_id, name').eq('id', projectId).maybeSingle();
  if (r.error) throw r.error;
  return r.data === null ? null : { id: r.data.id, tenantId: r.data.tenant_id, name: r.data.name };
}

/**
 * The saved version the files belong to: `versionId` when it is a version of the project the session can read, else
 * (null) the project's newest version. Null when there is none.
 */
export async function resolveModelVersion(
  client: DbClient,
  projectId: string,
  versionId: string | null,
): Promise<string | null> {
  let q = client.from('model_version').select('id').eq('project_id', projectId);
  q = versionId === null ? q : q.eq('id', versionId.toLowerCase());
  const r = await q.order('created_at', { ascending: false }).order('id', { ascending: false }).limit(1);
  if (r.error) throw r.error;
  return r.data[0]?.id ?? null;
}

export type ModelUploads = Readonly<Record<ModelFileKind, SignedUpload | null>>;

/** A signed upload for each file not stored yet (null for one that is: a version's files are written once). */
export async function signModelUploads(client: DbClient, paths: ModelExportPaths): Promise<ModelUploads> {
  const sign = async (path: string) => {
    if ((await statObject(client, { bucket: 'exports', path })) !== null) return null;
    return createSignedUpload(client, { bucket: 'exports', path });
  };
  const [glb, usdz] = await Promise.all([sign(paths.glb), sign(paths.usdz)]);
  return { glb, usdz };
}

export type ModelFilesCheck = 'ok' | 'missing' | 'too_large';

/**
 * Both files are stored and neither is over MODEL_FILE_MAX_BYTES. The browser checks the sizes before it uploads and
 * Storage refuses a larger upload (its 50 MiB limit), so this only guards against a file written some other way.
 */
export async function checkModelFiles(client: DbClient, paths: ModelExportPaths): Promise<ModelFilesCheck> {
  const [glb, usdz] = await Promise.all(
    MODEL_FILE_KINDS.map((k) => statObject(client, { bucket: 'exports', path: paths[k] })),
  );
  if (glb === null || usdz === null) return 'missing';
  return glb.size > MODEL_FILE_MAX_BYTES || usdz.size > MODEL_FILE_MAX_BYTES ? 'too_large' : 'ok';
}

export type ModelFileLink = { name: string; url: string };

// Storage serves a signed link as an attachment with this file name when the link carries `download`.
function withDownloadName(url: string, name: string): string {
  const u = new URL(url);
  u.searchParams.set('download', name);
  return u.toString();
}

/** The two files as 900 s signed downloads, GLB first; null when Storage no longer has one. */
export async function modelFileLinks(
  client: DbClient,
  paths: ModelExportPaths,
  projectName: string,
): Promise<ModelFileLink[] | null> {
  try {
    return await Promise.all(
      MODEL_FILE_KINDS.map(async (k) => {
        const name = modelFileName(projectName, k);
        return { name, url: withDownloadName(await signedDownloadUrl(client, { bucket: 'exports', path: paths[k] }), name) };
      }),
    );
  } catch (e) {
    if (e instanceof StorageError && e.code === 'object_not_found') return null;
    throw e;
  }
}
