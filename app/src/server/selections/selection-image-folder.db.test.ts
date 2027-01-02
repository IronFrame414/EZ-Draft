// EZD-2232 AC-EZD-2232-1, -2, -3 (security audit 2027-01-02 N7, vault/plans/audit-security-2027-01-02.md; CLAUDE.md
// rules 4 and 5; vault/build/assumptions/EZD-2232.md). Against the local stack, under real sessions:
//   - a selection's imagePath is taken only in the row's own folder, <tenant>/<project>/selections/<id>/ for a project
//     row and <tenant>/tenant/selections/<id>/ for a company row: a path of another project of the same company, of
//     another selection, of another company, or one folder deeper is refused by the server (invalid_input) and by the
//     table itself (23514), also for a member limited to listed projects writing the table directly;
//   - the signed-out client page neither answers nor signs a frozen image path outside the frozen selection's own
//     folder of the send's project, in a send written before this check (the frozen list is written here by hand);
//   - every path the app writes still saves and, once frozen in a send, still signs for the client: an uploaded photo,
//     a supplier link's image (the recorded product page from a loopback server and the stub model reply, so nothing
//     live is called), a tile, a slab, Save to company catalog and choosing a company selection.
// Expected values: the folders named in the ticket and the audit, never a run of the code.
import { randomInt, randomUUID } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { SupabaseClient } from '@supabase/supabase-js';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeAiTestContext } from '../../../test-harness/ai/context';
import { holdJobQueueSharedForFile } from '../../../test-harness/jobs/queue-lock';
import { setPermissions } from '../../../test-harness/permissions/grant';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  harnessSql,
  signIn,
  type Session,
} from '../../../test-harness/rls/fixtures';
import { GET } from '../../app/api/c/[token]/surfaces/route';
import type { ClientSurface } from '../../components/client/client-page-model';
import { productImageInputOf } from '../../editor/inspector/product-image-form';
import { EMPTY_STONE_SLAB_FORM, stoneSlabInputOf } from '../../editor/inspector/stone-slab-form';
import { EMPTY_TILE_PLANK_FORM, tilePlankInputOf } from '../../editor/inspector/tile-plank-form';
import type { MaterialSelection, SelectionInput } from '../../lib/selections/kinds';
import { PRODUCT_IMAGE_PATH, PRODUCT_PAGE_HTML, PRODUCT_PAGE_PATH } from '../ai/test-harness/recordings/product-page';
import { createSessionClient } from '../auth/supabase-server';
import type { Database } from '../db/database.types';
import { catalogReadPagePurpose } from '../jobs/ai-purposes/catalog-read';
import { newClientToken } from '../sends/token';
import { StorageError, signedDownloadUrl } from '../storage/objects';
import {
  chooseCompanySelection,
  saveToCompanyCatalog,
  updateCompanySelection,
} from './company-selections';
import { createSelection, updateSelection } from './material-selections';
import { saveProductImage } from './product-images';

// This file makes job rows (the recorded link read), so it holds the shared job-queue lock (EZD-2095).
holdJobQueueSharedForFile();

const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;
const address = () => `198.19.${randomInt(0, 256)}.${randomInt(1, 255)}`;

const signedOut = () =>
  createSessionClient({ getAll: () => [], set: () => {}, isHttps: () => false }) as unknown as SupabaseClient<Database>;

async function signCode(path: string): Promise<string> {
  try {
    await signedDownloadUrl(signedOut(), { bucket: 'media', path });
    return 'signed';
  } catch (e) {
    return e instanceof StorageError ? e.code : 'other';
  }
}

async function clientSurfaces(token: string): Promise<ClientSurface[]> {
  const res = await GET(
    new Request(`http://localhost:3000/api/c/${token}/surfaces`, { headers: { 'x-forwarded-for': address() } }),
    { params: Promise.resolve({ token }) },
  );
  expect(res.status).toBe(200);
  return ((await res.json()) as { surfaces: ClientSurface[] }).surfaces;
}

const imageOf = (s: MaterialSelection): string | null => (s.kind === 'color' ? null : s.data.imagePath);

const product = (imagePath: string | null): SelectionInput => ({
  kind: 'product_image',
  name: 'Range hood',
  data: { imagePath, width: 30, height: 18, productName: null, link: null },
});

