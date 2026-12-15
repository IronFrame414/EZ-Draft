// EZD-2116 (S22 Layout inspector "photos", Data shown "field_task (... photos ...)"; S17 Task row, Data shown
// "field_task: ... photos"; AC-EZD-2116-1 "a click opens the photo full size through a signed link of limited life";
// AC-EZD-2116-3): a field task's photos as short signed links, read through the caller's session client, so RLS on
// field_task (members who see the project) and on the media bucket (scope) decide. Photos are the { path, by, at,
// changeId } entries the task_photo action appends (20261126120000_field_task_actions.sql), oldest first. Only a
// published or done task is read (drafts are hidden from crew, S22 Decisions 2; a draft never has photos).
// task_not_found when the task is not the project's or not visible to the caller; photo_not_found when the task has
// no photo of that change id.
import type { DbClient } from '../storage/objects';
import { StorageError, signedDownloadUrl } from '../storage/objects';

// Long enough to load the thumbnails and open one; the links are never stored. As a photo pin's (EZD-1410).
export const TASK_PHOTO_SECONDS = 300;

export type TaskPhoto = { changeId: string; at: string; url: string };
type Entry = { path: string; changeId: string; at: string };

export type TaskPhotoList = { ok: true; photos: TaskPhoto[] } | { ok: false; code: 'task_not_found' };
export type TaskPhotoOpen =
  | { ok: true; url: string }
  | { ok: false; code: 'task_not_found' | 'photo_not_found' };

// A photo path is <tenant>/<project>/field-photos/<change id>.<jpg|png>; one of another project is never signed.
function entriesOf(photos: unknown, projectId: string): Entry[] {
  if (!Array.isArray(photos)) return [];
  const out: Entry[] = [];
  for (const p of photos as unknown[]) {
    if (p === null || typeof p !== 'object') continue;
    const { path, changeId, at } = p as Record<string, unknown>;
    if (typeof path !== 'string' || typeof changeId !== 'string') continue;
    const parts = path.split('/');
    if (parts.length !== 4 || parts[1] !== projectId || parts[2] !== 'field-photos') continue;
    out.push({ path, changeId, at: typeof at === 'string' ? at : '' });
  }
  return out;
}

async function taskEntries(client: DbClient, projectId: string, taskId: string): Promise<Entry[] | null> {
  const { data, error } = await client
    .from('field_task')
    .select('photos')
    .eq('id', taskId)
    .eq('project_id', projectId)
    .in('status', ['published', 'done'])
    .maybeSingle();
  if (error) throw error;
  if (data === null) return null;
  return entriesOf((data as { photos: unknown }).photos, projectId);
}

// A photo whose file is gone is left out of the list (and opens as photo_not_found).
async function sign(client: DbClient, path: string): Promise<string | null> {
  try {
    return await signedDownloadUrl(client, { bucket: 'media', path }, { expiresIn: TASK_PHOTO_SECONDS });
  } catch (e) {
    if (e instanceof StorageError && e.code === 'object_not_found') return null;
    throw e;
  }
}

/** The task's photos, oldest first, each with a signed link. */
export async function taskPhotos(client: DbClient, projectId: string, taskId: string): Promise<TaskPhotoList> {
  const entries = await taskEntries(client, projectId, taskId);
  if (entries === null) return { ok: false, code: 'task_not_found' };
  const urls = await Promise.all(entries.map((e) => sign(client, e.path)));
  const photos: TaskPhoto[] = [];
  entries.forEach((e, i) => {
    const url = urls[i];
    if (url) photos.push({ changeId: e.changeId, at: e.at, url });
  });
  return { ok: true, photos };
}

/** A fresh signed link to one photo of the task, named by the change id that added it. */
export async function taskPhotoUrl(
  client: DbClient,
  projectId: string,
  taskId: string,
  changeId: string,
): Promise<TaskPhotoOpen> {
  const entries = await taskEntries(client, projectId, taskId);
  if (entries === null) return { ok: false, code: 'task_not_found' };
  const entry = entries.find((e) => e.changeId === changeId);
  if (entry === undefined) return { ok: false, code: 'photo_not_found' };
  const url = await sign(client, entry.path);
  return url === null ? { ok: false, code: 'photo_not_found' } : { ok: true, url };
}
