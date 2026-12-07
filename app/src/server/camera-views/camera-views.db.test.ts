// EZD-1006 (CLAUDE.md rule 4; AC-EZD-1006-1; S07 Permissions "Save view, rename/delete saved views: Edit model. No
// edit lock needed."; 03c camera_view "thumb_path (captured on Save view and on overwrite only)";
// vault/build/assumptions/EZD-1006.md Settled rows; 20261206170000_camera_view.sql). Two companies: camera_view rows
// and their thumbnails never reach the other company. A member with Edit model saves, renames, overwrites and deletes.
// Table policies check tenant and project scope only (EZD-102 D4); Edit model for row changes is the routes' check
// (route tests), and the Storage policies refuse a thumbnail to a member without it. The camera round-trips through
// the database within 1e-6.
import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  harnessSql,
  signIn,
  type Member,
  type Session,
} from '../../../test-harness/rls/fixtures';
import { describeTenantIsolation } from '../../../test-harness/rls/isolation';
import { waitForStorageReady } from '../../../test-harness/storage/storage-state';
import type { Database } from '../db/database.types';
import { readObject, removeObject, uploadObject } from '../storage/objects';
import {
  createCameraView,
  deleteCameraView,
  listCameraViews,
  overwriteCameraView,
  renameCameraView,
  type CameraInput,
} from './camera-views';

vi.mock('../errors/report', () => ({ reportError: vi.fn(async () => undefined) }));

const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;

// A WebP header ("RIFF", size, "WEBP") and some bytes: Storage keeps the bytes as sent.
function webp(fill: number): Uint8Array {
  const bytes = new Uint8Array(64).fill(fill);
  bytes.set([82, 73, 70, 70], 0);
  bytes.set([56, 0, 0, 0], 4);
  bytes.set([87, 69, 66, 80], 8);
  return bytes;
}

// Values with many significant digits, so a single-precision column would fail the 1e-6 round trip.
const ORBIT: CameraInput = {
  mode: 'orbit',
  position: [-123.456789012345, -301.987654321, 245.000000123],
  target: [60.123456789, 48.987654321, 47.5],
  up: [0.123456789012, 0.234567890123, 0.964285714285],
  fov: 50,
  halfHeight: null,
  eyeHeight: null,
};
const ORTHO: CameraInput = {
  mode: 'ortho',
  position: [60.5, -1183.25, 48.125],
  target: [60.5, 48.75, 48.125],
  up: [0, 0, 1],
  fov: 50,
  halfHeight: 71.234567891,
  eyeHeight: null,
};

const near = (a: readonly number[], b: readonly number[]) => {
  for (let i = 0; i < b.length; i++) expect(Math.abs(a[i]! - b[i]!)).toBeLessThan(1e-6);
};

