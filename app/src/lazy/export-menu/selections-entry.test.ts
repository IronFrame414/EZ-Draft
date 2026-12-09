// EZD-1212 (08 Exports "Selections PDF · Send to client"; vault/build/assumptions/EZD-1212.md Settled "Who downloads,
// and the Q-0209 box": "a 'Selections PDF' entry in the Export menu (EZD-721), for members with Send to client, for
// the newest approved send; this entry takes the EZD-736 box"): the entry is listed only with Send to client, after the
// Scope PDF and before CAD (DXF); it opens the Permit set's dialog (the box and Export); Export posts the tick to
// /api/projects/[id]/selections-pdf and downloads the file, or says it is still being made or that nothing is approved.
import { describe, expect, it } from 'vitest';
import { en } from '../../server/messages/catalogs/en';
import type { MessageKey } from '../../server/messages/catalog';
import exportMenuSlice from '../../lib/messages/screens/export-menu.messages';
import { exportEntries, type ExportEntriesInput } from './index';

const P = '11111111-1111-4111-8111-111111111111';

const t = (key: MessageKey, params?: Readonly<Record<string, string | number>>) =>
  (en[key] as string).replace(/\{(\w+)\}/g, (_m, k: string) => String(params?.[k] ?? `{${k}}`));

type DialogProps = {
  title: string;
  acknowledgeLabel: string;
  exportLabel: string;
  onExport: () => Promise<boolean>;
};

function setup(canSendToClient: boolean | undefined, answer: { status: number; body: unknown }) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const downloads: [string, string][] = [];
  const toasts: string[] = [];
  const fetchStub = (async (url: string, init?: RequestInit) => {
    calls.push({ url, ...(init === undefined ? {} : { init }) });
    return Response.json(answer.body, { status: answer.status });
  }) as unknown as typeof fetch;
  const input: ExportEntriesInput = {
    projectId: P,
    t,
    sync: () => null,
    objects: () => null,
    toast: (key) => toasts.push(t(key)),
    ...(canSendToClient === undefined ? {} : { canSendToClient }),
    deps: { fetch: fetchStub, wait: async () => {}, download: (url, name) => downloads.push([url, name]) },
  };
  return { input, calls, downloads, toasts };
}

async function dialogOf(input: ExportEntriesInput): Promise<DialogProps> {
  const entry = exportEntries(input).find((e) => e.id === 'selections_pdf')!;
  const result = (await entry.run()) as unknown as { title: string; panel: (close: () => void) => { props: DialogProps } };
  expect(result.title).toBe('Selections PDF');
  return result.panel(() => {}).props;
}

describe('EZD-1212 Selections PDF entry', () => {
  it('is listed only for a member with Send to client, after the Scope PDF and before CAD (DXF), offline-gated', () => {
    expect(exportEntries(setup(undefined, { status: 200, body: {} }).input).map((e) => e.id)).not.toContain(
      'selections_pdf',
    );
    expect(exportEntries(setup(false, { status: 200, body: {} }).input).map((e) => e.id)).not.toContain(
      'selections_pdf',
    );
    const entries = exportEntries(setup(true, { status: 200, body: {} }).input);
    const ids = entries.map((e) => e.id);
    expect(ids.indexOf('selections_pdf')).toBe(ids.indexOf('scope_pdf') + 1);
    expect(ids.indexOf('cad_dxf')).toBe(ids.indexOf('selections_pdf') + 1);
    const entry = entries.find((e) => e.id === 'selections_pdf')!;
    expect(entry.label).toBe('Selections PDF');
    expect(entry.offlineHint).toBe(t('office.export_menu.needs_connection'));
  });

  it('opens the box dialog; Export sends the tick and downloads the file', async () => {
    const s = setup(true, {
      status: 200,
      body: { status: 'ready', url: 'https://x/s.pdf', name: 'Golfview Selections Version 2.pdf' },
    });
    const dialog = await dialogOf(s.input);
    expect(dialog.acknowledgeLabel).toBe(en['office.export_menu.acknowledge']);
    expect(s.calls).toEqual([]);
    expect(await dialog.onExport()).toBe(true);
    expect(s.calls).toHaveLength(1);
    expect(s.calls[0]!.url).toBe(`/api/projects/${P}/selections-pdf`);
    expect(s.calls[0]!.init?.method).toBe('POST');
    expect(JSON.parse(String(s.calls[0]!.init?.body))).toEqual({ acknowledged: true });
    expect(s.downloads).toEqual([['https://x/s.pdf', 'Golfview Selections Version 2.pdf']]);
    expect(s.toasts).toEqual([]);
  });

  it('says when the file is still being made, when nothing is approved, and when it failed', async () => {
    const preparing = setup(true, { status: 200, body: { status: 'preparing' } });
    expect(await (await dialogOf(preparing.input)).onExport()).toBe(true);
    expect(preparing.toasts).toEqual([en['office.export_menu.selections_preparing']]);
    const none = setup(true, { status: 404, body: { error: { code: 'selections_pdf_not_found' } } });
    expect(await (await dialogOf(none.input)).onExport()).toBe(true);
    expect(none.toasts).toEqual([en['office.export_menu.selections_none']]);
    const failed = setup(true, { status: 500, body: {} });
    expect(await (await dialogOf(failed.input)).onExport()).toBe(false);
    expect(failed.toasts).toEqual([en['office.export_menu.failed']]);
    expect([...preparing.downloads, ...none.downloads, ...failed.downloads]).toEqual([]);
  });

  it("the entry's words ride in the export menu's messages", () => {
    const slice = exportMenuSlice as unknown as Record<string, string>;
    for (const key of [
      'office.export_menu.selections_pdf',
      'office.export_menu.selections_preparing',
      'office.export_menu.selections_none',
    ])
      expect(slice[key]).toBe(en[key as MessageKey]);
  });
});
