// EZD-132 T8-T17, T19 (vault/plans/EZD-132.md section 4): buckets, Storage policies, the source_file table and
// the server storage helpers on the local stack. Members sign in with EZD-006's fixtures and act through
// serverDb (gate header sent, as a server route does), so RLS and the Storage policies apply; anon is
// anonDb({ gate: true }). Objects are removed with the secret-key client, rows with cleanup(). Expected
// values: AC-EZD-132-1..5, section 1 Steps 1-2 and Decided rows, 03c source_file, Q-0232 (900 s links),
// Q-0269 (b) (cost files), docs/architecture.md Storage buckets and paths. X = randomBytes(7340155); only
// hashes and lengths are compared.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  adminDb,
  anonDb,
  claimsOf,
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
import {
  waitForResumableUploadOffset,
  waitForStorageClock,
  waitForStorageReady,
} from '../../../test-harness/storage/storage-state';
import { recordSignedAsks, signedLinkSpan, spanFitsAsk } from '../../../test-harness/storage/signed-links';
import { stepTimer } from '../../../test-harness/storage/step-timer';
import { SOURCE_FILE_KINDS, type SourceFileKind } from '../../lib/storage/source-file-kinds';
import { uploadFile, UploadError } from '../../lib/storage/upload';
import {
  completeSourceFileUpload,
  createSignedUpload,
  readObject,
  uploadObject,
  removeObject,
  signedDownloadUrl,
  SIGNED_DOWNLOAD_SECONDS,
  sourceFilePath,
  startSourceFileUpload,
  statObject,
  StorageError,
  type DbClient,
  type SourceFileView,
  type StartSourceFileInput,
} from './index';

const X_BYTES = 7340155;
const CHUNK = 6291456;
const TAIL = 1048699;
const PDF = 'application/pdf';
const RLS_REFUSED = 'new row violates row-level security policy';
const NOT_FOUND = 'Object not found';
const FIVE_BUCKETS = ['sources', 'renders', 'exports', 'media', 'jobs'];
const STORAGE_POLICIES = [
  'storage_sources_select',
  'storage_sources_insert',
  'storage_media_select',
  'storage_media_insert',
  'storage_media_delete',
  'storage_media_thumb_insert',
  'storage_media_field_photo_insert',
  'storage_exports_issued_select',
  'storage_exports_client_sheets_select',
  'storage_exports_own_job_select',
  'storage_media_view_thumb_insert',
  'storage_media_view_thumb_delete',
  'storage_renders_select',
  'storage_exports_model_insert',
  'storage_exports_model_select',
  'storage_renders_input_insert',
  'storage_renders_device_insert',
  'storage_exports_field_pack_select',
  'storage_exports_selections_select',
  'storage_renders_client_gallery_select',
  'storage_media_client_gallery_select',
  // EZD-1204: a client-pinned sheet's images, read by a member who can see the pin (the Client comments list).
  'storage_exports_client_sheet_comment_select',
];
// EZD-1411: the field pack PDFs of an issue, read by a member with View projects who can see the project.
const FIELD_PACK_POLICY = 'storage_exports_field_pack_select';
// EZD-1212: an approved client send's selections PDF, read by a member with Send to client who can see the project.
const SELECTIONS_POLICY = 'storage_exports_selections_select';
// EZD-1014: the 3D model files of one saved version, written through a server-signed upload and read back.
const MODEL_POLICIES = ['storage_exports_model_insert', 'storage_exports_model_select'];
// EZD-1101: the one renders policy, a select by project scope.
const RENDERS_POLICY = 'storage_renders_select';
// EZD-721: the select of the member's own export job folder (the header Export menu's downloads).
const OWN_EXPORT_POLICY = 'storage_exports_own_job_select';
// EZD-2032: the one policy for anon, a select the signed-out server signs a live client link's sheet images with.
const CLIENT_SHEETS_POLICY = 'storage_exports_client_sheets_select';
// EZD-1203: the two more anon selects the signed-out server signs a live client link's gallery renders and their before
// photos with.
const CLIENT_GALLERY_POLICIES: Record<string, string> = {
  storage_renders_client_gallery_select: 'renders',
  storage_media_client_gallery_select: 'media',
};

const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const db = (s: Session) => s.serverDb as unknown as DbClient;

async function caught(p: Promise<unknown>): Promise<unknown> {
  try {
    await p;
  } catch (e) {
    return e;
  }
  throw new Error('expected a rejection');
}

async function expectStorageCode(p: Promise<unknown>, code: string, label?: string) {
  const err = await caught(p);
  expect(err, label).toBeInstanceOf(StorageError);
  expect((err as StorageError).code, label).toBe(code);
}

