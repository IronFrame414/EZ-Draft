// EZD-1710 (AC-EZD-1710-1, AC-EZD-1710-3; CLAUDE.md rule 4; 20261207100000_code_rule_review.sql;
// vault/build/assumptions/EZD-1710.md Settled "Where Mark verified ... are stored", "Permission", "How the tag goes
// away", "Editing a verified rule's section", "AC-1 every registered rule"): code_rule_review under RLS, Mark verified
// and Edit rule, the rule list read under a member's session, and the not-yet-verified tag read at display time.
// Expected values: R3-049's check text "Floor area at least 70 sq ft." (a 120" x 82.8" bedroom is 69 sq ft), 09c
// "1,248 rules", R19 (every rule is unverified until a licensed person checks it).
import type { SupabaseClient } from '@supabase/supabase-js';
import type { ModelDocument, ModelObject } from '@ezdraft/geometry';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setPermissions } from '../../../test-harness/permissions/grant';
import { describeTenantIsolation } from '../../../test-harness/rls/isolation';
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
import { roomObj, uid } from '../../../../packages/geometry/src/rooms/test-utils/fixtures';
import { CODE_RULE_SETS } from '../../lib/code-check/registry';
import type { Database } from '../db/database.types';
import { checkProject, latestCodeCheckRun } from './check-run';
import { editRule, loadCodeRuleList, markRuleVerified } from './code-rules';

const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;

// A new 69 sq ft bedroom (120" x 82.8"), under R3-049's 70 sq ft.
const ROOM = uid(1710);
function smallBedroom(): ModelObject {
  const r = roomObj(ROOM, [
    { x: 0, y: 0 },
    { x: 120, y: 0 },
    { x: 120, y: 82.8 },
    { x: 0, y: 82.8 },
  ], 'Bedroom 3');
  return {
    ...r,
    data: {
      ...r.data,
      status: 'new',
      attributes: { ...r.data.attributes, roomType: 'bedroom', ceiling: null, ceilingType: null },
    },
  } as ModelObject;
}
const model: ModelDocument = { objects: [smallBedroom()] };

const r049 = (results: readonly { ruleId: string; objectId: string; unverified: boolean; status: string }[]) =>
  results.filter((r) => r.ruleId === 'R3-049' && r.objectId === ROOM).map((r) => [r.status, r.unverified]);

