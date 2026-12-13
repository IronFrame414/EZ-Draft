// EZD-1014 (CLAUDE.md rule 4; vault/build/assumptions/EZD-1014.md Settled "Which version and where the files go";
// storage_exports_model_insert, storage_exports_model_select): the 3D model files at
// exports/<tenant>/<project>/model/<version>/model.glb|usdz. Only an upload URL the server signs (the API gate header)
// for a member with Export who can see the project, for a saved version of that project, may write one; the same
// members read them. Another company's member, a member without Export and a listed member outside the project
// neither sign nor read; nobody writes with a plain upload.
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setPermissions } from '../../../test-harness/permissions/grant';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  signIn,
  type Session,
} from '../../../test-harness/rls/fixtures';
import type { Database } from '../db/database.types';
import { holdJobQueueSharedForFile } from '../../../test-harness/jobs/queue-lock';

// EZD-2095: this file makes job rows, so it holds the shared job-queue lock from before its first row to
// after its last cleanup (job-queue-lock-coverage.test.ts).
holdJobQueueSharedForFile();

const GLB = new Uint8Array([0x67, 0x6c, 0x54, 0x46]);

const exportsOf = (db: SupabaseClient) => (db as unknown as SupabaseClient<Database>).storage.from('exports');
const modelPath = (t: string, p: string, v: string, ext: 'glb' | 'usdz' = 'glb') => `${t}/${p}/model/${v}/model.${ext}`;

async function version(tenantId: string, projectId: string): Promise<string> {
  const r = await adminDb()
    .from('model_version')
    .insert({ tenant_id: tenantId, project_id: projectId, model_json: {}, schema_version: 1 })
    .select('id')
    .single();
  if (r.error) throw r.error;
  return (r.data as { id: string }).id;
}

describe('EZD-1014 model export files in storage', () => {
  let tA = '';
  let tB = '';
  let pA = '';
  let pOther = '';
  let pB = '';
  let vA = '';
  let vOther = '';
  let vB = '';
  let exporter: Session;
  let noExport: Session;
  let listedOut: Session;
  let outsider: Session;
  const stored: string[] = [];

  beforeAll(async () => {
    tA = await createTenant();
    [pA, pOther] = await createProjects(tA, 2);
    tB = await createTenant();
    [pB] = await createProjects(tB, 1);
    const me = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, me.membershipId, ['view_projects', 'export']);
    const mn = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, mn.membershipId, ['view_projects']);
    const ml = await createMember({ tenantId: tA, scope: 'listed', listed: [pOther] });
    await setPermissions(tA, ml.membershipId, ['view_projects', 'export']);
    const mb = await createMember({ tenantId: tB, scope: 'all' });
    await setPermissions(tB, mb.membershipId, ['view_projects', 'export']);
    exporter = await signIn(me.email);
    noExport = await signIn(mn.email);
    listedOut = await signIn(ml.email);
    outsider = await signIn(mb.email);
    vA = await version(tA, pA);
    vOther = await version(tA, pOther);
    vB = await version(tB, pB);
    for (const path of [modelPath(tA, pA, vA), modelPath(tB, pB, vB)]) {
      const up = await adminDb().storage.from('exports').upload(path, GLB, { contentType: 'model/gltf-binary' });
      if (up.error) throw up.error;
      stored.push(path);
    }
  });

  afterAll(async () => {
    await adminDb().storage.from('exports').remove(stored);
    await cleanup();
    await closeHarness();
  });

  it('signs an upload for a member with Export, through the server only', async () => {
    // model.glb of vA is stored already (above); its USDZ and a new version's GLB are not.
    const v2 = await version(tA, pA);
    for (const path of [modelPath(tA, pA, vA, 'usdz'), modelPath(tA, pA, v2, 'glb')]) {
      const signed = await exportsOf(exporter.serverDb).createSignedUploadUrl(path);
      expect(signed.error, path).toBeNull();
      expect(signed.data?.path).toBe(path);
    }
    expect((await exportsOf(exporter.browserDb).createSignedUploadUrl(modelPath(tA, pA, vA, 'usdz'))).error).not.toBeNull();
  });

  it("refuses another company's member, a member without Export and a listed member outside the project", async () => {
    const path = modelPath(tA, pA, vA, 'usdz');
    for (const s of [outsider, noExport, listedOut]) {
      expect((await exportsOf(s.serverDb).createSignedUploadUrl(path)).error).not.toBeNull();
    }
    // Company B's member in their own company but on company A's version, and company A's member on B's folder.
    expect((await exportsOf(outsider.serverDb).createSignedUploadUrl(modelPath(tB, pB, vA, 'usdz'))).error).not.toBeNull();
    expect((await exportsOf(exporter.serverDb).createSignedUploadUrl(modelPath(tB, pB, vB, 'usdz'))).error).not.toBeNull();
  });

  it('refuses a version of another project, another file name and an extra folder', async () => {
    for (const path of [
      modelPath(tA, pA, vOther, 'usdz'),
      `${tA}/${pA}/model/${vA}/model.obj`,
      `${tA}/${pA}/model/${vA}/x/model.usdz`,
      `${tA}/${pA}/model/${vA.toUpperCase()}/model.usdz`,
    ]) {
      expect((await exportsOf(exporter.serverDb).createSignedUploadUrl(path)).error, path).not.toBeNull();
    }
  });

  it('lets nobody write with a plain upload', async () => {
    const up = await exportsOf(exporter.serverDb).upload(modelPath(tA, pA, vA, 'usdz'), GLB, {
      contentType: 'model/vnd.usdz+zip',
    });
    expect(up.error).not.toBeNull();
    const over = await exportsOf(outsider.serverDb).upload(modelPath(tA, pA, vA), GLB, {
      contentType: 'model/gltf-binary',
      upsert: true,
    });
    expect(over.error).not.toBeNull();
  });

  it('opens the files to a member with Export on the project, and to no one else', async () => {
    const signed = await exportsOf(exporter.serverDb).createSignedUrl(modelPath(tA, pA, vA), 60);
    expect(signed.error).toBeNull();
    expect(signed.data?.signedUrl).toContain(`${vA}/model.glb`);
    for (const s of [outsider, noExport, listedOut]) {
      expect((await exportsOf(s.serverDb).createSignedUrl(modelPath(tA, pA, vA), 60)).data).toBeNull();
    }
    expect((await exportsOf(exporter.serverDb).createSignedUrl(modelPath(tB, pB, vB), 60)).data).toBeNull();
  });
});
