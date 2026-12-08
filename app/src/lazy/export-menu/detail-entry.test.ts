// EZD-815 (vault/build/assumptions/EZD-815.md Settled "Export entry and job": "The Export menu gains 'Detail (PDF)'
// while a detail is open, with 24x36, 11x17 and Phone; hidden without Export. The EZD-715 job writes it ..., after the
// EZD-736 responsibility tick"; AC-EZD-815-1): the Detail (PDF) entry is listed only with a detail open, after the
// Scope PDF; it opens the Scope PDF's dialog (box and Export) with the three pages; Export drains the outbox, starts
// the job for the open detail and page with the tick, and downloads its one file.
import { describe, expect, it } from 'vitest';
import { en } from '../../server/messages/catalogs/en';
import type { MessageKey } from '../../server/messages/catalog';
import exportMenuSlice from '../../lib/messages/screens/export-menu.messages';
import { exportEntries, type ExportEntriesInput } from './index';

const P = '11111111-1111-4111-8111-111111111111';
const D = '22222222-2222-4222-8222-222222222222';
const JOB = '33333333-3333-4333-8333-333333333333';

const t = (key: MessageKey, params?: Readonly<Record<string, string | number>>) =>
  (en[key] as string).replace(/\{(\w+)\}/g, (_m, k: string) => String(params?.[k] ?? `{${k}}`));

type DialogProps = {
  title: string;
  versionLabel: string;
  downloadLabel: string;
  cancelLabel: string;
  acknowledgeLabel: string;
  options: { value: string; label: string }[];
  onDownload: (value: string) => Promise<boolean>;
};

function setup(detail: string | null, jobStatus = 'done') {
  const calls: { url: string; init?: RequestInit }[] = [];
  const downloads: [string, string][] = [];
  const toasts: string[] = [];
  let flushed = 0;
  const fetchStub = (async (url: string, init?: RequestInit) => {
    calls.push({ url, ...(init === undefined ? {} : { init }) });
    if (init?.method === 'POST') return Response.json({ jobId: JOB }, { status: 202 });
    if (url === `/api/jobs/${JOB}`) return Response.json({ job: { status: jobStatus } });
    return Response.json({
      files: [{ name: '336 Golfview Rd Detail 3 11x17.pdf', url: 'https://x/d.pdf' }],
    });
  }) as unknown as typeof fetch;
  const input: ExportEntriesInput = {
    projectId: P,
    t,
    sync: () => ({
      flush: async () => {
        flushed++;
      },
      getState: () => ({ status: 'saved' }),
    }),
    objects: () => null,
    detail: () => detail,
    toast: (key) => toasts.push(t(key)),
    deps: {
      fetch: fetchStub,
      wait: async () => {},
      download: (url, name) => downloads.push([url, name]),
    },
  };
  return { input, calls, downloads, toasts, flushed: () => flushed };
}

async function dialogOf(input: ExportEntriesInput): Promise<DialogProps> {
  const entry = exportEntries(input).find((e) => e.id === 'detail_pdf')!;
  const result = (await entry.run()) as unknown as {
    title: string;
    panel: (close: () => void) => { props: DialogProps };
  };
  expect(result.title).toBe('Detail (PDF)');
  return result.panel(() => {}).props;
}

describe('EZD-815 Detail (PDF) entry', () => {
  it('is listed after Scope PDF only while a detail is open', () => {
    expect(exportEntries(setup(D).input).map((e) => e.label)).toEqual([
      'Permit set (PDF)',
      'Scope PDF',
      'Detail (PDF)',
      'CAD (DXF)',
      '3D model (GLB, USDZ)', // EZD-1014
      'BIM model (IFC)', // EZD-1021
      'Cabinet schedule (CSV)',
    ]);
    expect(exportEntries(setup(null).input).map((e) => e.id)).not.toContain('detail_pdf');
    const { detail: _none, ...noDetail } = setup(D).input;
    expect(exportEntries(noDetail).map((e) => e.id)).not.toContain('detail_pdf');
  });

  it('needs the server: offline it shows Needs connection', () => {
    const entry = exportEntries(setup(D).input).find((e) => e.id === 'detail_pdf')!;
    expect(entry.offlineHint).toBe('Needs connection');
  });

  it('its words come with the export-menu slice', () => {
    for (const key of [
      'office.export_menu.detail_pdf',
      'office.export_menu.detail_page',
      'office.export_menu.detail_page_24_36',
      'office.export_menu.detail_page_11_17',
      'office.export_menu.detail_page_phone',
    ] as const)
      expect(exportMenuSlice[key]).toBe(en[key]);
  });

  it('opens a dialog with Page size 24x36, 11x17, Phone, the Q-0209 box and Export', async () => {
    const props = await dialogOf(setup(D).input);
    expect(props.versionLabel).toBe('Page size');
    expect(props.options).toEqual([
      { value: '24x36', label: '24x36' },
      { value: '11x17', label: '11x17' },
      { value: 'phone', label: 'Phone' },
    ]);
    expect(props.acknowledgeLabel).toBe(
      'I understand EZ Draft does not guarantee code compliance or acceptance by any building department. All responsibility for these drawings and calculations is mine.',
    );
    expect(props.downloadLabel).toBe('Export');
    expect(props.cancelLabel).toBe('Cancel');
  });

  it('AC-EZD-815-1 Export drains the outbox, runs the 11x17 detail PDF with the tick and downloads the file', async () => {
    const s = setup(D);
    const props = await dialogOf(s.input);
    expect(await props.onDownload('11x17')).toBe(true);
    expect(s.flushed()).toBe(1);
    const post = s.calls.find((c) => c.init?.method === 'POST')!;
    expect(post.url).toBe(`/api/projects/${P}/exports`);
    expect(JSON.parse(String(post.init!.body))).toEqual({
      acknowledged: true,
      detail: { detailId: D, page: '11x17' },
    });
    expect(s.downloads).toEqual([['https://x/d.pdf', '336 Golfview Rd Detail 3 11x17.pdf']]);
    expect(s.toasts).toEqual(['Generating PDF…']);
  });

  it('a failed job says so and keeps the dialog open', async () => {
    const s = setup(D, 'failed');
    const props = await dialogOf(s.input);
    expect(await props.onDownload('phone')).toBe(false);
    expect(s.toasts).toEqual(['Generating PDF…', "Couldn't export. Try again."]);
    expect(s.downloads).toEqual([]);
  });
});
