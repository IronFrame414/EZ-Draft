// EZD-1411 (AC-EZD-1411-1 "Save PDF works with the network off"; S17 Controls "Save PDF | Bottom sheet | Downloads the
// field pack PDF (in the user's language) to the phone | Works offline from the cached pack"; vault/build/assumptions/
// EZD-1411.md Settled "Offline Save PDF", "Test numbers": page size 1224 x 792 pt, page count = rooms in the seeded
// issue, downloaded with the network off). Its own company (never tenant 1), as field-pack.spec.ts. The seeded project
// (sent version 2, rooms Kitchen and Pantry, a published task in each) is issued by an office member through the real
// Issue field pack route with the responsibility tick; the app's job runner then writes the PDFs on the local stack
// (no live service, CLAUDE.md rule 5). The crew member opens the pack online (the phone stores the PDF), goes
// offline, and Save PDF on the Measure sheet hands over the PDF: named "Kitchen remodel field pack Version 2.pdf",
// 2 pages of 1224 x 792 pt. Back online, the queued Save PDF is recorded as field_pack.pdf_saved.
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import {
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  expect,
  harnessSql,
  setPermissions,
  test,
} from '../test-harness/e2e/test';
import { appOriginHeaders } from '../test-harness/e2e/same-origin';
import { seedFieldPack } from './fixtures/field-pack';

const CREW = ['view_projects', 'check_off_tasks'];
const NAME = 'Kitchen remodel field pack Version 2.pdf';

// True once the issue's PDF job has written the English file.
const pdfWritten = async (tenant: string, project: string, issue: string) =>
  (
    await harnessSql()<{ n: number }[]>`
      select count(*)::int as n from storage.objects o
      join public.field_pack_issue i on i.id = ${issue}::uuid
      where o.bucket_id = 'exports' and o.name = ${tenant} || '/' || ${project} || '/' || i.pdf_job_id::text || '/field-pack-en.pdf'`
  )[0]!.n;

// True once the issue's PDF is in the project cache (field-pack/pdf-copy.ts stores it on an online open).
const pdfStored = (page: Page, project: string, issue: string) =>
  page.evaluate(
    async ([id, i]) => {
      const projects = await caches.open('ezdraft-projects');
      const url = new URL(`/api/projects/${id}/field-pack/pdf/${i}/en`, location.origin).href;
      return (await projects.match(url, { ignoreVary: true })) !== undefined;
    },
    [project, issue] as const,
  );

test.describe('EZD-1411 field pack PDF', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-1411-1 Save PDF works with the network off', { tag: ['@phone'] }, async ({
    page,
    signInAs,
    network,
    sessions,
  }) => {
    test.setTimeout(120_000);
    const tenant = await createTenant();
    const [project] = (await createProjects(tenant, 1)) as [string];
    const sql = harnessSql();
    await sql`update public.project set name = 'Kitchen remodel', client_name = 'Hendricks'
      where id = ${project}::uuid`;
    await seedFieldPack(sql, {
      tenantId: tenant,
      projectId: project,
      rooms: ['Kitchen', 'Pantry'],
      versionNo: 2,
      tasks: [
        { text: 'Remove the upper cabinets', phase: 'Demo', phasePosition: 0, position: 0, room: 'Kitchen' },
        { text: 'Paint the pantry shelves', phase: 'Finish', phasePosition: 4, position: 0, room: 'Pantry' },
      ],
    });
    const office = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, office.membershipId, ['view_projects', 'edit_field_tasks'] as never);
    const [desk] = await sessions.open([office.email]);
    const issued = await desk!.page.request.post(`/api/projects/${project}/field-pack/issue`, {
      headers: appOriginHeaders(),
      data: { acknowledged: true },
    });
    expect(issued.status()).toBe(200);
    const issueId = ((await issued.json()) as { issueId: string }).issueId;
    await expect.poll(() => pdfWritten(tenant, project, issueId), { timeout: 60_000 }).toBe(1);
    const crew = await createMember({ tenantId: tenant, scope: 'listed', listed: [project] });
    await setPermissions(tenant, crew.membershipId, CREW as never);

    await signInAs(crew.email);
    await page.goto(`/projects/${project}/field`);
    await expect(page.getByRole('heading', { name: 'Kitchen remodel · Hendricks' })).toBeVisible();
    await page.getByRole('tab', { name: 'Measure' }).click();
    await expect(page.getByTestId('save-pdf')).toBeVisible();
    await expect.poll(() => pdfStored(page, project, issueId), { timeout: 20_000 }).toBe(true);

    await network.set(page, 'off');
    const downloading = page.waitForEvent('download');
    await page.getByTestId('save-pdf').click();
    const download = await downloading;
    expect(download.suggestedFilename()).toBe(NAME);
    const bytes = new Uint8Array(readFileSync((await download.path())!));
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe('%PDF-');
    const pdf = await getDocument({ data: bytes, disableFontFace: true, useSystemFonts: false }).promise;
    expect(pdf.numPages).toBe(2);
    for (const n of [1, 2]) {
      const [, , w, h] = (await pdf.getPage(n)).view;
      expect([w, h]).toEqual([1224, 792]);
    }
    await expect(page.getByTestId('save-pdf-not-saved')).toHaveCount(0);
    await expect(page.getByTestId('save-pdf-failed')).toHaveCount(0);

    // Back online, the Save PDF queued offline is recorded once.
    await network.set(page, 'on');
    await expect
      .poll(
        async () =>
          (
            await sql<{ n: number }[]>`
              select count(*)::int as n from public.event_log
              where tenant_id = ${tenant}::uuid and action = 'field_pack.pdf_saved'`
          )[0]!.n,
        { timeout: 30_000 },
      )
      .toBe(1);
  });
});