describe('EZD-132 file storage', () => {
  const X = new Uint8Array(randomBytes(X_BYTES));
  const objects: Array<{ bucket: string; path: string }> = [];

  let tA = '';
  let tB = '';
  let pA = '';
  let pB = '';
  let a: Member;
  let l: Member;
  let f: Member;
  let b: Member;
  let sA: Session;
  let sL: Session;
  let sF: Session;
  let sB: Session;
  // T10's finished pdf; T11, T12, T14, T15 and T19 run after it.
  let t10: SourceFileView;

  const sourcesTarget = (path: string) => ({ bucket: 'sources' as const, path });

  const startInput = (
    who: Member,
    overrides: Partial<StartSourceFileInput> = {},
  ): StartSourceFileInput => ({
    projectId: pA,
    kind: 'pdf',
    originalName: 'plan.pdf',
    contentType: PDF,
    size: X_BYTES,
    uploadedBy: who.appUserId,
    ...overrides,
  });

  // start -> uploadFile (real fetch) -> complete, as one member.
  async function uploadSource(
    s: Session,
    who: Member,
    kind: SourceFileKind,
    bytes: Uint8Array<ArrayBuffer>,
  ): Promise<SourceFileView> {
    const { sourceFile, upload } = await startSourceFileUpload(
      db(s),
      startInput(who, { kind, size: bytes.length }),
    );
    objects.push({ bucket: 'sources', path: sourceFile.storagePath });
    await uploadFile(upload, new Blob([bytes]), { contentType: PDF });
    return completeSourceFileUpload(db(s), sourceFile.id);
  }

  // Section 4 preamble: fixture members hold no user_permission row, so a test sets one (T16, T19).
  async function setSwitch(member: Member, key: string, granted: boolean): Promise<void> {
    await harnessSql()`
      insert into public.user_permission (tenant_id, membership_id, permission_key, granted)
      values (${tA}::uuid, ${member.membershipId}::uuid, ${key}, ${granted})
      on conflict (membership_id, permission_key) do update set granted = excluded.granted`;
  }

  beforeAll(async () => {
    tA = await createTenant();
    tB = await createTenant();
    [pA] = await createProjects(tA, 1);
    [pB] = await createProjects(tB, 1);
    a = await createMember({ tenantId: tA, scope: 'all' });
    l = await createMember({ tenantId: tA, scope: 'listed', listed: [] });
    f = await createMember({ tenantId: tA, scope: 'all' });
    b = await createMember({ tenantId: tB, scope: 'all' });
    sA = await signIn(a.email);
    sL = await signIn(l.email);
    sF = await signIn(f.email);
    sB = await signIn(b.email);
    // EZD-2071 (AC-EZD-2071-2): the first Storage call of this file (T10) goes out only once the lane's Storage
    // answers its status call; a Storage that is not up fails here, by name, inside the hook's own limit.
    await waitForStorageReady({ withinMs: 5000 });
  });

  afterAll(async () => {
    try {
      const byBucket = new Map<string, string[]>();
      for (const o of objects) byBucket.set(o.bucket, [...(byBucket.get(o.bucket) ?? []), o.path]);
      for (const [bucket, paths] of byBucket) await adminDb().storage.from(bucket).remove(paths);
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  it('EZD-132 T8 five private buckets; policies on sources and media and issued exports only, none for update, and one for anon (client sheet images)', async () => {
    const buckets = await harnessSql()<{ id: string; public: boolean }[]>`
      select id, public from storage.buckets where id = any(${FIVE_BUCKETS}::text[])`;
    expect(buckets.map((r) => r.id).sort()).toEqual([...FIVE_BUCKETS].sort());
    for (const r of buckets) expect(r.public, r.id).toBe(false);

    const policies = await harnessSql()<
      {
        policyname: string;
        cmd: string;
        roles: string[];
        qual: string | null;
        with_check: string | null;
      }[]
    >`
      select policyname, cmd, roles::text[] as roles, qual, with_check
      from pg_policies where schemaname = 'storage' and tablename = 'objects'`;
    // EZD-224 (vault/plans/EZD-224.md section 3 Shared lists; L-024, dated 2026-11-11, newest migration
    // 20261110130000): six policies, storage_media_thumb_insert added. EZD-1402 (20261121210000): seven,
    // storage_media_field_photo_insert added. EZD-717 (20261126230000): eight, storage_exports_issued_select added, the
    // one exports policy: a select of an issued revision's export job folder only.
    const names = policies.map((p) => p.policyname);
    for (const name of STORAGE_POLICIES) expect(names).toContain(name);
    // EZD-2032 (20261128163212): nine, storage_exports_client_sheets_select added, the one policy for anon: a select
    // whose whole check is the exports bucket and client_sheet_object_readable (the server's gate header and a live
    // client link's own sheet images).
    // EZD-721 (20261201090000): ten, storage_exports_own_job_select added: a select of an export job folder that the
    // member started.
    // EZD-1006 (20261206170000): twelve, storage_media_view_thumb_insert and storage_media_view_thumb_delete added: a
    // saved 3D view's thumbnail under <tenant>/<project>/views/<view>/, written and removed through the server only.
    // EZD-1101 (20261206220000): thirteen, storage_renders_select added, the one renders policy: a select by project
    // scope (the render job writes with the secret key).
    // EZD-1106 (20261207160000): fourteen, storage_media_site_photo_insert added: the browser's JPEG of a site photo
    // under <tenant>/<project>/photo/, through a server-signed upload only, for the photo's starter with a render switch.
    // EZD-1014 (20261207180000): sixteen, storage_exports_model_insert and storage_exports_model_select added: the 3D
    // model files under exports/<tenant>/<project>/model/<version>/, signed by the server for a member with Export.
    // EZD-1109 (20261208100000): seventeen, storage_renders_input_insert added: a render's guide.png and mask.png under
    // renders/<tenant>/<project>/<render>/, signed by the server for the render's requester before it is queued.
    // EZD-1411 (20261208231100): eighteen, storage_exports_field_pack_select added: a select of an issued field
    // pack's PDF job folder for a member with View projects who can see the project.
    // EZD-1105 (20261209140000): nineteen, storage_renders_device_insert added: a device render's full.png under
    // renders/<tenant>/<project>/<render>/, signed by the server for the render's requester while it runs.
    // EZD-1212 (20261209170000): twenty, storage_exports_selections_select added: a select of a project's selections
    // PDFs under exports/<tenant>/<project>/selections/<send>.pdf for a member with Send to client who can see the
    // project.
    // EZD-1203 (20261209193311): twenty-two, storage_renders_client_gallery_select and
    // storage_media_client_gallery_select added, anon selects whose whole check is the bucket and
    // client_render_object_readable (the server's gate header and a live client link's gallery files).
    // EZD-1204 (20261209230000): twenty-three, storage_exports_client_sheet_comment_select added: a member's select of a
    // client send's sheet images when a client pinned a sheet of that send they can see (render_comment RLS).
    // EZD-1206 (20261210020000): twenty-six, storage_media_option_snapshot_insert (a member with Send to client uploads
    // option snapshots under media/<tenant>/<project>/option-snapshots/), storage_exports_option_snapshot_insert (the
    // copy into the member's own recent client send's folder) and storage_exports_client_option_snapshot_select (anon,
    // the server's gate header and a live client link's option snapshots) added.
    // EZD-1213 (20261210060000): twenty-eight, storage_renders_labelled_insert (a member with Send to client writes a
    // client-ready render's labelled image, renders/<tenant>/<project>/<render>/labelled.<ext>, through the server) and
    // storage_renders_link_select (anon, the server's gate header and a live render-only link's labelled image) added.
    // EZD-2117 (20261215150000): twenty-nine, storage_media_catalog_file_insert added: a catalog item's spec sheet (a
    // server-signed upload) and its thumbnail and texture (the server's own upload) under
    // media/<tenant>/tenant/catalog/items/<item>/, for a member with Edit catalog.
    // EZD-2164 (20261217150000): thirty, storage_media_catalog_file_scope added: a restrictive member select that
    // narrows that folder to the item row's own scope (a project item's files need the project in scope).
    // EZD-3131 (20261223120000): thirty-one, storage_media_selection_image_insert added: a selection's own image copy
    // under media/<tenant>/tenant/selections/<id>/ (Edit catalog) or media/<tenant>/<project>/selections/<id>/ (Edit
    // model, project in scope), written by the server only.
    // EZD-3135b (20261225120000): thirty-two, storage_media_client_surface_select added: an anon select whose whole
    // check is the media bucket and client_surface_image_readable (the server's gate header and a frozen surface image
    // of a live client link of the path's own company).
    // EZD-3137 (20261225210000): thirty-three, storage_renders_bundle_insert added: a bundle render's model.glb and
    // materials.json under renders/<tenant>/<project>/<render>/bundle/, through an upload the server signs for the
    // render's requester while it is unqueued (the guide and mask rules).
    expect(names).toHaveLength(33);
    for (const p of policies) {
      expect(['UPDATE', 'ALL'], p.policyname).not.toContain(p.cmd);
      const text = `${p.qual ?? ''} ${p.with_check ?? ''}`;
      const galleryBucket = CLIENT_GALLERY_POLICIES[p.policyname];
      if (galleryBucket !== undefined) {
        expect(p.cmd).toBe('SELECT');
        expect(p.roles).toEqual(['anon']);
        expect(p.with_check).toBeNull();
        expect(text).toContain(`bucket_id = '${galleryBucket}'`);
        expect(text).toContain('client_render_object_readable(bucket_id, name)');
        for (const word of ['renders', 'exports', 'jobs', 'sources', 'media'].filter((w) => w !== galleryBucket)) {
          expect(text, p.policyname).not.toContain(word);
        }
        continue;
      }
      if (p.policyname === 'storage_media_client_surface_select') {
        expect(p.cmd).toBe('SELECT');
        expect(p.roles).toEqual(['anon']);
        expect(p.with_check).toBeNull();
        expect(text).toContain("bucket_id = 'media'");
        expect(text).toContain('client_surface_image_readable(name)');
        for (const word of ['renders', 'exports', 'jobs', 'sources']) expect(text, p.policyname).not.toContain(word);
        continue;
      }
      if (p.policyname === 'storage_renders_link_select') {
        expect(p.cmd).toBe('SELECT');
        expect(p.roles).toEqual(['anon']);
        expect(p.with_check).toBeNull();
        expect(text).toContain("bucket_id = 'renders'");
        expect(text).toContain('render_link_object_readable(name)');
        for (const word of ['exports', 'jobs', 'sources', 'media']) expect(text, p.policyname).not.toContain(word);
        continue;
      }
      if (p.policyname === 'storage_exports_client_option_snapshot_select') {
        expect(p.cmd).toBe('SELECT');
        expect(p.roles).toEqual(['anon']);
        expect(p.with_check).toBeNull();
        expect(text).toContain("bucket_id = 'exports'");
        expect(text).toContain('client_option_snapshot_readable(name)');
        for (const word of ['renders', 'jobs', 'sources', 'media']) expect(text, p.policyname).not.toContain(word);
        continue;
      }
      if (p.policyname === 'storage_media_option_snapshot_insert') {
        expect(p.cmd).toBe('INSERT');
        expect(p.roles).toEqual(['authenticated']);
        expect(text).toContain("bucket_id = 'media'");
        expect(text).toContain('option_snapshot_upload_allowed(name)');
      }
      if (p.policyname === 'storage_exports_option_snapshot_insert') {
        expect(p.cmd).toBe('INSERT');
        expect(p.roles).toEqual(['authenticated']);
        expect(text).toContain("bucket_id = 'exports'");
        expect(text).toContain('option_snapshot_copy_allowed(name)');
      }
      if (p.policyname === CLIENT_SHEETS_POLICY) {
        expect(p.cmd).toBe('SELECT');
        expect(p.roles).toEqual(['anon']);
        expect(p.with_check).toBeNull();
        expect(text).toContain("bucket_id = 'exports'");
        expect(text).toContain('client_sheet_object_readable(name)');
        for (const word of ['renders', 'jobs', 'sources', 'media']) expect(text, p.policyname).not.toContain(word);
        continue;
      }
      const exportsPolicy =
        p.policyname === 'storage_exports_issued_select' ||
        p.policyname === OWN_EXPORT_POLICY ||
        p.policyname === FIELD_PACK_POLICY ||
        p.policyname === SELECTIONS_POLICY ||
        p.policyname === 'storage_exports_client_sheet_comment_select' ||
        p.policyname === 'storage_exports_option_snapshot_insert' ||
        MODEL_POLICIES.includes(p.policyname);
      // EZD-1109: the renders guide image and mask insert is a renders policy too (closed to the other buckets).
      const rendersPolicy =
        p.policyname === RENDERS_POLICY ||
        p.policyname === 'storage_renders_input_insert' ||
        p.policyname === 'storage_renders_device_insert' ||
        p.policyname === 'storage_renders_labelled_insert' ||
        p.policyname === 'storage_renders_bundle_insert';
      const closed = exportsPolicy
        ? ['renders', 'jobs']
        : rendersPolicy
          ? ['exports', 'jobs', 'sources', 'media']
          : ['renders', 'exports', 'jobs'];
      if (p.policyname === 'storage_renders_input_insert') {
        expect(p.cmd).toBe('INSERT');
        expect(p.roles).toEqual(['authenticated']);
        expect(text).toContain("bucket_id = 'renders'");
        expect(text).toContain('render_input_upload_allowed(name)');
      } else if (p.policyname === 'storage_renders_device_insert') {
        // EZD-1105: the device render's full.png, server-signed only.
        expect(p.cmd).toBe('INSERT');
        expect(p.roles).toEqual(['authenticated']);
        expect(text).toContain("bucket_id = 'renders'");
        expect(text).toContain('render_device_upload_allowed(name)');
      } else if (p.policyname === 'storage_renders_bundle_insert') {
        // EZD-3137: a bundle render's model.glb and materials.json, server-signed only.
        expect(p.cmd).toBe('INSERT');
        expect(p.roles).toEqual(['authenticated']);
        expect(text).toContain("bucket_id = 'renders'");
        expect(text).toContain('render_bundle_upload_allowed(name)');
      } else if (p.policyname === 'storage_renders_labelled_insert') {
        // EZD-1213: a client-ready render's labelled image, written through the server only.
        expect(p.cmd).toBe('INSERT');
        expect(p.roles).toEqual(['authenticated']);
        expect(text).toContain("bucket_id = 'renders'");
        expect(text).toContain('render_labelled_upload_allowed(name)');
      } else if (rendersPolicy) {
        expect(p.cmd).toBe('SELECT');
        expect(p.roles).toEqual(['authenticated']);
        expect(text).toContain("bucket_id = 'renders'");
      }
      if (p.policyname === OWN_EXPORT_POLICY) {
        expect(p.cmd).toBe('SELECT');
        expect(text).toContain('created_by');
        expect(text).toContain("'export'");
      }
      if (MODEL_POLICIES.includes(p.policyname)) {
        expect(p.roles).toEqual(['authenticated']);
        expect(text).toContain("bucket_id = 'exports'");
        expect(text).toContain('model_export_path_allowed(name)');
      }
      if (p.policyname === FIELD_PACK_POLICY) {
        expect(p.cmd).toBe('SELECT');
        expect(p.roles).toEqual(['authenticated']);
        expect(text).toContain("bucket_id = 'exports'");
        expect(text).toContain('field_pack_issue');
        expect(text).toContain('view_projects');
      }
      if (p.policyname === SELECTIONS_POLICY) {
        expect(p.cmd).toBe('SELECT');
        expect(p.roles).toEqual(['authenticated']);
        expect(text).toContain("bucket_id = 'exports'");
        expect(text).toContain("'selections'");
        expect(text).toContain('send_to_client');
      }
      if (p.policyname === 'storage_exports_issued_select') {
        expect(p.cmd).toBe('SELECT');
        expect(text).toContain('permit_revision');
      }
      for (const word of closed) expect(text, p.policyname).not.toContain(word);
      expect(p.roles, p.policyname).not.toContain('anon');
      expect(p.roles, p.policyname).not.toContain('public');
    }
  });

  describe('EZD-132 T9 source_file table', () => {
    describeTenantIsolation('source_file', {
      makeRow: (t, ctx) => {
        const id = randomUUID();
        const project = ctx.projectIds[0];
        return {
          id,
          tenant_id: t,
          project_id: project,
          kind: 'pdf',
          storage_path: sourceFilePath(t, project, id),
          original_name: 'a.pdf',
          content_type: PDF,
          size_bytes: 1,
          uploaded_by: ctx.member.appUserId,
        };
      },
    });

    it('EZD-132 T9 the kind check holds the source file kinds', async () => {
      const rows = await harnessSql()<{ def: string }[]>`
        select pg_get_constraintdef(oid) as def from pg_constraint
        where conrelid = 'public.source_file'::regclass and contype = 'c'`;
      const kindCheck = rows.map((r) => r.def).find((d) => /\bkind\b/.test(d));
      expect(kindCheck).toBeDefined();
      const values = [...(kindCheck ?? '').matchAll(/'([a-z_]+)'::text/g)].map((m) => m[1]);
      expect(values).toEqual([...SOURCE_FILE_KINDS]);
    });
  });

  it('EZD-132 T10 done when: an uploaded file is byte-identical on download', async () => {
    const { sourceFile, upload } = await startSourceFileUpload(
      db(sA),
      startInput(a, { originalName: 'plan.pdf', size: X_BYTES }),
    );
    objects.push({ bucket: 'sources', path: sourceFile.storagePath });
    expect(upload.url).toBe(
      `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/upload/resumable/sign`,
    );
    await uploadFile(upload, new Blob([X]), { contentType: PDF });
    t10 = await completeSourceFileUpload(db(sA), sourceFile.id);

    expect(t10.storagePath).toBe(`${tA}/${pA}/${sourceFile.id}`);
    expect(t10.uploadedBy).toBe(a.appUserId);
    expect(t10.sizeBytes).toBe(X_BYTES);
    expect(t10.uploadedAt).not.toBeNull();

    const url = await signedDownloadUrl(db(sA), sourcesTarget(t10.storagePath));
    const res = await fetch(url);
    expect(res.status).toBe(200);
    expect(sha(new Uint8Array(await res.arrayBuffer()))).toBe(sha(X));
  });

  it('EZD-132 T11 done when: another tenant, an unlisted member and anon cannot read the file', async () => {
    const path = t10.storagePath;
    const target = sourcesTarget(path);
    for (const [label, s] of [
      ['tenant B', sB],
      ['listed without pA', sL],
    ] as const) {
      const bucket = s.serverDb.storage.from('sources');
      const listed = await bucket.list(`${tA}/${pA}`);
      expect(listed.data, label).toEqual([]);
      const dl = await bucket.download(path);
      expect(dl.error?.message, label).toBe(NOT_FOUND);
      const su = await bucket.createSignedUrl(path, SIGNED_DOWNLOAD_SECONDS);
      expect(su.error?.message, label).toBe(NOT_FOUND);
      await expectStorageCode(signedDownloadUrl(db(s), target), 'object_not_found', label);
      expect(await readObject(db(s), target), label).toBeNull();
      expect(await statObject(db(s), target), label).toBeNull();
      const lb = await s.serverDb.storage.listBuckets();
      expect(lb.data, label).toEqual([]);
      const rows = await s.serverDb.from('source_file').select('id').eq('id', t10.id);
      expect(rows.data, label).toEqual([]);
    }

    const anon = anonDb({ gate: true }).storage;
    expect((await anon.from('sources').list(`${tA}/${pA}`)).data).toEqual([]);
    expect((await anon.from('sources').download(path)).error?.message).toBe(NOT_FOUND);
    expect((await anon.listBuckets()).data).toEqual([]);
  });

  it('EZD-132 T12 done when: a download link stops working after its lifetime', async () => {
    const target = sourcesTarget(t10.storagePath);
    // EZD-2202: the seconds asked for are recorded at the storage-js call; the token's exp - iat can be one more
    // when the Storage service's two clock reads straddle a second (test-harness/storage/signed-links.ts).
    const rec = recordSignedAsks(db(sA));
    let defaultUrl: string;
    try {
      defaultUrl = await signedDownloadUrl(db(sA), target);
    } finally {
      rec.restore();
    }
    expect(rec.asked).toEqual([900]);
    expect(spanFitsAsk(signedLinkSpan(defaultUrl), 900)).toBe(true);

    const shortUrl = await signedDownloadUrl(db(sA), target, { expiresIn: 2 });
    const shortClaims = claimsOf(new URL(shortUrl).searchParams.get('token') ?? '');
    const now = await fetch(shortUrl);
    expect(now.status).toBe(200);
    await now.arrayBuffer();
    // EZD-2071 (AC-EZD-2071-2): no fixed 3.5 s sleep. The link is asked for again once Storage's own clock has
    // reached the link's `exp`, however long the lane takes to get there; the test's 15 s limit is unchanged.
    await waitForStorageClock(Number(shortClaims.exp), { withinMs: 10_000 });
    const later = await fetch(shortUrl);
    expect(later.status).toBe(400);
    expect(await later.text()).toContain('InvalidJWT');
  }, 15_000);

  it('EZD-132 T13 an interrupted real upload resumes from the stored offset', async ({ onTestFailed }) => {
    // EZD-2208 (AC-EZD-2208-1): each step is timed, and a failure (the 15 s limit included) prints the steps with
    // their milliseconds and the step still running, so a timeout on a busy lane names the step that held it.
    const steps = stepTimer();
    onTestFailed(() => {
      console.error(`EZD-2208 T13 failed; its steps: ${steps.report()}`);
    });
    const { sourceFile, upload } = await steps.step('start', () =>
      startSourceFileUpload(db(sA), startInput(a)),
    );
    objects.push({ bucket: 'sources', path: sourceFile.storagePath });

    let patches = 0;
    const failing = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const method = (
        init?.method ?? (input instanceof Request ? input.method : 'GET')
      ).toUpperCase();
      if (method === 'PATCH' && ++patches === 2) throw new TypeError('fetch failed');
      return steps.step(`interrupted upload ${method}`, () => fetch(input, init));
    }) as typeof fetch;
    const err = await steps.step('interrupted upload', () =>
      caught(
        uploadFile(upload, new Blob([X]), {
          contentType: PDF,
          retryDelaysMs: [],
          fetchImpl: failing,
        }),
      ),
    );
    expect(err).toBeInstanceOf(UploadError);
    const e = err as UploadError;
    expect(e.code).toBe('upload_interrupted');
    expect(e.offset).toBe(CHUNK);
    expect(e.resumeUrl).not.toBeNull();

    // EZD-2071 (AC-EZD-2071-2): the resume starts once Storage itself holds the upload at the stored offset and
    // answers for it, and it runs with no retry. Before, uploadFile's own retries (fixed waits of 0, 1, 3 and 5 s)
    // took a refused HEAD or PATCH here; they could not pass the two-call check below, only use up the 15 s limit.
    await steps.step('wait for stored offset', () =>
      waitForResumableUploadOffset(e.resumeUrl ?? '', upload.token, CHUNK, { withinMs: 5000 }),
    );

    const calls: Array<{ method: string; bytes: number; offset: string | null }> = [];
    const recording = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = new Request(input, init);
      const bytes = (await req.clone().arrayBuffer()).byteLength;
      const res = await steps.step(`resume ${req.method.toUpperCase()}`, () => fetch(req));
      calls.push({
        method: req.method.toUpperCase(),
        bytes,
        offset: res.headers.get('upload-offset'),
      });
      return res;
    }) as typeof fetch;
    await steps.step('resume', () =>
      uploadFile(upload, new Blob([X]), {
        contentType: PDF,
        resumeUrl: e.resumeUrl ?? undefined,
        retryDelaysMs: [],
        fetchImpl: recording,
      }),
    );
    expect(calls.map((c) => c.method)).toEqual(['HEAD', 'PATCH']);
    expect(calls[0].offset).toBe(String(CHUNK));
    expect(calls[1].bytes).toBe(TAIL);

    const back = await steps.step('read back', () =>
      readObject(db(sA), sourcesTarget(sourceFile.storagePath)),
    );
    expect(back).not.toBeNull();
    expect(sha(back ?? new Uint8Array())).toBe(sha(X));
  });

  it('EZD-132 T14 originals cannot be replaced, moved, removed or re-pointed', async () => {
    const path = t10.storagePath;
    const y = new Uint8Array(randomBytes(100));
    const bucket = sA.serverDb.storage.from('sources');

    expect((await bucket.createSignedUploadUrl(path)).error?.message).toBe(RLS_REFUSED);
    expect((await bucket.upload(path, y, { upsert: true, contentType: PDF })).error?.message).toBe(
      RLS_REFUSED,
    );
    expect((await bucket.update(path, y, { contentType: PDF })).error?.message).toBe(RLS_REFUSED);
    expect((await bucket.move(path, `${tA}/${pA}/${randomUUID()}`)).error).not.toBeNull();
    expect((await bucket.remove([path])).data).toEqual([]);
    const back = await readObject(db(sA), sourcesTarget(path));
    expect(sha(back ?? new Uint8Array())).toBe(sha(X));

    const table = () => sA.serverDb.from('source_file');
    const repoint = await table()
      .update({ storage_path: `${tA}/${pA}/${randomUUID()}` })
      .eq('id', t10.id);
    expect(repoint.error?.code).toBe('P0001');
    expect(repoint.error?.message).toBe('source_file_original_refused');
    const again = await table().update({ uploaded_at: new Date().toISOString() }).eq('id', t10.id);
    expect(again.error?.code).toBe('P0001');
    expect(again.error?.message).toBe('source_file_original_refused');
    const calib = await table()
      .update({ scale_calibration: { a: 1 } })
      .eq('id', t10.id);
    expect(calib.error).toBeNull();
    const del = await table().delete().eq('id', t10.id);
    expect(del.error?.code).toBe('42501');

    const noRow = await bucket.createSignedUploadUrl(`${tA}/${pA}/${randomUUID()}`);
    expect(noRow.error?.message).toBe(RLS_REFUSED);
  });

  it('EZD-132 T15 start and complete checks', async () => {
    await expectStorageCode(
      startSourceFileUpload(db(sA), startInput(a, { size: 0 })),
      'invalid_input',
      'size 0',
    );
    await expectStorageCode(
      startSourceFileUpload(db(sA), startInput(a, { kind: 'zip' as unknown as SourceFileKind })),
      'invalid_input',
      'kind zip',
    );
    await expectStorageCode(
      startSourceFileUpload(db(sA), startInput(a, { contentType: 'Bad Type' })),
      'invalid_input',
      'Bad Type',
    );
    await expectStorageCode(
      startSourceFileUpload(db(sA), startInput(a, { originalName: 'a'.repeat(256) })),
      'invalid_input',
      '256 code points',
    );
    await expectStorageCode(
      startSourceFileUpload(db(sA), startInput(a, { projectId: 'x' })),
      'invalid_input',
      'projectId x',
    );
    await expectStorageCode(
      startSourceFileUpload(db(sA), startInput(a, { projectId: pB })),
      'project_not_found',
      "tenant B's project",
    );
    await expectStorageCode(
      startSourceFileUpload(db(sL), startInput(l, { projectId: pA })),
      'project_not_found',
      'listed member without pA',
    );

    const early = await startSourceFileUpload(db(sA), startInput(a));
    objects.push({ bucket: 'sources', path: early.sourceFile.storagePath });
    await expectStorageCode(
      completeSourceFileUpload(db(sA), early.sourceFile.id),
      'upload_missing',
    );

    const short = await startSourceFileUpload(db(sA), startInput(a, { size: 11 }));
    objects.push({ bucket: 'sources', path: short.sourceFile.storagePath });
    await uploadFile(short.upload, new Blob([new Uint8Array(randomBytes(10))]), {
      contentType: PDF,
    });
    await expectStorageCode(
      completeSourceFileUpload(db(sA), short.sourceFile.id),
      'upload_size_mismatch',
    );

    const first = await completeSourceFileUpload(db(sA), t10.id);
    const second = await completeSourceFileUpload(db(sA), t10.id);
    expect(first.uploadedAt).toBe(t10.uploadedAt);
    expect(second.uploadedAt).toBe(t10.uploadedAt);
  });

  it('EZD-132 T16 media logo: written only with Company settings, read in the company', async () => {
    const target = { bucket: 'media' as const, path: `${tA}/tenant/logo/${randomUUID()}.png` };
    objects.push(target);
    const bytes = new Uint8Array(randomBytes(50));

    // (1) L without the switch cannot sign the logo path.
    await expectStorageCode(
      uploadObject(db(sL), target, bytes, 'image/png'),
      'upload_refused',
      '(1)',
    );

    // (2) With settings_company, L uploads the logo.
    await setSwitch(l, 'settings_company', true);
    await uploadObject(db(sL), target, bytes, 'image/png');

    // (3) Readable by L and by A (no switch); not by tenant B.
    const readL = await readObject(db(sL), target);
    expect(sha(readL ?? new Uint8Array())).toBe(sha(bytes));
    expect(await statObject(db(sL), target)).toEqual({ size: 50 });
    const readA = await readObject(db(sA), target);
    expect(sha(readA ?? new Uint8Array())).toBe(sha(bytes));
    expect(await readObject(db(sB), target)).toBeNull();

    // (4) A is not the uploader: nothing removed.
    await removeObject(db(sA), target);
    expect(await statObject(db(sL), target), '(4)').toEqual({ size: 50 });

    // (5) L without the switch: nothing removed.
    await setSwitch(l, 'settings_company', false);
    await removeObject(db(sL), target);
    expect(await statObject(db(sL), target), '(5)').toEqual({ size: 50 });

    // (6) L with the switch removes it.
    await setSwitch(l, 'settings_company', true);
    await removeObject(db(sL), target);
    expect(await readObject(db(sL), target), '(6)').toBeNull();

    // (7) Only the logo folder takes uploads, and never sources' tenant folder.
    await expectStorageCode(
      uploadObject(
        db(sL),
        { bucket: 'media', path: `${tA}/tenant/${randomUUID()}.png` },
        bytes,
        'image/png',
      ),
      'upload_refused',
      '(7) tenant folder',
    );
    await expectStorageCode(
      uploadObject(
        db(sL),
        { bucket: 'media', path: `${tA}/tenant/logo/sub/${randomUUID()}.png` },
        bytes,
        'image/png',
      ),
      'upload_refused',
      '(7) logo subfolder',
    );
    await setSwitch(a, 'settings_company', true);
    await expectStorageCode(
      uploadObject(
        db(sA),
        { bucket: 'media', path: `${tA}/${pA}/${randomUUID()}.png` },
        bytes,
        'image/png',
      ),
      'upload_refused',
      '(7) project folder',
    );
    await expectStorageCode(
      createSignedUpload(db(sL), { bucket: 'sources', path: `${tA}/tenant/${randomUUID()}` }),
      'upload_refused',
      '(7) sources tenant folder',
    );
  });

  it('EZD-132 T17 renders, exports and jobs take no member upload', async () => {
    for (const bucket of ['renders', 'exports', 'jobs'] as const) {
      await expectStorageCode(
        createSignedUpload(db(sA), { bucket, path: `${tA}/${pA}/${randomUUID()}` }),
        'upload_refused',
        bucket,
      );
    }
  });

  it('EZD-132 T19 cost files only for members with See company costs', async () => {
    await setSwitch(a, 'see_company_costs', true);
    await setSwitch(f, 'see_company_costs', false);
    const supplierBytes = new Uint8Array(randomBytes(100));
    const orderBytes = new Uint8Array(randomBytes(100));
    const supplier = await uploadSource(sA, a, 'supplier_pdf', supplierBytes);
    const order = await uploadSource(sA, a, 'order_report', orderBytes);
    const cost = [
      { file: supplier, bytes: supplierBytes },
      { file: order, bytes: orderBytes },
    ];

    for (const { file, bytes } of cost) {
      const read = await readObject(db(sA), sourcesTarget(file.storagePath));
      expect(sha(read ?? new Uint8Array()), file.kind).toBe(sha(bytes));
    }

    for (const { file } of cost) {
      const target = sourcesTarget(file.storagePath);
      expect(await readObject(db(sF), target), file.kind).toBeNull();
      expect(await statObject(db(sF), target), file.kind).toBeNull();
      await expectStorageCode(signedDownloadUrl(db(sF), target), 'object_not_found', file.kind);
    }
    const listed = await sF.serverDb.storage.from('sources').list(`${tA}/${pA}`);
    const names = (listed.data ?? []).map((o) => o.name);
    expect(names).toContain(t10.id);
    expect(names).not.toContain(supplier.id);
    expect(names).not.toContain(order.id);
    for (const kind of ['supplier_pdf', 'order_report'] as const) {
      await expectStorageCode(
        startSourceFileUpload(db(sF), startInput(f, { kind, size: 100 })),
        'permission_denied',
        kind,
      );
    }

    // Controls for F: an ordinary file reads and starts.
    const pdf = await readObject(db(sF), sourcesTarget(t10.storagePath));
    expect(sha(pdf ?? new Uint8Array())).toBe(sha(X));
    const started = await startSourceFileUpload(db(sF), startInput(f, { kind: 'pdf' }));
    objects.push({ bucket: 'sources', path: started.sourceFile.storagePath });
    expect(started.sourceFile.kind).toBe('pdf');

    // The switch applies without a new sign-in.
    await setSwitch(f, 'see_company_costs', true);
    const after = await readObject(db(sF), sourcesTarget(supplier.storagePath));
    expect(sha(after ?? new Uint8Array())).toBe(sha(supplierBytes));

    // (S2) A pending row is signed only by its uploader, even for an all-scope member with the switch.
    const pending = await startSourceFileUpload(db(sA), startInput(a, { kind: 'pdf', size: 100 }));
    objects.push({ bucket: 'sources', path: pending.sourceFile.storagePath });
    const pendingTarget = sourcesTarget(pending.sourceFile.storagePath);
    await expectStorageCode(createSignedUpload(db(sF), pendingTarget), 'upload_refused', 'F signs');
    const own = await createSignedUpload(db(sA), pendingTarget);
    expect(own.token.length).toBeGreaterThan(0);
  });
});