describe('EZD-1710 code rule review', () => {
  describeTenantIsolation('code_rule_review', {
    makeRow: (t, ctx) => ({
      tenant_id: t,
      rule_id: 'R3-050',
      verified_by: ctx.member.appUserId,
      verified_at: new Date().toISOString(),
      note: 'Checked against the 9th Edition text',
    }),
    update: { note: 'Changed' },
  });

  let tenantA = '';
  let tenantB = '';
  let projectA = '';
  let projectB = '';
  let reviewer: Member;
  let sReviewer: Session; // tenant A: settings_code_edition, run_code_check
  let sPlain: Session; // tenant A: run_code_check only
  let sB: Session; // tenant B: settings_code_edition, run_code_check

  beforeAll(async () => {
    tenantA = await createTenant();
    tenantB = await createTenant();
    [projectA] = await createProjects(tenantA, 1);
    [projectB] = await createProjects(tenantB, 1);
    reviewer = await createMember({ tenantId: tenantA, scope: 'all' });
    await setPermissions(tenantA, reviewer.membershipId, ['view_projects', 'run_code_check', 'settings_code_edition']);
    const plain = await createMember({ tenantId: tenantA, scope: 'all' });
    await setPermissions(tenantA, plain.membershipId, ['view_projects', 'run_code_check']);
    const other = await createMember({ tenantId: tenantB, scope: 'all' });
    await setPermissions(tenantB, other.membershipId, ['view_projects', 'run_code_check', 'settings_code_edition']);
    sReviewer = await signIn(reviewer.email);
    sPlain = await signIn(plain.email);
    sB = await signIn(other.email);
  }, 120000);

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  describe('Mark verified and Edit rule', () => {
    it('Mark verified records the signed-in person, now and the note', async () => {
      const before = Date.now();
      const out = await markRuleVerified(db(sReviewer), { ruleId: 'R3-053', note: '9th ed. p. 3-14' });
      expect(out.ok).toBe(true);
      const [row] = await harnessSql()<{ verified_by: string; verified_at: Date; note: string; tenant_id: string }[]>`
        select verified_by, verified_at, note, tenant_id from public.code_rule_review
        where tenant_id = ${tenantA}::uuid and rule_id = 'R3-053'`;
      expect(row?.verified_by).toBe(reviewer.appUserId);
      expect(row?.note).toBe('9th ed. p. 3-14');
      expect(row!.verified_at.getTime()).toBeGreaterThanOrEqual(before - 60_000);
      // Tenant B's list still shows R3-053 as draft: one company never verifies for another.
      const listB = await loadCodeRuleList(db(sB));
      expect(listB.find((r) => r.id === 'R3-053')?.verifiedAt).toBeNull();
    });

    it('is refused without settings_code_edition', async () => {
      expect(await markRuleVerified(db(sPlain), { ruleId: 'R3-052', note: '' })).toEqual({
        ok: false,
        code: 'permission_denied',
      });
      expect(await editRule(db(sPlain), { ruleId: 'R3-052', sectionNext: 'R305.1.1', note: '' })).toEqual({
        ok: false,
        code: 'permission_denied',
      });
    });

    it('a member cannot write code_rule_review directly', async () => {
      const ins = await db(sReviewer)
        .from('code_rule_review')
        .insert({ tenant_id: tenantA, rule_id: 'R3-051', verified_at: new Date().toISOString() });
      expect(ins.error?.code).toBe('42501');
    });

    it('a new 9th Edition section clears the verification; a note alone keeps it', async () => {
      await markRuleVerified(db(sReviewer), { ruleId: 'R3-054', note: '' });
      const noteOnly = await editRule(db(sReviewer), { ruleId: 'R3-054', sectionNext: '', note: 'Page 3-15' });
      expect(noteOnly.ok && noteOnly.review.verifiedAt).not.toBeNull();
      const typed = await editRule(db(sReviewer), { ruleId: 'R3-054', sectionNext: 'R305.1.2', note: 'Page 3-15' });
      expect(typed).toMatchObject({ ok: true, review: { verifiedAt: null, sectionNext: 'R305.1.2', note: 'Page 3-15' } });
      const row = (await loadCodeRuleList(db(sReviewer))).find((r) => r.id === 'R3-054');
      expect(row).toMatchObject({ sectionNext: 'R305.1.2', sectionNextCatalog: 'R305.1', verifiedAt: null });
    });

    it('a section too long is invalid input', async () => {
      expect(await editRule(db(sReviewer), { ruleId: 'R3-054', sectionNext: 'x'.repeat(201), note: '' })).toEqual({
        ok: false,
        code: 'invalid_input',
      });
    });
  });

  it('AC-EZD-1710-1 the list read under a session holds every registered rule, the 1,248 catalog rules among them', async () => {
    const rows = await loadCodeRuleList(db(sReviewer));
    const registered = new Set(CODE_RULE_SETS.flatMap((s) => s.rules.map((r) => r.id)));
    expect(new Set(rows.map((r) => r.id))).toEqual(registered);
    expect(rows).toHaveLength(registered.size);
    expect(rows.filter((r) => r.code !== 'company')).toHaveLength(1248);
  });

  describe('AC-EZD-1710-3 marking a rule verified removes the tag from its warnings', () => {
    it('a 69 sq ft bedroom warns R3-049 with the tag; after Mark verified the stored warning shows none', async () => {
      const run = await checkProject(db(sReviewer), { projectId: projectA, model });
      expect(r049(run!.results)).toEqual([['fail', true]]);
      expect(r049((await latestCodeCheckRun(db(sReviewer), projectA))!.results)).toEqual([['fail', true]]);

      const runB = await checkProject(db(sB), { projectId: projectB, model });
      expect(r049(runB!.results)).toEqual([['fail', true]]);

      expect((await markRuleVerified(db(sReviewer), { ruleId: 'R3-049', note: '' })).ok).toBe(true);
      // The same stored run, read again: no tag.
      expect(r049((await latestCodeCheckRun(db(sReviewer), projectA))!.results)).toEqual([['fail', false]]);
      // The other company has not verified it.
      expect(r049((await latestCodeCheckRun(db(sB), projectB))!.results)).toEqual([['fail', true]]);
      // A new run starts without it too.
      expect(r049((await checkProject(db(sReviewer), { projectId: projectA, model }))!.results)).toEqual([
        ['fail', false],
      ]);
    });

    it('a new 9th Edition section clears the verification, and the tag is back', async () => {
      await editRule(db(sReviewer), { ruleId: 'R3-049', sectionNext: 'R304.1.1', note: '' });
      expect(r049((await latestCodeCheckRun(db(sReviewer), projectA))!.results)).toEqual([['fail', true]]);
    });
  });
});
