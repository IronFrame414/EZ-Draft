// EZD-1119 (AC-EZD-1119-1 "A client-ready render appears on R1.0", AC-EZD-1119-2 "an unapproved one does not and raises
// the warning"; vault/build/assumptions/EZD-1119.md Settled "Numbers for tests": fixture renders in each status,
// written directly; expect only the client-ready ones on R1.0 and a needs-review count equal to the fixture's count; a
// box linked to the R23 seed item lists its room, item and finish, with no price; CLAUDE.md rule 4). On the local stack
// with members' sessions. No new table: render, material_selection and model_object are read under their RLS, so
// another company reads none of it. EZD-3136: the schedule reads the project's selections, no longer catalog items.
import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setPermissions } from '../../../test-harness/permissions/grant';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  harnessSql,
  signIn,
  type Session,
} from '../../../test-harness/rls/fixtures';
import type { Database } from '../db/database.types';
import type { PermissionContext } from '../permissions/context';
import { RENDERS_BUCKET } from '../renders/paths';
import { loadFinishRenders, readFinishSelections, readSheetRenders } from './finish-renders';
import { loadIssueChecklist } from './issue-checklist';
import { holdJobQueueSharedForFile } from '../../../test-harness/jobs/queue-lock';

// EZD-2095: this file makes job rows, so it holds the shared job-queue lock from before its first row to
// after its last cleanup (job-queue-lock-coverage.test.ts).
holdJobQueueSharedForFile();

type Person = { appUserId: string; membershipId: string; email: string };
const ctxOf = (m: Person): PermissionContext => ({
  appUserId: m.appUserId,
  membershipId: m.membershipId,
  scope: 'all',
  permissions: new Set(['view_projects']),
  listedProjectIds: new Set<string>(),
});
const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;

// 03c render statuses; the client-ready ones are the only ones R1.0 prints.
const STATUSES = ['pending', 'running', 'failed', 'needs_review', 'approved', 'rejected', 'outdated', 'hidden'] as const;

