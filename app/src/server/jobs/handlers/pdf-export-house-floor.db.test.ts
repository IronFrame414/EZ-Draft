// EZD-3157 (AC-EZD-3157-3 "The PDF measured is the full sheet set with one page per sheet and vector text, made by the
// real export job with no live service called"; 2.5D build spec "Performance targets for one floor of a house (about 40
// walls and 300 items)"; spec "Sheets and export" as changed by the audit's decision 2: the set starts at A-0 Cover,
// "K sheets are in the set when the model has a cabinet; X-1 is last"). The export job (kind `export`) runs on the
// EZD-3002 house (generateHouseFloorModel, which has cabinets) for the permit set as one file, as the perf check's
// pdf-export row queues it (split 'set'). The file goes to the local stack's storage; no live service is called (the
// net guard refuses any other host). No new table or policy.
import { generateHouseFloorModel } from '@ezdraft/geometry/benchmark';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { holdJobQueueShared } from '../../../../test-harness/jobs/queue-lock';
import {
  adminDb,
  cleanup,
  closeHarness,
  createProjects,
  createTenant,
  harnessSql,
} from '../../../../test-harness/rls/fixtures';
import { getHandlers } from '../handlers';
import type { PdfExportPayload, PdfExportResult } from './pdf-export';

const CREATED_AT = '2026-12-31T10:00:00.000Z';

describe('EZD-3157 the full-set PDF of the one-floor house', () => {
  let release: () => Promise<void>;
  let tA = '';
  let pA = '';
  const jobIds: string[] = [];

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tA = await createTenant();
    [pA] = (await createProjects(tA, 1)) as [string];
    const objects = generateHouseFloorModel().map((o) => ({
      id: o.id,
      type: o.type,
      schema_version: o.schema_version,
      data: o.data,
    }));
    const sql = harnessSql();
    await sql`
      insert into public.model_object (project_id, object_id, tenant_id, type, data, schema_version, updated_seq,
        deleted)
      select ${pA}::uuid, (o ->> 'id')::uuid, ${tA}::uuid, o ->> 'type', o -> 'data',
        (o ->> 'schema_version')::int, 1, false
      from jsonb_array_elements(${sql.json(objects as never)}) as o`;
  }, 120000);

  afterAll(async () => {
    try {
      for (const id of jobIds) {
        const prefix = `${tA}/${pA}/${id}`;
        const { data } = await adminDb().storage.from('exports').list(prefix, { limit: 1000 });
        const names = (data ?? []).map((o) => `${prefix}/${o.name}`);
        if (names.length > 0) await adminDb().storage.from('exports').remove(names);
      }
      if (jobIds.length > 0) await adminDb().from('job').delete().in('id', jobIds);
      await cleanup();
    } finally {
      await release?.();
      await closeHarness();
    }
  });

  it('writes one file with one page per sheet, each page drawing its text as text', async () => {
    const payload: PdfExportPayload = { set: 'permit', split: 'set' };
    const { data, error } = await adminDb()
      .from('job')
      .insert({ tenant_id: tA, project_id: pA, kind: 'export', payload, status: 'done', max_attempts: 3 })
      .select('id')
      .single();
    if (error) throw error;
    const id = (data as { id: string }).id;
    jobIds.push(id);
    const handler = getHandlers().export!;
    const outcome = await handler.run({
      job: { id, tenant_id: tA, project_id: pA, kind: 'export', attempts: 1, created_at: CREATED_AT },
      payload: handler.payload.parse(payload),
      state: null,
      progress: async () => {},
      timeLeft: () => Number.MAX_SAFE_INTEGER,
      sleep: async () => {},
      signal: new AbortController().signal,
    } as never);
    const result = (outcome as { done: PdfExportResult }).done;
    expect(result.files).toHaveLength(1);
    const sheets = result.files[0]!.sheets;
    // The full set: from the cover to X-1, with the cabinet sheets the house's cabinets bring.
    expect(sheets[0]).toBe('A-0');
    expect(sheets.at(-1)).toBe('X-1');
    expect(sheets).toContain('K-1');
    expect(sheets).toContain('K-2');

    const file = await adminDb().storage.from('exports').download(result.files[0]!.path);
    if (file.error) throw file.error;
    const pdf = await getDocument({
      data: new Uint8Array(await file.data.arrayBuffer()),
      disableFontFace: true,
      useSystemFonts: false,
    }).promise;
    expect(pdf.numPages).toBe(sheets.length);
    const outline = ((await pdf.getOutline()) ?? []).map((o) => o.title.split(' ')[0]);
    expect(outline).toEqual(sheets);
    for (let n = 1; n <= pdf.numPages; n++) {
      const items = (await (await pdf.getPage(n)).getTextContent()).items;
      const text = items.map((i) => ('str' in i ? i.str : '')).join(' ');
      // Vector text: the page's own words come back as text with a font, among them its title block's "n OF total".
      expect([n, items.some((i) => 'fontName' in i && i.fontName !== '')]).toEqual([n, true]);
      expect([n, text.includes(`${n} OF ${sheets.length}`)]).toEqual([n, true]);
    }
  }, 120000);
});
