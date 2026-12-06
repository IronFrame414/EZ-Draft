// EZD-917 on the local stack (S12 Controls Tool: Tag, Tool: Link, Amber "Not in plan" tag; S12 Permissions "Tag, link,
// Read codes: Add markup, plus edit lock"; CLAUDE.md rule 4; AC-EZD-917-1; vault/build/assumptions/EZD-917.md Settled
// "Where tags live", "Tag code validation", "Linking and status", "Numbers for tests").
// Expected values come from EZD-404's board run (test-utils/board-run.ts: B15, DW24, SB36, B18, B21 and the W3030 upper
// on the back wall; the W1530 upper is left out of this plan, so W1530 has no box) and the Settled rows:
// - AC-917-1: tag SB36 linked to the run's SB36 box gives one markup row with linked_object_id = that box, linked.
// - "W1530" with no box is not_in_plan; a code whose box exists is unlinked until linked.
// - Linking B21 to the B18 box is a mismatch; a box holds one tag per file; the tag takes the first unused order line
//   with its code, in line order.
// - Without See company costs a link matches no order line (cost files, Q-0323).
// - Without the lock, nothing is added; without Add markup, nothing is added; another company can neither read nor
//   change the tags; the tag columns stay null on other markup.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { holdJobQueueShared } from '../../../test-harness/jobs/queue-lock';
import { setPermissions } from '../../../test-harness/permissions/grant';
import {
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
import { boardModel, cabId, CAB_RUN } from '../../editor/cabinets/test-utils/board-run';
import {
  acceptedTagCode,
  addSupplierTag,
  linkSupplierTag,
  listSupplierTags,
} from './supplier-tags';
import { readSupplierPlan } from './plan';

type Db = Parameters<typeof addSupplierTag>[0];
const db = (s: Session) => s.serverDb as unknown as Db;

// board-run.ts run order: 1 F3, 2 B15, 3 DW24, 4 SB36, 5 B18, 6 B21; uppers 7 W1530, 8 W3030.
const B15 = cabId(2);
const SB36 = cabId(4);
const B18 = cabId(5);
const B21 = cabId(6);
const W1530 = cabId(7);

describe('EZD-917 supplier tags', () => {
  let release: () => Promise<void>;
  let tA = '';
  let pA = '';
  let a: Member;
  let asA: Session;
  let noMarkup: Session;
  let c: Member;
  let noCosts: Session;
  let outsider: Session;
  let pB = '';
  let image = '';
  let report = '';

  const holdLock = async (who: Member, epoch: number) => {
    await harnessSql()`
      insert into public.edit_lock (project_id, tenant_id, holder_app_user_id, lock_epoch, since)
      values (${pA}::uuid, ${tA}::uuid, ${who.appUserId}::uuid, ${epoch}, now())
      on conflict (project_id) do update set holder_app_user_id = excluded.holder_app_user_id,
        lock_epoch = excluded.lock_epoch, since = excluded.since`;
  };
  const sourceFile = async (kind: string, name: string) => {
    const [row] = await harnessSql()<{ id: string }[]>`
      with n as (select gen_random_uuid() as id)
      insert into public.source_file (id, tenant_id, project_id, kind, storage_path, original_name, content_type,
        size_bytes, uploaded_at, supplier_name)
      select n.id, ${tA}::uuid, ${pA}::uuid, ${kind}, ${tA} || '/' || ${pA} || '/' || n.id, ${name},
        case when ${kind} = 'image' then 'image/png' else 'application/pdf' end, 100, now(), '2020 Design'
      from n
      returning id`;
    return row.id;
  };
  const tagRows = async () =>
    harnessSql()<{ id: string; code: string; linked_object_id: string | null; tag_status: string }[]>`
      select id, code, linked_object_id, tag_status from public.markup
      where project_id = ${pA}::uuid and kind = 'cabinet_tag' order by created_at, id`;
  const add = (s: Session, code: string, at = { x: 0.5, y: 0.5 }, lockEpoch: number | null = 3) =>
    addSupplierTag(db(s), {
      projectId: pA,
      sourceFileId: image,
      view: 1,
      x: at.x,
      y: at.y,
      code,
      lockEpoch,
    });

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tA = await createTenant();
    [pA] = await createProjects(tA, 1);
    // The company's R23 generic cabinet line (EZD-401), as a new company gets it.
    await harnessSql()`select private.seed_catalog_generic_line(${tA}::uuid)`;
    a = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, a.membershipId, ['view_projects', 'add_markup', 'see_company_costs']);
    asA = await signIn(a.email);
    const v = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, v.membershipId, ['view_projects', 'see_company_costs']);
    noMarkup = await signIn(v.email);
    c = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, c.membershipId, ['view_projects', 'add_markup']);
    noCosts = await signIn(c.email);
    const tB = await createTenant();
    [pB] = await createProjects(tB, 1);
    const out = await createMember({ tenantId: tB, scope: 'all' });
    await setPermissions(tB, out.membershipId, ['view_projects', 'add_markup', 'edit_model', 'see_company_costs']);
    outsider = await signIn(out.email);

    // The board run without its W1530 upper (so W1530 has no box in this plan).
    for (const [id, v] of boardModel()) {
      if (id === W1530) continue;
      let data = v.data as Record<string, unknown>;
      if (id === CAB_RUN) {
        const attrs = data.attributes as { upper: string[] };
        data = { ...data, attributes: { ...attrs, upper: attrs.upper.filter((u) => u !== W1530) } };
      }
      await harnessSql()`
        insert into public.model_object (project_id, object_id, tenant_id, type, data, schema_version, updated_seq,
          updated_by, deleted)
        values (${pA}::uuid, ${id}::uuid, ${tA}::uuid, ${v.type}, ${harnessSql().json(data as never)},
          ${v.schemaVersion}, 1, ${a.appUserId}::uuid, false)`;
    }
    image = await sourceFile('image', '2020_persp_02.png');
    report = await sourceFile('order_report', '2020_order_report.pdf');
    // Order lines #6 and #7 are both SB36 (line order decides); #9 is B21.
    await harnessSql()`
      insert into public.order_line (tenant_id, project_id, source_file_id, line_no, code, width)
      values (${tA}::uuid, ${pA}::uuid, ${report}::uuid, 7, 'SB36', 36),
             (${tA}::uuid, ${pA}::uuid, ${report}::uuid, 6, 'SB36', 36),
             (${tA}::uuid, ${pA}::uuid, ${report}::uuid, 9, 'B21', 21)`;
    await holdLock(a, 3);
  }, 180000);

  afterAll(async () => {
    try {
      if (pA) await harnessSql()`delete from public.markup where project_id = ${pA}::uuid`;
      await cleanup();
    } finally {
      await release?.();
      await closeHarness();
    }
  });

  it('the plan card reads the board run: SB36 is box 4 of the base row, W1530 is not in the plan', async () => {
    const plan = await readSupplierPlan(db(asA), pA);
    expect(plan.runs).toHaveLength(1);
    expect(plan.runs[0]!.name).toBe('Back wall run');
    const codes = plan.runs[0]!.boxes.map((b) => b.code);
    expect(codes).toEqual(['F3', 'B15', 'DW24', 'SB36', 'B18', 'B21', 'W3030']);
    expect(plan.runs[0]!.boxes.find((b) => b.id === SB36)).toMatchObject({ row: 'base', width: 36, isBox: true });
  });

  it('AC-EZD-917-1 tag SB36 linked to the SB36 box: one row, linked_object_id = the box, linked', async () => {
    const r = await add(asA, 'SB36', { x: 0.44, y: 0.52 });
    expect(r).toMatchObject({ ok: true, status: 'unlinked' });
    if (!r.ok) return;
    const linked = await linkSupplierTag(db(asA), { projectId: pA, tagId: r.id, boxId: SB36, lockEpoch: 3 });
    expect(linked).toMatchObject({ ok: true, status: 'linked', sourceFileId: image });
    const rows = await tagRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: r.id, code: 'SB36', linked_object_id: SB36, tag_status: 'linked' });
    // The first SB36 line in line order (#6, not #7).
    const [{ line_no }] = await harnessSql()<{ line_no: number }[]>`
      select ol.line_no from public.markup m join public.order_line ol on ol.id = m.order_line_id
      where m.id = ${r.id}::uuid`;
    expect(line_no).toBe(6);
    const list = await listSupplierTags(db(asA), pA, image);
    expect(list).toEqual([{ id: r.id, view: 1, x: 0.44, y: 0.52, code: 'SB36', status: 'linked', boxId: SB36 }]);
  });

  it('W1530 with no box is not in plan', async () => {
    const r = await add(asA, 'W1530', { x: 0.36, y: 0.31 });
    expect(r).toMatchObject({ ok: true, status: 'not_in_plan' });
  });

  it('a code that differs from its box is a mismatch; a box holds one tag per file', async () => {
    const r = await add(asA, 'B21', { x: 0.8, y: 0.52 });
    expect(r).toMatchObject({ ok: true, status: 'unlinked' });
    if (!r.ok) return;
    expect(await linkSupplierTag(db(asA), { projectId: pA, tagId: r.id, boxId: B18, lockEpoch: 3 })).toMatchObject({
      ok: true,
      status: 'mismatch',
    });
    const other = await add(asA, 'B18', { x: 0.75, y: 0.52 });
    if (!other.ok) throw new Error('add failed');
    expect(
      await linkSupplierTag(db(asA), { projectId: pA, tagId: other.id, boxId: B18, lockEpoch: 3 }),
    ).toEqual({ ok: false, code: 'box_taken' });
  });

  it('a filler is not a cabinet box cannot be linked', async () => {
    const r = await add(asA, 'B15');
    if (!r.ok) throw new Error('add failed');
    expect(
      await linkSupplierTag(db(asA), { projectId: pA, tagId: r.id, boxId: cabId(1), lockEpoch: 3 }),
    ).toEqual({ ok: false, code: 'not_found' });
    expect(await linkSupplierTag(db(asA), { projectId: pA, tagId: r.id, boxId: B15, lockEpoch: 3 })).toMatchObject({
      ok: true,
      status: 'linked',
    });
  });

  it('without the lock at the epoch sent, nothing is added or linked', async () => {
    const before = (await tagRows()).length;
    expect(await add(asA, 'B24', undefined, 2)).toEqual({ ok: false, code: 'stale_lock_epoch' });
    expect(await add(asA, 'B24', undefined, null)).toEqual({ ok: false, code: 'stale_lock_epoch' });
    expect((await tagRows()).length).toBe(before);
  });

  it('without See company costs a link matches no order line (order reports are cost files, Q-0323)', async () => {
    await holdLock(c, 5);
    try {
      const r = await addSupplierTag(db(noCosts), {
        projectId: pA,
        sourceFileId: image,
        view: 1,
        x: 0.9,
        y: 0.9,
        code: 'B21',
        lockEpoch: 5,
      });
      if (!r.ok) throw new Error('add failed');
      expect(await linkSupplierTag(db(noCosts), { projectId: pA, tagId: r.id, boxId: B21, lockEpoch: 5 })).toMatchObject({
        ok: true,
        status: 'linked',
      });
      const [row] = await harnessSql()<{ order_line_id: string | null }[]>`
        select order_line_id::text from public.markup where id = ${r.id}::uuid`;
      expect(row!.order_line_id).toBeNull();
    } finally {
      await holdLock(a, 3);
    }
  });

  it('without Add markup, nothing is added', async () => {
    expect(await add(noMarkup, 'B24')).toEqual({ ok: false, code: 'permission_denied' });
  });

  it('a point outside the view or an empty code is refused', async () => {
    expect(await add(asA, 'B24', { x: 1.2, y: 0.5 })).toEqual({ ok: false, code: 'invalid_input' });
    expect(await add(asA, '   ')).toEqual({ ok: false, code: 'invalid_input' });
  });

  // EZD-922b (AC-EZD-922b-5 "an invalid tag code is refused"; S12 Validation; assumptions EZD-922b Settled "Numbers for
  // tests": "HD30" not in the catalog or report, then "X1", both refused; "24 x 30 x 12" accepted). Runs before the
  // next test puts HD30 on the report.
  it('AC-EZD-922b-5: HD30 (not in the catalog or report) and X1 are refused; 24 x 30 x 12 is accepted', async () => {
    expect(await acceptedTagCode(db(asA), pA, 'HD30')).toBeNull();
    expect(await acceptedTagCode(db(asA), pA, 'X1')).toBeNull();
    expect(await acceptedTagCode(db(asA), pA, '24 x 30 x 12')).toBe('24 x 30 x 12');
  });

  it('code validation: cabinet codes, catalog models, order line codes and typed sizes; anything else refused', async () => {
    expect(await acceptedTagCode(db(asA), pA, ' sb36 ')).toBe('SB36');
    // F3 is a catalog model of the R23 seed line (EZD-401), not a parser code.
    expect(await acceptedTagCode(db(asA), pA, 'f3')).toBe('F3');
    expect(await acceptedTagCode(db(asA), pA, '24 x 30 x 12')).toBe('24 x 30 x 12');
    expect(await acceptedTagCode(db(asA), pA, '24 x 0 x 12')).toBeNull();
    expect(await acceptedTagCode(db(asA), pA, 'HOOD')).toBeNull();
    // * is a wildcard in the lookups, never a code: it matches no catalog model or order line.
    expect(await acceptedTagCode(db(asA), pA, '*')).toBeNull();
    expect(await acceptedTagCode(db(asA), pA, 'Q*')).toBeNull();
    expect(await acceptedTagCode(db(asA), pA, 'B*')).toBeNull();
    await harnessSql()`
      insert into public.order_line (tenant_id, project_id, source_file_id, line_no, code)
      values (${tA}::uuid, ${pA}::uuid, ${report}::uuid, 14, 'HD30')`;
    expect(await acceptedTagCode(db(asA), pA, 'hd30')).toBe('HD30');
  });

  it('another company can neither read nor add nor link the tags (CLAUDE.md rule 4)', async () => {
    const seen = await db(outsider).from('markup').select('id').eq('project_id', pA);
    expect(seen.error).toBeNull();
    expect(seen.data).toEqual([]);
    expect(await listSupplierTags(db(outsider), pA, image)).toEqual([]);
    const added = await addSupplierTag(db(outsider), {
      projectId: pA,
      sourceFileId: image,
      view: 1,
      x: 0.5,
      y: 0.5,
      code: 'B24',
      lockEpoch: 0,
    });
    expect(added).toEqual({ ok: false, code: 'not_found' });
    const [first] = await tagRows();
    const linked = await linkSupplierTag(db(outsider), { projectId: pA, tagId: first!.id, boxId: B21, lockEpoch: 0 });
    expect(linked).toEqual({ ok: false, code: 'not_found' });
    // The outsider's own project cannot take the other company's file either.
    const cross = await addSupplierTag(db(outsider), {
      projectId: pB,
      sourceFileId: image,
      view: 1,
      x: 0.5,
      y: 0.5,
      code: 'B24',
      lockEpoch: 0,
    });
    expect(cross).toEqual({ ok: false, code: 'not_found' });
    const direct = await db(outsider).from('markup').update({ tag_status: 'linked' }).eq('id', first!.id).select('id');
    expect(direct.data ?? []).toEqual([]);
    const [after] = await tagRows();
    expect(after).toEqual(first);
  });

  it('the tag columns stay null on other markup', async () => {
    await expect(harnessSql()`
      insert into public.markup (tenant_id, project_id, target, target_id, kind, geometry, code)
      values (${tA}::uuid, ${pA}::uuid, 'reference', gen_random_uuid(), 'cloud', '{}'::jsonb, 'B24')`).rejects.toThrow(
      /markup_cabinet_tag_shape/,
    );
  });
});