describe('EZD-1119 R1.0 reads', () => {
  let tA = '';
  let tB = '';
  let project = '';
  let version = '';
  let member: Person;
  let memberS: Session;
  let otherS: Session;
  let seedSb36 = '';
  let deleted = '';
  let option = '';
  let colorId = '';
  let no = 0;
  const uploaded: string[] = [];
  const ids: Record<string, string> = {};

  async function insertRender(status: string, code: string | null, o: { option?: string } = {}): Promise<string> {
    const id = randomUUID();
    const dir = `${tA}/${project}/${id}`;
    no += 1;
    await harnessSql()`
      insert into public.render (id, tenant_id, project_id, model_version_id, tier, render_no, status, code, name,
        output_path, preview_path, thumb_path, cost_usd, design_option_id)
      values (${id}::uuid, ${tA}::uuid, ${project}::uuid, ${version}::uuid, 'standard', ${no}, ${status}, ${code},
        'Kitchen', ${`${dir}/full.png`}, ${`${dir}/1600.jpg`}, ${`${dir}/400.jpg`}, ${status === 'failed' ? 0 : 0.08},
        ${o.option ?? null}::uuid)`;
    return id;
  }

  beforeAll(async () => {
    tA = await createTenant();
    tB = await createTenant();
    await harnessSql()`select private.seed_catalog_generic_line(${tA}::uuid)`;
    const [sb] = await harnessSql()<{ id: string }[]>`
      select id from public.catalog_item where tenant_id = ${tA}::uuid and line = 'Generic' and model = 'SB36'`;
    seedSb36 = sb!.id;
    const [d] = await harnessSql()<{ id: string }[]>`
      insert into public.catalog_item (tenant_id, category, name, brand, model, finish, unit_cost, sell_price, deleted_at)
      values (${tA}::uuid, 'tile', 'Subway 3x6', 'Daltile', 'RE15', 'Gloss white', 2.5, 4.75, now()) returning id`;
    deleted = d!.id;
    member = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, member.membershipId, ['view_projects', 'create_projects']);
    const other = await createMember({ tenantId: tB, scope: 'all' });
    await setPermissions(tB, other.membershipId, ['view_projects', 'create_projects']);
    memberS = await signIn(member.email);
    otherS = await signIn(other.email);
    const r = await memberS.serverDb.rpc('create_project', {
      p_name: 'R1.0 renders',
      p_address: '1 Test St',
      p_type: 'kitchen',
      p_customer_id: null as never,
      p_scope_of_work: null as never,
    });
    expect(r.error).toBeNull();
    project = (r.data as { project_id: string }[])[0]!.project_id;
    const [v] = await harnessSql()<{ id: string }[]>`
      insert into public.model_version (project_id, tenant_id, model_json, schema_version)
      values (${project}::uuid, ${tA}::uuid, '{"objects":[]}'::jsonb, 1) returning id`;
    version = v!.id;
    option = randomUUID();
    await harnessSql()`
      insert into public.model_object (tenant_id, project_id, object_id, type, schema_version, data, updated_seq, deleted)
      values (${tA}::uuid, ${project}::uuid, ${option}::uuid, 'design_option', 1,
        ${harnessSql().json({ name: 'Blue', groupName: 'Cabinets', label: 'B' })}, 900, false)`;

    // One render in each status that is not client-ready, all coded B01 and K01 so a code alone never decides.
    for (const s of STATUSES) ids[s] = await insertRender(s, 'B01');
    // K01: two client-ready renders, the newer one prints; R01: client-ready on option Blue.
    ids.k1 = await insertRender('client_ready', 'K01');
    ids.k2 = await insertRender('client_ready', 'K01');
    ids.r1 = await insertRender('client_ready', 'R01', { option });
    const jpeg = await sharp({ create: { width: 8, height: 6, channels: 3, background: '#88aacc' } }).jpeg().toBuffer();
    for (const id of [ids.k1, ids.k2, ids.r1]) {
      const path = `${tA}/${project}/${id}/1600.jpg`;
      const up = await adminDb().storage.from(RENDERS_BUCKET).upload(path, jpeg, { contentType: 'image/jpeg', upsert: true });
      expect(up.error).toBeNull();
      uploaded.push(path);
    }
  }, 180000);

  afterAll(async () => {
    if (uploaded.length > 0) await adminDb().storage.from(RENDERS_BUCKET).remove(uploaded);
    await cleanup();
    await closeHarness();
  });

  it('AC-EZD-1119-1: only client-ready renders print, one per code (its highest render_no), ordered by code', async () => {
    const out = await readSheetRenders(db(memberS), project);
    expect(out.map((r) => r.id)).toEqual([ids.k2, ids.r1]);
    expect(out.map((r) => r.option)).toEqual([null, 'Blue']);
    for (const s of STATUSES) expect(out.map((r) => r.id)).not.toContain(ids[s]);
  });

  it('the screen answer signs a link to each printed 1600 px copy and carries no cost field', async () => {
    const out = await loadFinishRenders(db(memberS), project, []);
    expect(out.renders.map((r) => r.id)).toEqual([ids.k2, ids.r1]);
    for (const r of out.renders) expect(r.url).toMatch(/^http.*1600\.jpg/);
    expect(JSON.stringify(out)).not.toMatch(/cost|price/i);
  });

  it('AC-EZD-1119-2: the needs-review count equals the fixture count and is a warning', async () => {
    const out = await loadIssueChecklist(db(memberS), project, ctxOf(member), member);
    expect(out!.facts.rendersAwaiting).toBe(1);
    expect(out!.checklist.rows.find((r) => r.id === 'renders')).toEqual({
      id: 'renders',
      status: 'warning',
      detail: { count: 1 },
      link: 'renders',
    });
  });

  // EZD-3136 (AC-EZD-3136-2, -3): R-1 reads the slots' selections, not the catalog, and only what it prints.
  it('AC-EZD-3136-2: a selection reads its kind, name and printed values, never its link or image path', async () => {
    const [color] = await harnessSql()<{ id: string }[]>`
      insert into public.material_selection (tenant_id, project_id, kind, name, data)
      values (${tA}::uuid, ${project}::uuid, 'color', 'Alabaster',
        ${harnessSql().json({ brand: 'Sherwin-Williams', code: 'SW 7008', hex: '#EDEAE0', sheen: 'eggshell' })})
      returning id`;
    const [tile] = await harnessSql()<{ id: string }[]>`
      insert into public.material_selection (tenant_id, project_id, kind, name, data)
      values (${tA}::uuid, ${project}::uuid, 'tile_plank', 'Subway White',
        ${harnessSql().json({
          imagePath: null,
          width: 3,
          length: 12,
          pattern: 'offset',
          groutWidth: 0.125,
          groutColor: '#FFFFFF',
          link: 'https://tiles.acme-supply.example/s',
        })})
      returning id`;
    colorId = color!.id;
    const out = await readFinishSelections(db(memberS), project, [colorId, tile!.id]);
    expect(out.find((s) => s.id === colorId)).toEqual({
      id: colorId,
      kind: 'color',
      name: 'Alabaster',
      data: { brand: 'Sherwin-Williams', code: 'SW 7008', sheen: 'eggshell' },
    });
    expect(out.find((s) => s.id === tile!.id)).toEqual({
      id: tile!.id,
      kind: 'tile_plank',
      name: 'Subway White',
      data: { width: 3, length: 12, pattern: 'offset', groutWidth: 0.125, groutColor: '#FFFFFF' },
    });
    expect(JSON.stringify(out)).not.toMatch(/acme-supply|link|imagePath|cost|price/i);
    // The screen answer carries the same: no catalog item, no supplier.
    const answer = await loadFinishRenders(db(memberS), project, [colorId]);
    expect(answer.items.map((s) => s.id)).toEqual([colorId]);
    // A catalog item's id names no selection: the catalog is not read.
    expect(await readFinishSelections(db(memberS), project, [seedSb36, deleted])).toEqual([]);
  });

  it('another company reads none of the renders or selections', async () => {
    expect(await readSheetRenders(db(otherS), project)).toEqual([]);
    expect(await readFinishSelections(db(otherS), project, [colorId])).toEqual([]);
    const tenantB = await readFinishSelections(adminDb() as unknown as SupabaseClient<Database>, project, [colorId], tB);
    expect(tenantB).toEqual([]);
  });
});
