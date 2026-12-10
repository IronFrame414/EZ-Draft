// EZD-1410 (S17 Photo pin "Tap opens photo + note"): a short signed link to a photo pin's photo, read through the
// caller's session client, so RLS on field_pin (members who see the project) and on the media bucket (scope) decide.
// pin_not_found when the pin is not the project's, not visible to the caller, or has no photo.
import { StorageError, signedDownloadUrl, type DbClient } from '../storage/objects';

// Long enough to open the photo after the tap; the link is never stored.
export const PIN_PHOTO_SECONDS = 300;

export type PinPhoto = { ok: true; url: string } | { ok: false; code: 'pin_not_found' | 'file_not_found' };

export async function pinPhotoUrl(client: DbClient, projectId: string, pinId: string): Promise<PinPhoto> {
  const { data, error } = await client
    .from('field_pin')
    .select('photo_path')
    .eq('id', pinId)
    .eq('project_id', projectId)
    .maybeSingle();
  if (error) throw error;
  if (data === null || data.photo_path === null) return { ok: false, code: 'pin_not_found' };
  try {
    return {
      ok: true,
      url: await signedDownloadUrl(client, { bucket: 'media', path: data.photo_path }, { expiresIn: PIN_PHOTO_SECONDS }),
    };
  } catch (e) {
    if (e instanceof StorageError && e.code === 'object_not_found') return { ok: false, code: 'file_not_found' };
    throw e;
  }
}
