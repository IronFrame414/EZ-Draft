// EZD-2102 (security audit 2026-12-11 N3; S18 Comment list item "Clients can reply in a thread"; AC-EZD-2102-1, -2;
// CLAUDE.md rule 4). On the local stack, through the client route (/api/c/[token]/comments), against
// 20261214120000_client_reply_gallery_check.sql:
//   - a reply through link A under a client pin on a render shared only in send B of the same project is refused
//     with the answer an unknown parent gets (400), and nothing is stored;
//   - a reply under a pin in link A's own gallery is stored, whether the pin was made through link A or through
//     another send that shares the same render;
//   - a reply through another company's link is refused and nothing is stored.
import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  cleanup,
  closeHarness,
  createProjects,
  createTenant,
  harnessSql,
} from '../../../test-harness/rls/fixtures';
import { holdJobQueueSharedForFile } from '../../../test-harness/jobs/queue-lock';
import { POST } from '../../app/api/c/[token]/comments/route';

// EZD-2095: a model_version insert queues a job, so this file holds the shared job-queue lock from before its first
// row to after its last cleanup (job-queue-lock-coverage.test.ts).
holdJobQueueSharedForFile();

const address = () => `198.18.${randomInt(0, 256)}.${randomInt(1, 255)}`;

async function post(token: string, body: unknown): Promise<Response> {
  return POST(
    new Request(`http://localhost:3000/api/c/${token}/comments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': address() },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ token }) },
  );
}

describe('EZD-2102 a client reply needs the parent pin in this send', () => {
  let tA = '';
  let tB = '';
  let pA = '';
  let pB = '';
  let versionA = '';
  let versionB = '';
  let renderNo = 0;
  const sql = () => harnessSql();

  async function version(t: string, p: string): Promise<string> {
    const [v] = await sql()<{ id: string }[]>`
      insert into public.model_version (project_id, tenant_id, model_json, schema_version)
      values (${p}::uuid, ${t}::uuid, '{"objects":[]}'::jsonb, 1) returning id`;
    return v!.id;
  }

  // Each render has its own code, so no render stands in for another in a gallery (client_gallery_renders).
  async function clientReadyRender(t: string, p: string, v: string): Promise<string> {
    const id = randomUUID();
    const dir = `${t}/${p}/${id}`;
    await sql()`
      insert into public.render (id, tenant_id, project_id, model_version_id, tier, style, render_no, status, code,
        output_path, preview_path, thumb_path, model_checked_at)
      values (${id}::uuid, ${t}::uuid, ${p}::uuid, ${v}::uuid, 'standard', 'Daylight', ${++renderNo}, 'client_ready',
        ${`K${String(renderNo).padStart(2, '0')}`}, ${`${dir}/full.png`}, ${`${dir}/1600.jpg`},
        ${`${dir}/400.jpg`}, '9999-12-31T00:00:00Z')`;
    return id;
  }

  async function send(t: string, p: string, v: string, renders: string[]): Promise<{ token: string; id: string }> {
    const token = randomBytes(32).toString('base64url');
    const shared = { offers: [], renders: renders.map((renderId) => ({ renderId, thumbPath: 'x', previewPath: 'x' })) };
    const [row] = await sql()<{ id: string }[]>`
      insert into public.sent_package (tenant_id, project_id, model_version_id, kind, recipients, token_hash,
        expires_at, shared)
      values (${t}::uuid, ${p}::uuid, ${v}::uuid, 'client',
        ${sql().json([{ email: 'pat@example.test', name: 'Pat Hendricks' }])},
        ${createHash('sha256').update(token).digest('hex')}, now() + interval '1 day', ${sql().json(shared)})
      returning id`;
    return { token, id: row!.id };
  }

  async function pin(token: string, renderId: string): Promise<string> {
    const res = await post(token, { renderId, x: 0.5, y: 0.5, text: 'Can this be wider?' });
    expect(res.status).toBe(201);
    return ((await res.json()) as { id: string }).id;
  }

  async function replies(parent: string): Promise<{ sent_package_id: string | null; text: string }[]> {
    return sql()<{ sent_package_id: string | null; text: string }[]>`
      select sent_package_id, text from public.render_comment where parent_id = ${parent}::uuid order by created_at`;
  }

  beforeAll(async () => {
    tA = await createTenant();
    tB = await createTenant();
    [pA] = await createProjects(tA, 1);
    [pB] = await createProjects(tB, 1);
    versionA = await version(tA, pA);
    versionB = await version(tB, pB);
  });

  afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  it('AC-EZD-2102-2: a reply through link A under a pin on a render shared only in send B is refused', async () => {
    const renderA = await clientReadyRender(tA, pA, versionA);
    const renderB = await clientReadyRender(tA, pA, versionA);
    const a = await send(tA, pA, versionA, [renderA]);
    const b = await send(tA, pA, versionA, [renderB]);
    const pinB = await pin(b.token, renderB);

    // The same refusal an unknown parent gets.
    const unknown = await post(a.token, { parentId: randomUUID(), text: 'Hi' });
    const refused = await post(a.token, { parentId: pinB, text: 'Sneaky' });
    expect(unknown.status).toBe(400);
    expect(refused.status).toBe(400);
    expect(await refused.json()).toEqual(await unknown.json());
    expect(await replies(pinB)).toEqual([]);

    // Send B's own link still replies in its thread.
    expect((await post(b.token, { parentId: pinB, text: 'Thanks' })).status).toBe(201);
    expect(await replies(pinB)).toEqual([{ sent_package_id: b.id, text: 'Thanks' }]);
  });

  it("AC-EZD-2102-2: a reply under a pin in link A's own gallery is stored", async () => {
    const renderA = await clientReadyRender(tA, pA, versionA);
    const both = await clientReadyRender(tA, pA, versionA);
    const a = await send(tA, pA, versionA, [renderA, both]);
    const b = await send(tA, pA, versionA, [both]);

    const own = await pin(a.token, renderA);
    expect((await post(a.token, { parentId: own, text: 'Or taller' })).status).toBe(201);
    expect(await replies(own)).toEqual([{ sent_package_id: a.id, text: 'Or taller' }]);

    // A pin made through send B on a render both sends share is in link A's gallery too.
    const shared = await pin(b.token, both);
    expect((await post(a.token, { parentId: shared, text: 'Agreed' })).status).toBe(201);
    expect(await replies(shared)).toEqual([{ sent_package_id: a.id, text: 'Agreed' }]);
  });

  it("AC-EZD-2102-2: a reply through another company's link is refused", async () => {
    const renderA = await clientReadyRender(tA, pA, versionA);
    const a = await send(tA, pA, versionA, [renderA]);
    const pinA = await pin(a.token, renderA);
    const renderB = await clientReadyRender(tB, pB, versionB);
    const other = await send(tB, pB, versionB, [renderB]);

    expect((await post(other.token, { parentId: pinA, text: 'Hi' })).status).toBe(400);
    expect(await replies(pinA)).toEqual([]);
  });

  // AC-EZD-2102-3 ("the existing client comment tests pass unchanged") and AC-EZD-2102-4 ("the gate passes"): the
  // gate's unit and database step runs the app Vitest project, which takes every src/**/*.test.ts file. The existing
  // client comment tests are in it and post through the same route, and the function they reach in this database
  // is the redefined one, so the gate passes only if they pass against the fix, together with this file.
  it('AC-EZD-2102-3, AC-EZD-2102-4: the gate runs the existing client comment tests and this file against the redefined function', async () => {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const appDir = path.resolve(here, '..', '..', '..');
    expect(path.relative(appDir, here)).toBe(path.join('src', 'server', 'sends'));
    const config = fs.readFileSync(path.join(appDir, 'vitest.config.mts'), 'utf8');
    expect(config).toContain("include: ['src/**/*.test.{ts,tsx}', 'test-harness/**/*.test.ts']");
    for (const name of ['client-comments.db.test.ts', 'client-markup.db.test.ts', 'client-reply-gallery.db.test.ts']) {
      const file = path.join(here, name);
      expect(fs.existsSync(file), name).toBe(true);
      expect(fs.readFileSync(file, 'utf8'), name).toContain("from '../../app/api/c/[token]/comments/route'");
    }
    const [fn] = await sql()<{ def: string }[]>`
      select pg_get_functiondef(p.oid) as def from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'add_client_comment'`;
    expect(fn!.def).toContain('and c.render_id in (select g.id from private.client_gallery_renders(v_row) g))');
    expect(fn!.def).toContain('or c.sent_package_id = v_row.id');
  });
});