describe('EZD-1006 saved views', () => {
  describeTenantIsolation('camera_view', {
    makeRow: (t, ctx) => ({
      tenant_id: t,
      project_id: ctx.projectIds[0],
      name: 'Family room, overview',
      mode: 'orbit',
      position: [1, 2, 3],
      target: [4, 5, 6],
      up: [0, 0, 1],
      fov: 50,
    }),
    update: { name: 'Renamed' },
  });

  let tA = '';
  let tB = '';
  let pA = '';
  let editor: Member;
  let viewer: Member;
  let stranger: Member;
  let sEditor: Session;
  let sViewer: Session;
  let sStranger: Session;
  const paths: string[] = [];

  beforeAll(async () => {
    tA = await createTenant();
    tB = await createTenant();
    [pA] = await createProjects(tA, 1);
    editor = await createMember({ tenantId: tA, scope: 'all' });
    viewer = await createMember({ tenantId: tA, scope: 'all' });
    stranger = await createMember({ tenantId: tB, scope: 'all' });
    await harnessSql()`
      insert into public.user_permission (tenant_id, membership_id, permission_key, granted)
      values (${tA}::uuid, ${editor.membershipId}::uuid, 'edit_model', true),
             (${tA}::uuid, ${viewer.membershipId}::uuid, 'edit_model', false)`;
    await harnessSql()`
      insert into public.user_permission (tenant_id, membership_id, permission_key, granted)
      values (${tB}::uuid, ${stranger.membershipId}::uuid, 'edit_model', true)`;
    sEditor = await signIn(editor.email);
    sViewer = await signIn(viewer.email);
    sStranger = await signIn(stranger.email);
    await waitForStorageReady({ withinMs: 5000 });
  });

  afterAll(async () => {
    try {
      if (paths.length > 0) await adminDb().storage.from('media').remove(paths);
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  it('AC-EZD-1006-1 the saved camera reads back the same, orbit and ortho', async () => {
    const orbit = await createCameraView(db(sEditor), {
      projectId: pA,
      name: 'Family room, overview',
      camera: ORBIT,
      thumbnail: null,
      appUserId: editor.appUserId,
    });
    const ortho = await createCameraView(db(sEditor), {
      projectId: pA,
      name: 'Kitchen wall, straight',
      camera: ORTHO,
      thumbnail: null,
      appUserId: editor.appUserId,
    });
    expect(orbit.ok && ortho.ok).toBe(true);
    const list = await listCameraViews(db(sViewer), pA);
    if (!list.ok) throw new Error('list refused');
    const byName = new Map(list.value.map((v) => [v.name, v]));
    for (const [name, camera] of [
      ['Family room, overview', ORBIT],
      ['Kitchen wall, straight', ORTHO],
    ] as const) {
      const v = byName.get(name)!;
      expect(v.mode).toBe(camera.mode);
      near(v.position, camera.position);
      near(v.target, camera.target);
      near(v.up, camera.up);
      near([v.fov], [camera.fov]);
      expect(v.halfHeight === null).toBe(camera.halfHeight === null);
      if (camera.halfHeight !== null) near([v.halfHeight!], [camera.halfHeight]);
      expect(v.eyeHeight).toBeNull();
    }
  });

  it('a thumbnail is stored on save, replaced on overwrite, kept on rename, removed on delete', async () => {
    const made = await createCameraView(db(sEditor), {
      projectId: pA,
      name: 'Vault, look up',
      camera: ORBIT,
      thumbnail: webp(1),
      appUserId: editor.appUserId,
    });
    if (!made.ok) throw new Error('save refused');
    const id = made.value.id;
    const [row] = await harnessSql()<{ thumb_path: string; created_by: string }[]>`
      select thumb_path, created_by from public.camera_view where id = ${id}::uuid`;
    const first = row!.thumb_path;
    paths.push(first);
    expect(first).toMatch(new RegExp(`^${tA}/${pA}/views/${id}/[0-9a-f-]{36}\\.webp$`));
    expect(row!.created_by).toBe(editor.appUserId);
    expect(made.value.thumbUrl).toEqual(expect.any(String));
    expect(await readObject(db(sViewer), { bucket: 'media', path: first })).toEqual(webp(1));
    expect(await readObject(db(sStranger), { bucket: 'media', path: first })).toBeNull();

    const renamed = await renameCameraView(db(sEditor), {
      projectId: pA,
      viewId: id,
      name: 'Vault',
    });
    expect(renamed.ok && renamed.value.name).toBe('Vault');
    const [afterRename] = await harnessSql()<{ thumb_path: string }[]>`
      select thumb_path from public.camera_view where id = ${id}::uuid`;
    expect(afterRename!.thumb_path).toBe(first);

    const over = await overwriteCameraView(db(sEditor), {
      projectId: pA,
      viewId: id,
      camera: ORTHO,
      thumbnail: webp(2),
    });
    if (!over.ok) throw new Error('overwrite refused');
    expect(over.value.mode).toBe('ortho');
    const [afterOver] = await harnessSql()<{ thumb_path: string }[]>`
      select thumb_path from public.camera_view where id = ${id}::uuid`;
    const second = afterOver!.thumb_path;
    paths.push(second);
    expect(second).not.toBe(first);
    expect(await readObject(db(sEditor), { bucket: 'media', path: second })).toEqual(webp(2));
    expect(await readObject(db(sEditor), { bucket: 'media', path: first })).toBeNull();

    const gone = await deleteCameraView(db(sEditor), { projectId: pA, viewId: id });
    expect(gone.ok).toBe(true);
    const left = await harnessSql()`select 1 from public.camera_view where id = ${id}::uuid`;
    expect(left).toHaveLength(0);
    expect(await readObject(db(sEditor), { bucket: 'media', path: second })).toBeNull();
  });

  it('without Edit model: the list reads and Storage refuses a thumbnail on the view path', async () => {
    const made = await createCameraView(db(sEditor), {
      projectId: pA,
      name: 'Island from family rm',
      camera: ORBIT,
      thumbnail: null,
      appUserId: editor.appUserId,
    });
    if (!made.ok) throw new Error('save refused');
    const id = made.value.id;

    const list = await listCameraViews(db(sViewer), pA);
    expect(list.ok && list.value.map((v) => v.id)).toContain(id);

    const path = `${tA}/${pA}/views/${id}/${randomUUID()}.webp`;
    await expect(
      uploadObject(db(sViewer), { bucket: 'media', path }, webp(3), 'image/webp'),
    ).rejects.toMatchObject({
      code: 'upload_refused',
    });
    // The editor's thumbnail on the same path stays out of the viewer's reach to remove.
    await uploadObject(db(sEditor), { bucket: 'media', path }, webp(3), 'image/webp');
    await removeObject(db(sViewer), { bucket: 'media', path }).catch(() => undefined);
    expect(await readObject(db(sEditor), { bucket: 'media', path })).toEqual(webp(3));
  });

  it('another company: the project is not found and its views are untouched', async () => {
    const made = await createCameraView(db(sEditor), {
      projectId: pA,
      name: 'Kept',
      camera: ORBIT,
      thumbnail: null,
      appUserId: editor.appUserId,
    });
    if (!made.ok) throw new Error('save refused');
    const id = made.value.id;
    expect(await listCameraViews(db(sStranger), pA)).toEqual({
      ok: false,
      code: 'project_not_found',
    });
    expect(await deleteCameraView(db(sStranger), { projectId: pA, viewId: id })).toEqual({
      ok: false,
      code: 'project_not_found',
    });
    expect(await renameCameraView(db(sStranger), { projectId: pA, viewId: id, name: 'X' })).toEqual(
      {
        ok: false,
        code: 'project_not_found',
      },
    );
    // A thumbnail path in company A is refused to company B's editor.
    const path = `${tA}/${pA}/views/${id}/${randomUUID()}.webp`;
    await expect(
      uploadObject(db(sStranger), { bucket: 'media', path }, webp(4), 'image/webp'),
    ).rejects.toMatchObject({ code: 'upload_refused' });
    // Nor can B's editor remove A's thumbnail.
    await uploadObject(db(sEditor), { bucket: 'media', path }, webp(4), 'image/webp');
    await removeObject(db(sStranger), { bucket: 'media', path }).catch(() => undefined);
    expect(await readObject(db(sEditor), { bucket: 'media', path })).toEqual(webp(4));
    // B cannot insert a row into A's project either (RLS: tenant from the claim).
    const { error } = await db(sStranger)
      .from('camera_view')
      .insert({
        tenant_id: tA,
        project_id: pA,
        name: 'Planted',
        mode: 'orbit',
        position: [0, 0, 0],
        target: [1, 1, 1],
        up: [0, 0, 1],
        fov: 50,
      });
    expect(error?.code).toBe('42501');
  });

  it('a thumbnail path must be the row’s own views folder', async () => {
    const made = await createCameraView(db(sEditor), {
      projectId: pA,
      name: 'Pathed',
      camera: ORBIT,
      thumbnail: null,
      appUserId: editor.appUserId,
    });
    if (!made.ok) throw new Error('save refused');
    const { error } = await db(sEditor)
      .from('camera_view')
      .update({ thumb_path: `${tA}/${pA}/thumb/${randomUUID()}.webp` })
      .eq('id', made.value.id);
    expect(error?.code).toBe('23514');
  });
});
