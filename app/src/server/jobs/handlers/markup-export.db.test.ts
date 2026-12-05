// EZD-911 on the local stack (AC-EZD-911-1, AC-EZD-911-2; S11 Send markup back, Export markup; 08 Exports "Markup back
// to architect | PDF overlay or DXF layer | Markup layer only"; vault/build/assumptions/EZD-911.md Settled "What is
// exported", "DXF", "PDF page and scale", "Revision legend", "Flow"): the markup run of the export job end to end on
// the EZD-901a fixture reference (fixtures/synthetic/architect-plan.dxf, $INSUNITS 1, inches).
// - The DXF holds only the reference's markup (clouds, comments, arrows, text, dims; no cabinet tag, nothing of another
//   reference), every entity on Z-MARKUP-WP, in the file's units ($INSUNITS 1).
// - The PDF has the version's linework stroked gray #b4bac3 = (180, 186, 195), its model-space labels, and the markup red, --ez-red as sRGB
//   (218, 67, 57) (worked by hand in markup-export/write-markup-pdf.test.ts), and the legend.
// - A job of another company naming this version finds nothing and writes nothing.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { holdJobQueueShared } from '../../../../test-harness/jobs/queue-lock';
import { expectSafeToRunTwice } from '../../../../test-harness/jobs/run-twice';
import {
  removeSeededReference,
  seedReadyReference,
  type SeededReference,
} from '../../../../test-harness/reference/seed';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  type Member,
} from '../../../../test-harness/rls/fixtures';
import { JobError } from '../errors';
import { getHandlers } from '../handlers';
import { decodeReferenceDxf, parseReferenceDxf } from '../reference-dxf/convert';
import type { PdfExportPayload, PdfExportResult } from './pdf-export';

const CREATED_AT = '2026-12-05T10:00:00.000Z';
const GRAY = [180, 186, 195];
const RED = [218, 67, 57];