describe('EZD-2232 a selection picture comes from its own folder', () => {
  let server: http.Server;
  let pageUrl = '';
  let tA = '';
  let tB = '';
  let pA = '';
  let pA2 = '';
  let pB = '';
  let sA: Session;
  let sListed: Session;
  let a: Awaited<ReturnType<typeof createMember>>;
  let photo: Uint8Array;
  // Files of other folders a member might name: project A2's site photo, another selection's image in project A,
  // company B's selection image. Real files, so a refusal is never just "no such object".
  let otherProjectFile = '';
  let otherSelectionFile = '';
  let otherCompanyFile = '';
  let ownRowId = '';
  const uploaded: string[] = [];

  async function upload(path: string) {
    const up = await adminDb().storage.from('media').upload(path, photo, { contentType: 'image/png', upsert: true });
    if (up.error) throw new Error(`upload failed: ${up.error.message}`);
    uploaded.push(path);
  }

  // A live client send of project A whose frozen list is written as given (an old send is not re-frozen).
  async function send(surfaces: unknown[]): Promise<string> {
    const sql = harnessSql();
    const [v] = await sql<{ id: string }[]>`
      insert into public.model_version (project_id, tenant_id, model_json, schema_version)
      values (${pA}::uuid, ${tA}::uuid, '{"objects":[]}'::jsonb, 1) returning id`;
    const token = newClientToken();
    await sql`
      insert into public.sent_package (tenant_id, project_id, model_version_id, kind, recipients, token_hash,
        expires_at, shared)
      values (${tA}::uuid, ${pA}::uuid, ${v!.id}::uuid, 'client', '["rosa@example.test"]'::jsonb, ${token.hash},
        now() + interval '7 days', ${sql.json({ surfaces } as never)})`;
    return token.token;
  }

  const surface = (selectionId: string, name: string, thumbPath: string | null) => ({
    objectId: randomUUID(),
    slotKey: 'fronts',
    room: 'Kitchen',
    label: 'Cabinet, Fronts',
    selectionId,
    name,
    kind: 'product_image',
    swatch: null,
    thumbPath,
  });

  beforeAll(async () => {
    photo = new Uint8Array(
      await sharp({ create: { width: 64, height: 64, channels: 3, background: { r: 180, g: 140, b: 90 } } })
        .png()
        .toBuffer(),
    );
    const png = await sharp({ create: { width: 600, height: 400, channels: 3, background: '#808080' } })
      .png()
      .toBuffer();
    server = http.createServer((req, res) => {
      if (req.url === PRODUCT_PAGE_PATH) {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end(PRODUCT_PAGE_HTML);
      } else if (req.url === PRODUCT_IMAGE_PATH) {
        res.writeHead(200, { 'content-type': 'image/png' });
        res.end(png);
      } else {
        res.writeHead(404);
        res.end();
      }
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    pageUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}${PRODUCT_PAGE_PATH}`;

    tA = await createTenant();
    tB = await createTenant();
    [pA, pA2] = (await createProjects(tA, 2)) as [string, string];
    [pB] = (await createProjects(tB, 1)) as [string];
    a = await createMember({ tenantId: tA, scope: 'all' });
    const listed = await createMember({ tenantId: tA, scope: 'listed', listed: [pA] });
    await setPermissions(tA, a.membershipId, ['view_projects', 'edit_model', 'edit_catalog']);
    await setPermissions(tA, listed.membershipId, ['view_projects', 'edit_model']);
    sA = await signIn(a.email);
    sListed = await signIn(listed.email);

    otherProjectFile = `${tA}/${pA2}/site-photos/${randomUUID()}.png`;
    otherSelectionFile = `${tA}/${pA}/selections/${randomUUID()}/${randomUUID()}.png`;
    otherCompanyFile = `${tB}/${pB}/selections/${randomUUID()}/${randomUUID()}.png`;
    for (const p of [otherProjectFile, otherSelectionFile, otherCompanyFile]) await upload(p);

    // The listed member's own selection in project A, with no picture yet.
    const made = await createSelection(db(sListed), { projectId: pA, selection: product(null) });
    if (!made.ok) throw new Error(`seed refused: ${made.code}`);
    ownRowId = made.value.id;
  }, 60000);

  afterAll(async () => {
    try {
      await new Promise<void>((done) => server.close(() => done()));
      const { data } = await adminDb().from('material_selection').select('data').in('tenant_id', [tA, tB]);
      const paths = (data ?? [])
        .map((r) => (r.data as { imagePath?: string | null }).imagePath)
        .filter((p): p is string => typeof p === 'string');
      const all = [...new Set([...paths, ...uploaded])];
      if (all.length > 0) await adminDb().storage.from('media').remove(all);
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  it('AC-EZD-2232-1 the server refuses a path outside the row own folder; the own folder is taken', async () => {
    const s = db(sListed);
    const deeper = `${tA}/${pA}/selections/${ownRowId}/nested/${randomUUID()}.png`;
    for (const path of [otherProjectFile, otherSelectionFile, otherCompanyFile, deeper]) {
      expect(
        await updateSelection(s, { projectId: pA, selectionId: ownRowId, selection: product(path) }),
        path,
      ).toEqual({ ok: false, code: 'invalid_input' });
    }
    // A new row with no id yet has no folder: it may not name a path.
    expect(await createSelection(s, { projectId: pA, selection: product(otherSelectionFile) })).toEqual({
      ok: false,
      code: 'invalid_input',
    });
    // A new row with its id: another project's folder is refused, its own is taken.
    const id = randomUUID();
    expect(
      await createSelection(s, {
        projectId: pA,
        id,
        selection: product(`${tA}/${pA2}/selections/${id}/${randomUUID()}.png`),
      }),
    ).toEqual({ ok: false, code: 'invalid_input' });
    const own = `${tA}/${pA}/selections/${id}/${randomUUID()}.png`;
    const ok = await createSelection(s, { projectId: pA, id, selection: product(own) });
    if (!ok.ok) throw new Error(`own folder refused: ${ok.code}`);
    expect(imageOf(ok.value)).toBe(own);
    const [row] = await harnessSql()<{ data: { imagePath: string | null } }[]>`
      select data from public.material_selection where id = ${ownRowId}::uuid`;
    expect(row!.data.imagePath).toBeNull();
  });

  it('AC-EZD-2232-1 the table refuses a path outside the row own folder, whoever writes it', async () => {
    const s = db(sListed);
    const data = (imagePath: string) => ({ imagePath, width: 30, height: 18, productName: null, link: null });
    // The listed member writes the table directly: another project's file, another selection's, another company's.
    for (const path of [otherProjectFile, otherSelectionFile, otherCompanyFile]) {
      const up = await s.from('material_selection').update({ data: data(path) }).eq('id', ownRowId).select('id');
      expect(up.error?.code, path).toBe('23514');
      const id = randomUUID();
      const ins = await s.from('material_selection').insert({
        id,
        tenant_id: tA,
        project_id: pA,
        kind: 'product_image',
        name: 'Borrowed',
        data: data(path),
      });
      expect(ins.error?.code, path).toBe('23514');
    }
    const sql = harnessSql();
    // Even the table owner: a project row naming its id under another project, and a company row naming a
    // project folder.
    const id = randomUUID();
    await expect(sql`
      insert into public.material_selection (id, tenant_id, project_id, kind, name, data)
      values (${id}::uuid, ${tA}::uuid, ${pA}::uuid, 'product_image', 'Bad',
        ${sql.json(data(`${tA}/${pA2}/selections/${id}/a.png`))})`).rejects.toMatchObject({ code: '23514' });
    await expect(sql`
      insert into public.material_selection (id, tenant_id, project_id, kind, name, data)
      values (${id}::uuid, ${tA}::uuid, null, 'product_image', 'Bad',
        ${sql.json(data(`${tA}/${pA}/selections/${id}/a.png`))})`).rejects.toMatchObject({ code: '23514' });
    // The company folder of the row's own id is a company row's folder.
    await sql`
      insert into public.material_selection (id, tenant_id, project_id, kind, name, data)
      values (${id}::uuid, ${tA}::uuid, null, 'product_image', 'Fine',
        ${sql.json(data(`${tA}/tenant/selections/${id}/a.png`))})`;
    // A company row's update through the server is held to the same folder.
    expect(
      await updateCompanySelection(db(sA), { selectionId: id, selection: product(otherSelectionFile) }),
    ).toEqual({ ok: false, code: 'invalid_input' });
    await sql`delete from public.material_selection where id = ${id}::uuid`;
  });

  it('AC-EZD-2232-2 an old send naming a path outside the frozen selection folder is neither answered nor signed', async () => {
    // The frozen id is a real selection of project A; each path is a real file outside that selection's folder.
    const token = await send([
      surface(ownRowId, 'Other project photo', otherProjectFile),
      surface(ownRowId, 'Other selection image', otherSelectionFile),
      surface(ownRowId, 'Other company image', otherCompanyFile),
      surface(randomUUID().replace(/-/g, ''), 'Bad id', otherSelectionFile),
    ]);
    const got = await clientSurfaces(token);
    expect(got.map((x) => x.name)).toEqual([
      'Other project photo',
      'Other selection image',
      'Other company image',
      'Bad id',
    ]);
    expect(got.map((x) => x.thumb)).toEqual([null, null, null, null]);
    // The send is live and names each path exactly, yet the signed-out server may not sign any of them.
    for (const p of [otherProjectFile, otherSelectionFile, otherCompanyFile]) {
      expect(await signCode(p), p).not.toBe('signed');
    }
  });

  it('AC-EZD-2232-3 every path the app writes still saves and, frozen in a send, still signs for the client', async () => {
    const s = db(sA);
    const made: MaterialSelection[] = [];
    // An uploaded photo.
    const photoRow = await saveProductImage(s, {
      projectId: pA,
      selectionId: null,
      selection: productImageInputOf({
        productName: 'Oak leaf wallpaper',
        width: "2'",
        height: '24"',
        link: 'https://example.test/oak-leaf',
      })!,
      bytes: photo,
    });
    if (!photoRow.ok) throw new Error(`upload refused: ${photoRow.code}`);
    made.push(photoRow.value);
    // A supplier link's image: the recorded read, run as the job runs it.
    const [job] = await harnessSql()<{ id: string; created_at: string }[]>`
      insert into public.job (tenant_id, project_id, kind, payload, status, max_attempts, created_by)
      values (${tA}::uuid, ${pA}::uuid, 'ai_read', '{}'::jsonb, 'done', 3, ${a.appUserId}::uuid)
      returning id, created_at::text`;
    const ctx = makeAiTestContext({
      job: {
        id: job!.id,
        tenant_id: tA,
        project_id: pA,
        created_by: a.appUserId,
        created_at: new Date(job!.created_at).toISOString(),
      },
    });
    const { readId } = await catalogReadPagePurpose.run(ctx, { url: pageUrl });
    const link = await saveProductImage(s, {
      projectId: pA,
      selectionId: null,
      selection: productImageInputOf({
        productName: 'Pull-down kitchen faucet, 1 handle',
        width: '2 1/4"',
        height: `1' 5 1/2"`,
        link: pageUrl,
      })!,
      bytes: null,
      readId,
    });
    if (!link.ok) throw new Error(`link refused: ${link.code}`);
    made.push(link.value);
    // A tile and a slab.
    const tile = await saveProductImage(s, {
      projectId: pA,
      selectionId: null,
      selection: tilePlankInputOf({ ...EMPTY_TILE_PLANK_FORM, name: 'Subway 3x6', width: '3"', length: '6"' })!,
      bytes: photo,
    });
    if (!tile.ok) throw new Error(`tile refused: ${tile.code}`);
    made.push(tile.value);
    const slab = await saveProductImage(s, {
      projectId: pA,
      selectionId: null,
      selection: stoneSlabInputOf({ ...EMPTY_STONE_SLAB_FORM, name: 'Calacatta slab', width: '126"', height: '63"' })!,
      bytes: photo,
    });
    if (!slab.ok) throw new Error(`slab refused: ${slab.code}`);
    made.push(slab.value);
    // Save to company catalog, then choose it in project A.
    const company = await saveToCompanyCatalog(s, { projectId: pA, selectionId: photoRow.value.id });
    if (!company.ok) throw new Error(`save to catalog refused: ${company.code}`);
    expect(imageOf(company.value)!.startsWith(`${tA}/tenant/selections/${company.value.id}/`)).toBe(true);
    const chosen = await chooseCompanySelection(s, { projectId: pA, companySelectionId: company.value.id });
    if (!chosen.ok) throw new Error(`choose refused: ${chosen.code}`);
    made.push(chosen.value);

    for (const m of made) {
      const path = imageOf(m);
      expect(path, m.name).not.toBeNull();
      expect(path!.startsWith(`${tA}/${pA}/selections/${m.id}/`), path!).toBe(true);
    }
    // An edit that sends the stored path back (a rename) is still taken, project and company rows alike.
    const renamed = await updateSelection(s, {
      projectId: pA,
      selectionId: tile.value.id,
      selection: { ...(tile.value as SelectionInput), name: 'Subway 3x6, white' },
    });
    expect(renamed.ok).toBe(true);
    const companyRenamed = await updateCompanySelection(s, {
      selectionId: company.value.id,
      selection: { ...(company.value as SelectionInput), name: 'Oak leaf wallpaper, catalog' },
    });
    expect(companyRenamed.ok).toBe(true);

    // Frozen in a send, each one's picture is answered and signs for the signed-out client.
    const token = await send(made.map((m) => surface(m.id, m.name, imageOf(m))));
    const got = await clientSurfaces(token);
    expect(got.map((x) => x.name)).toEqual(made.map((m) => m.name));
    for (const x of got) expect(x.thumb, x.name).not.toBeNull();
    for (const m of made) expect(await signCode(imageOf(m)!), m.name).toBe('signed');
  }, 60000);
});
