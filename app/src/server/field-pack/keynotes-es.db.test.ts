// EZD-1503 on the local stack (AC-EZD-1503-1 "a keynote's Spanish in a detail opened on the phone"; vault/build/
// assumptions/EZD-1503.md Settled "Ticket row text", "When no Spanish exists yet"; EZD-1501 Settled "Who reads and
// writes the rows": a server lookup limited to phrases in the issue the caller can open; CLAUDE.md rule 4).
// public.field_pack_keynotes_es answers the Spanish of the issue's detail keynotes to a Spanish member who can open
// the issue, and nothing to an English member, a member whose listed projects leave the issue out, or a member of
// another company. readFieldPack puts that Spanish in the opened detail's keynote list; a keynote with no Spanish
// keeps its English.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { seedFieldPack } from '../../../e2e/fixtures/field-pack';
import { DETAIL, F1, seededStored } from '../../field-pack/plan/test-model';
import type { Mark } from '../../field-pack/plan/marks';
import { setPermissions } from '../../../test-harness/permissions/grant';
import {
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  harnessSql,
  signIn,
  type Session,
} from '../../../test-harness/rls/fixtures';
import { readFieldPack } from './read';
import { holdJobQueueSharedForFile } from '../../../test-harness/jobs/queue-lock';

// EZD-2095: this file makes job rows, so it holds the shared job-queue lock from before its first row to
// after its last cleanup (job-queue-lock-coverage.test.ts).
holdJobQueueSharedForFile();

const CREW = ['view_projects', 'check_off_tasks', 'photo_notes', 'flag_conflict'] as const;
const EN_1 = 'Blocking  at sink base';
const ES_1 = 'Bloqueo en la base del fregadero';
const EN_2 = 'Shim as needed';

// The seeded kitchen with detail 3 holding two keynotes: the first has Spanish, the second has none yet.
function withKeynotes() {
  return seededStored()
    .filter((o) => o.id !== F1)
    .map((o) =>
      o.id === DETAIL
        ? {
            ...o,
            data: {
              ...(o.data as object),
              keynotes: [
                { id: randomUUID(), number: 1, text: EN_1, bubble: null },
                { id: randomUUID(), number: 2, text: EN_2, bubble: null },
              ],
            },
          }
        : o,
    );
}

async function member(tenantId: string, listed: string[], language: 'en' | 'es'): Promise<Session> {
  const m = await createMember({ tenantId, scope: 'listed', listed });
  await setPermissions(tenantId, m.membershipId, [...CREW] as never);
  await harnessSql()`update public.app_user set language = ${language} where id = ${m.appUserId}::uuid`;
  return signIn(m.email);
}

const texts = (marks: readonly Mark[]) => marks.flatMap((m) => (m.k === 't' ? [m.t] : []));

describe('EZD-1503 Spanish keynotes in the field pack', () => {
  let pA = '';
  let issue = '';
  let spanish: Session;
  let english: Session;
  let otherProject: Session;
  let otherCompany: Session;

  beforeAll(async () => {
    const tA = await createTenant();
    const tB = await createTenant();
    const [a1, a2] = await createProjects(tA, 2);
    const [b1] = await createProjects(tB, 1);
    pA = a1!;
    issue = (
      await seedFieldPack(harnessSql(), {
        tenantId: tA,
        projectId: pA,
        rooms: [],
        floor: F1,
        objects: withKeynotes(),
      })
    ).issueId;
    // The issue's trigger stored both phrases (EZD-1502); the job's draft filled only the first.
    await harnessSql()`
      insert into public.translation (tenant_id, phrase_en, text_es)
      values (${tA}::uuid, 'Blocking at sink base', ${ES_1})
      on conflict (tenant_id, phrase_en) do update set text_es = excluded.text_es`;
    // Another company's same phrase has its own Spanish, never answered to company A.
    await harnessSql()`
      insert into public.translation (tenant_id, phrase_en, text_es)
      values (${tB}::uuid, ${EN_2}, 'Calzar de la otra empresa')
      on conflict (tenant_id, phrase_en) do update set text_es = excluded.text_es`;
    spanish = await member(tA, [pA], 'es');
    english = await member(tA, [pA], 'en');
    otherProject = await member(tA, [a2!], 'es');
    otherCompany = await member(tB, [b1!], 'es');
  });

  afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  const lookup = (s: Session) => s.serverDb.rpc('field_pack_keynotes_es', { p_issue: issue });

  it('answers a Spanish member the Spanish of the issue keynotes that have one', async () => {
    const r = await lookup(spanish);
    expect(r.error).toBeNull();
    expect(r.data).toEqual([{ phrase_en: 'Blocking at sink base', text_es: ES_1 }]);
  });

  it('answers nothing to an English member', async () => {
    const r = await lookup(english);
    expect(r.error).toBeNull();
    expect(r.data).toEqual([]);
  });

  it("answers nothing to a member whose listed projects leave out the issue's project", async () => {
    const r = await lookup(otherProject);
    expect(r.error).toBeNull();
    expect(r.data).toEqual([]);
  });

  it("answers nothing to another company's member, and its own store is not read for company A", async () => {
    const r = await lookup(otherCompany);
    expect(r.error).toBeNull();
    expect(r.data).toEqual([]);
  });

  it('refuses a call without the API gate header', async () => {
    const r = await spanish.browserDb.rpc('field_pack_keynotes_es', { p_issue: issue });
    expect(r.error?.code).toBe('42501');
  });

  it("puts the Spanish in a Spanish member's opened detail; a keynote with none keeps its English", async () => {
    const view = await readFieldPack(spanish.serverDb as never, pA);
    const detail = view?.pack?.model?.plan.details.find((d) => d.number === 3);
    expect(detail).toBeDefined();
    const lines = texts(detail!.marks);
    expect(lines).toContain(`1. ${ES_1}`);
    expect(lines).toContain(`2. ${EN_2}`);
    expect(lines.some((t) => t.includes('Blocking'))).toBe(false);
    // The raw objects the 3D view reads keep the English.
    const raw = view!.pack!.model!.objects.find((o) => o.id === DETAIL)!;
    expect(JSON.stringify(raw.data)).toContain(EN_1);
  });

  it("keeps the English in an English member's opened detail", async () => {
    const view = await readFieldPack(english.serverDb as never, pA);
    const detail = view?.pack?.model?.plan.details.find((d) => d.number === 3);
    const lines = texts(detail!.marks);
    // The drawing's line wrap sets one space between words.
    expect(lines).toContain('1. Blocking at sink base');
    expect(lines.some((t) => t.includes(ES_1))).toBe(false);
  });
});