describe('EZD-911 markup export job', () => {
  let release: () => Promise<void>;
  let tA = '';
  let pA = '';
  let tB = '';
  let pB = '';
  let a: Member;
  let ref: SeededReference;
  let other: SeededReference;
  const jobIds: { id: string; tenant: string; project: string }[] = [];

  const job = (tenant = tA, project = pA) => {
    const j = { id: randomUUID(), tenant_id: tenant, project_id: project };
    jobIds.push({ id: j.id, tenant, project });
    return j;
  };

  async function run(payload: PdfExportPayload, j: { id: string; tenant_id: string; project_id: string }) {
    const handler = getHandlers().export!;
    const outcome = await handler.run({
      job: { ...j, kind: 'export', attempts: 1, created_at: CREATED_AT },
      payload: handler.payload.parse(payload),
      state: null,
      progress: async () => {},
      timeLeft: () => Number.MAX_SAFE_INTEGER,
      sleep: async () => {},
      signal: new AbortController().signal,
    } as never);
    return (outcome as { done: PdfExportResult }).done;
  }

  async function download(path: string): Promise<Uint8Array> {
    const { data, error } = await adminDb().storage.from('exports').download(path);
    if (error) throw error;
    return new Uint8Array(await data.arrayBuffer());
  }

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tA = await createTenant();
    [pA] = await createProjects(tA, 1);
    tB = await createTenant();
    [pB] = await createProjects(tB, 1);
    a = await createMember({ tenantId: tA, scope: 'all' });
    const named = await adminDb().from('tenant').update({ name: 'Worth Properties' }).eq('id', tA);
    if (named.error) throw named.error;
    const person = await adminDb().from('app_user').update({ name: 'Josh Bishop' }).eq('id', a.appUserId);
    if (person.error) throw person.error;
    ref = await seedReadyReference(adminDb(), { tenantId: tA, projectId: pA, uploadSource: true, revLabel: 'C' });
    other = await seedReadyReference(adminDb(), { tenantId: tA, projectId: pA });
    const base = { tenant_id: tA, project_id: pA, target: 'reference', author_app_user_id: a.appUserId };
    const { error } = await adminDb()
      .from('markup')
      .insert([
        { ...base, target_id: ref.referenceId, kind: 'cloud', geometry: { a: { x: 24, y: 24 }, b: { x: 96, y: 72 } } },
        { ...base, target_id: ref.referenceId, kind: 'comment', geometry: { at: { x: 60, y: 100 } }, text: 'Hold 42 aisle', number: 1 },
        { ...base, target_id: ref.referenceId, kind: 'arrow', geometry: { from: { x: 120, y: 120 }, to: { x: 180, y: 100 } } },
        { ...base, target_id: ref.referenceId, kind: 'text', geometry: { at: { x: 150, y: 40 } }, text: 'Verify' },
        { ...base, target_id: ref.referenceId, kind: 'dim', geometry: { from: { x: 0, y: 160 }, to: { x: 240, y: 160 }, length: 240 } },
        // Not sent back: a cabinet tag, and markup on another reference.
        { ...base, target_id: ref.referenceId, kind: 'cabinet_tag', geometry: { at: { x: 10, y: 10 } }, text: 'B36 tag' },
        { ...base, target_id: other.referenceId, kind: 'text', geometry: { at: { x: 5, y: 5 } }, text: 'Other reference' },
      ]);
    if (error) throw error;
  }, 180000);

  afterAll(async () => {
    try {
      for (const s of [ref, other]) if (s) await removeSeededReference(adminDb(), s);
      for (const j of jobIds) {
        const prefix = `${j.tenant}/${j.project}/${j.id}`;
        const { data } = await adminDb().storage.from('exports').list(prefix, { limit: 100 });
        const names = (data ?? []).map((o) => `${prefix}/${o.name}`);
        if (names.length > 0) await adminDb().storage.from('exports').remove(names);
      }
      await cleanup();
    } finally {
      await release?.();
      await closeHarness();
    }
  });

  it('is safe to run twice', async () => {
    await expectSafeToRunTwice('export', {
      payload: { markup: { versionId: ref.referenceId, format: 'dxf' } },
      job: { ...job(), created_at: CREATED_AT },
    });
  });

  it('AC-EZD-911-1 the DXF holds the markup on layer Z-MARKUP-WP only', async () => {
    const j = job();
    const done = await run({ markup: { versionId: ref.referenceId, format: 'dxf' } }, j);
    expect(done.files).toEqual([
      {
        name: 'architect-plan markup.dxf',
        key: 'markup',
        sheets: [],
        bucket: 'exports',
        path: `${tA}/${pA}/${j.id}/markup.dxf`,
      },
    ]);
    const parsed = parseReferenceDxf(decodeReferenceDxf(await download(done.files[0]!.path)));
    const entities = (parsed.entities ?? []) as unknown as { type: string; layer?: string; text?: string }[];
    expect(parsed.header?.['$INSUNITS']).toBe(1);
    expect(entities.length).toBeGreaterThan(0);
    expect(new Set(entities.map((e) => e.layer))).toEqual(new Set(['Z-MARKUP-WP']));
    const texts = entities.filter((e) => e.type === 'TEXT').map((e) => e.text);
    expect(texts).toEqual(expect.arrayContaining(['Verify', '1', 'Josh Bishop: Hold 42 aisle', `20' 0"`]));
    expect(texts).not.toContain('B36 tag');
    expect(texts).not.toContain('Other reference');
    // Each kind is there: the cloud's ARCs, the pin's CIRCLE, the arrow head's HATCH.
    for (const type of ['ARC', 'CIRCLE', 'HATCH', 'LINE']) expect(entities.some((e) => e.type === type), type).toBe(true);
  });

  it('AC-EZD-911-2 the PDF has the reference in gray and the markup in red, with the legend', async () => {
    const j = job();
    const done = await run({ markup: { versionId: ref.referenceId, format: 'pdf' } }, j);
    expect(done.files.map((f) => [f.name, f.path])).toEqual([
      ['architect-plan markup.pdf', `${tA}/${pA}/${j.id}/markup.pdf`],
    ]);
    const pdf = await getDocument({ data: await download(done.files[0]!.path), disableFontFace: true, useSystemFonts: false })
      .promise;
    const page = await pdf.getPage(1);
    const { fnArray, argsArray } = (await page.getOperatorList()) as { fnArray: number[]; argsArray: unknown[][] };
    const tags: string[] = [];
    const colors: (number[] | null)[] = [null];
    const byTag = new Map<string, number[][]>();
    fnArray.forEach((fn, i) => {
      const args = argsArray[i] as unknown[];
      if (fn === OPS.beginMarkedContent || fn === OPS.beginMarkedContentProps) {
        const t = args[0];
        tags.push(typeof t === 'string' ? t : ((t as { name?: string }).name ?? ''));
      } else if (fn === OPS.endMarkedContent) tags.pop();
      else if (fn === OPS.save) colors.push(colors.at(-1) ?? null);
      else if (fn === OPS.restore) colors.pop();
      else if (fn === OPS.setStrokeRGBColor) {
        const c = args[0];
        colors[colors.length - 1] =
          typeof c === 'string' ? [1, 3, 5].map((k) => parseInt(c.slice(k, k + 2), 16)) : (args as number[]).slice(0, 3);
      } else if (fn === OPS.constructPath && OPS.stroke === (args[0] as number)) {
        const tag = tags.at(-1) ?? '';
        byTag.set(tag, [...(byTag.get(tag) ?? []), colors.at(-1) ?? []]);
      }
    });
    const reference = byTag.get('EZ_reference') ?? [];
    const markup = byTag.get('EZ_markup') ?? [];
    expect(reference.length).toBeGreaterThan(0);
    expect(markup.length).toBeGreaterThan(0);
    for (const c of reference) expect(c).toEqual(GRAY);
    for (const c of markup) expect(c).toEqual(RED);
    const text = ((await page.getTextContent()).items as { str?: string }[]).map((x) => x.str ?? '').join('');
    // eslint-disable-next-line no-control-regex -- outlined glyphs read as control characters (scope-text.ts)
    const plain = text.replace(/[\s·.\u0000-\u001f]/g, '');
    // The fixture's model-space labels (a TEXT and an MTEXT); its paper-space title block is not drawn.
    expect(plain).toContain('BEDROOM2');
    expect(plain).toContain('MASTERSUITE');
    expect(plain).not.toContain('A20NOTES');
    for (const line of ['Markup on Arch rev C', 'Worth Properties', '2026-12-05', '1 cloud', '1 comment', '1 Josh Bishop: Hold 42 aisle'])
      expect(plain).toContain(line.replace(/[\s·.]/g, ''));
  });

  it("finds nothing of another company's reference", async () => {
    const j = job(tB, pB);
    await expect(run({ markup: { versionId: ref.referenceId, format: 'dxf' } }, j)).rejects.toMatchObject({
      code: 'reference_not_found',
    } satisfies Partial<JobError>);
    const { data } = await adminDb().storage.from('exports').list(`${tB}/${pB}/${j.id}`);
    expect(data ?? []).toEqual([]);
  });
});
