// EZD-721 (assumptions EZD-721 Settled: "Permit set (PDF)" and "Cabinet schedule (CSV)"; wording rows "Generating
// PDF…", "Changes not saved yet. Export again once they are.", "Couldn't export. Try again."): the Export menu lists
// the two entries in the 08 Exports order with the settled labels; the permit set says it is generating, then says
// why it stopped when edits are not saved or the export fails.
import { describe, expect, it, vi } from 'vitest';
import { en } from '../../server/messages/catalogs/en';
import type { MessageKey } from '../../server/messages/catalog';
import { outputChoice } from '../../components/shell/export-actions';
import exportMenuSlice from '../../lib/messages/screens/export-menu.messages';
import { exportEntries, type ExportEntriesInput } from './index';

const t = (key: MessageKey, params?: Readonly<Record<string, string | number>>) =>
  (en[key] as string).replace(/\{(\w+)\}/g, (_m, k: string) => String(params?.[k] ?? `{${k}}`));

const inputWith = (over: Partial<ExportEntriesInput> = {}) => {
  const toasts: string[] = [];
  const input: ExportEntriesInput = {
    projectId: '11111111-1111-4111-8111-111111111111',
    t,
    sync: () => null,
    objects: () => null,
    toast: (key) => toasts.push(t(key)),
    ...over,
  };
  return { input, toasts };
};

describe('EZD-721 Export menu entries', () => {
  it('lists Permit set (PDF), then Cabinet schedule (CSV)', () => {
    expect(exportEntries(inputWith().input).map((e) => e.label)).toEqual([
      'Permit set (PDF)',
      'Cabinet schedule (CSV)',
    ]);
  });

  it('its messages come with its own slice', () => {
    expect(exportMenuSlice['office.export_menu.permit_pdf']).toBe('Permit set (PDF)');
    expect(exportMenuSlice['office.export_menu.cabinet_csv']).toBe('Cabinet schedule (CSV)');
  });

  it('the permit set says Generating PDF…, then why it stopped', async () => {
    const unsaved = inputWith({
      sync: () => ({ flush: async () => {}, getState: () => ({ status: 'error' }) }),
    });
    await exportEntries(unsaved.input)[0]!.run();
    expect(unsaved.toasts).toEqual(['Generating PDF…', 'Changes not saved yet. Export again once they are.']);

    const refused = inputWith({
      deps: {
        fetch: vi.fn(async () => Response.json({ error: {} }, { status: 403 })) as unknown as typeof fetch,
        wait: async () => {},
        download: () => {},
      },
    });
    await exportEntries(refused.input)[0]!.run();
    expect(refused.toasts).toEqual(['Generating PDF…', "Couldn't export. Try again."]);
  });
});

// EZD-723 (assumptions EZD-723 Settled "the Export menu's Permit set entry uses the choice"; "The result lists each PDF
// with its own link plus 'Download all', which downloads them one after another"; wording "Download all", "{n} files"):
// the permit set sends the Output choice as its split (no choice: none sent, the profile's split applies); one file
// downloads at once; more than one are answered as a list titled "{n} files" with Download all.
describe('EZD-723 Permit set uses the Output choice', () => {
  const P = '11111111-1111-4111-8111-111111111111';
  const J = '44444444-4444-4444-8444-444444444444';
  const SHEETS = ['A0.0', 'A1.0', 'A2.0', 'A3.0', 'A4.0', 'A5.0', 'A6.0', 'E1.0', 'E2.0', 'R1.0'];
  const files = (names: string[]) => names.map((name, i) => ({ name, url: `https://st.example/${i}` }));
  const depsFor = (list: { name: string; url: string }[]) => {
    const bodies: unknown[] = [];
    const downloads: string[] = [];
    const waits: number[] = [];
    const deps = {
      fetch: vi.fn(async (url: string, init?: RequestInit) => {
        if (init?.method === 'POST') {
          bodies.push(JSON.parse(String(init.body)));
          return Response.json({ jobId: J }, { status: 202 });
        }
        if (url.startsWith('/api/jobs/')) return Response.json({ job: { id: J, status: 'done' } });
        return Response.json({ files: list });
      }) as unknown as typeof fetch,
      wait: async (ms: number) => {
        waits.push(ms);
      },
      download: (_url: string, name: string) => downloads.push(name),
    };
    return { deps, bodies, downloads, waits };
  };

  it('One page at a time: sends split "sheet" and lists the 10 files with Download all', async () => {
    outputChoice.reset();
    outputChoice.setDefault(P, 'set');
    outputChoice.choose(P, 'sheet');
    const names = SHEETS.map((n) => `336 Golfview Rd buildingplans ${n} Rev 0.pdf`);
    const d = depsFor(files(names));
    const result = await exportEntries(inputWith({ deps: d.deps }).input)[0]!.run();
    expect(d.bodies).toEqual([{ set: 'permit', split: 'sheet' }]);
    expect(d.downloads).toEqual([]);
    expect(result).toMatchObject({ title: '10 files', downloadAllLabel: 'Download all', files: files(names) });
    (result as { downloadAll: () => void }).downloadAll();
    await new Promise((r) => setTimeout(r, 0));
    expect(d.downloads).toEqual(names);
    outputChoice.reset();
  });

  it('no choice made: sends no split, and a single file downloads at once with no list', async () => {
    outputChoice.reset();
    outputChoice.setDefault(P, 'set');
    const d = depsFor(files(['336 Golfview Rd buildingplans Rev 0.pdf']));
    const result = await exportEntries(inputWith({ deps: d.deps }).input)[0]!.run();
    expect(d.bodies).toEqual([{ set: 'permit' }]);
    expect(d.downloads).toEqual(['336 Golfview Rd buildingplans Rev 0.pdf']);
    expect(result).toBeUndefined();
  });

  it('its words come with its own slice', () => {
    expect(exportMenuSlice['office.export_menu.download_all']).toBe('Download all');
    expect(exportMenuSlice['office.export_menu.files']).toBe('{n} files');
  });
});
