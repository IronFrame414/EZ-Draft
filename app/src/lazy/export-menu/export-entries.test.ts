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

// EZD-736: the Permit set entry opens its dialog; pressing its Export (the box ticked) runs the export. Answers what the
// dialog asked of the menu: the files to list (`shown`), or whether it closed.
type PermitDialogProps = {
  title: string;
  acknowledgeLabel: string;
  exportLabel: string;
  cancelLabel: string;
  onExport: () => Promise<boolean>;
};
const permitDialogOf = async (input: ExportEntriesInput) => {
  const result = (await exportEntries(input)[0]!.run()) as unknown as {
    title: string;
    panel: (close: () => void, show: (files: unknown) => void) => { props: PermitDialogProps };
  };
  const seen: { shown: unknown } = { shown: undefined };
  const props = result.panel(
    () => {},
    (files) => {
      seen.shown = files;
    },
  ).props;
  return { title: result.title, props, seen };
};
const exportPermit = async (input: ExportEntriesInput) => {
  const { props, seen } = await permitDialogOf(input);
  const closed = await props.onExport();
  return { closed, shown: seen.shown };
};

describe('EZD-721 Export menu entries', () => {
  it('lists Permit set (PDF), then Scope PDF (EZD-735), then CAD (DXF) (EZD-913), then 3D model (EZD-1014), then Cabinet schedule (CSV)', () => {
    expect(exportEntries(inputWith().input).map((e) => e.label)).toEqual([
      'Permit set (PDF)',
      'Scope PDF',
      'CAD (DXF)',
      '3D model (GLB, USDZ)', // EZD-1014
      'BIM model (IFC)', // EZD-1021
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
    expect(await exportPermit(unsaved.input)).toEqual({ closed: false, shown: undefined });
    expect(unsaved.toasts).toEqual(['Generating PDF…', 'Changes not saved yet. Export again once they are.']);

    const refused = inputWith({
      deps: {
        fetch: vi.fn(async () => Response.json({ error: {} }, { status: 403 })) as unknown as typeof fetch,
        wait: async () => {},
        download: () => {},
      },
    });
    await exportPermit(refused.input);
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
    const result = (await exportPermit(inputWith({ deps: d.deps }).input)).shown;
    expect(d.bodies).toEqual([{ acknowledged: true, set: 'permit', split: 'sheet' }]);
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
    const { closed, shown } = await exportPermit(inputWith({ deps: d.deps }).input);
    expect(d.bodies).toEqual([{ acknowledged: true, set: 'permit' }]);
    expect(d.downloads).toEqual(['336 Golfview Rd buildingplans Rev 0.pdf']);
    expect(shown).toBeUndefined();
    expect(closed).toBe(true);
  });

  it('its words come with its own slice', () => {
    expect(exportMenuSlice['office.export_menu.download_all']).toBe('Download all');
    expect(exportMenuSlice['office.export_menu.files']).toBe('{n} files');
  });
});

// EZD-735 (AC-EZD-735-1; assumptions EZD-735 Settled "A 'Scope PDF' entry in the Export menu ...: a small dialog with a
// Version select and Download"; wording "Scope PDF", "Version", "Working copy", "Download"): the entry reads the
// project's sent versions and revisions and answers the dialog, its Version select listing the working copy, then each
// one newest first as "Version N" or "Rev N"; Download runs the Scope PDF job for the picked one (the working copy's
// outbox drained first) and downloads its one file.
describe('EZD-735 Scope PDF entry', () => {
  const P = '11111111-1111-4111-8111-111111111111';
  const J = '44444444-4444-4444-8444-444444444444';
  const R1 = '33333333-3333-4333-8333-333333333333';
  const V1 = '22222222-2222-4222-8222-222222222222';
  const FILE = { name: '336 Golfview Rd Scope Rev 1.pdf', url: 'https://st.example/scope' };
  const depsFor = (versionsStatus = 200) => {
    const bodies: unknown[] = [];
    const downloads: string[] = [];
    const deps = {
      fetch: vi.fn(async (url: string, init?: RequestInit) => {
        if (init?.method === 'POST') {
          bodies.push(JSON.parse(String(init.body)));
          return Response.json({ jobId: J }, { status: 202 });
        }
        if (url.endsWith('?scope=versions'))
          return Response.json(
            {
              versions: [
                { id: R1, kind: 'revision', no: 1 },
                { id: V1, kind: 'version', no: 1 },
              ],
            },
            { status: versionsStatus },
          );
        if (url.startsWith('/api/jobs/')) return Response.json({ job: { id: J, status: 'done' } });
        return Response.json({ files: [FILE] });
      }) as unknown as typeof fetch,
      wait: async () => {},
      download: (_url: string, name: string) => downloads.push(name),
    };
    return { deps, bodies, downloads };
  };
  type DialogProps = {
    title: string;
    versionLabel: string;
    downloadLabel: string;
    options: { value: string; label: string }[];
    onDownload: (value: string) => Promise<boolean>;
  };
  const dialogOf = async (input: ExportEntriesInput) => {
    const result = (await exportEntries(input)[1]!.run()) as unknown as {
      title: string;
      panel: (close: () => void, show: () => void) => { props: DialogProps };
    };
    return { title: result.title, props: result.panel(() => {}, () => {}).props };
  };

  it('AC-EZD-735-1 opens the dialog with the working copy, then each version newest first', async () => {
    const d = depsFor();
    const { title, props } = await dialogOf(inputWith({ deps: d.deps }).input);
    expect(title).toBe('Scope PDF');
    expect(props.versionLabel).toBe('Version');
    expect(props.downloadLabel).toBe('Download');
    expect(props.options).toEqual([
      { value: '', label: 'Working copy' },
      { value: R1, label: 'Rev 1' },
      { value: V1, label: 'Version 1' },
    ]);
    expect(d.deps.fetch).toHaveBeenCalledWith(`/api/projects/${P}/exports?scope=versions`, { cache: 'no-store' });
  });

  it('AC-EZD-735-1 Download runs the Scope PDF of the picked revision and downloads its one file', async () => {
    const d = depsFor();
    let flushed = 0;
    const { input, toasts } = inputWith({
      deps: d.deps,
      sync: () => ({ flush: async () => void flushed++, getState: () => ({ status: 'saved' }) }),
    });
    const { props } = await dialogOf(input);
    expect(await props.onDownload(R1)).toBe(true);
    expect(d.bodies).toEqual([{ acknowledged: true, scope: { versionId: R1 } }]);
    expect(d.downloads).toEqual(['336 Golfview Rd Scope Rev 1.pdf']);
    expect(toasts).toEqual(['Generating PDF…']);
    // A sent revision is frozen: nothing to drain.
    expect(flushed).toBe(0);
    // The working copy drains the outbox first.
    expect(await props.onDownload('')).toBe(true);
    expect(d.bodies.at(-1)).toEqual({ acknowledged: true, scope: { versionId: null } });
    expect(flushed).toBe(1);
  });

  it('says why when the versions cannot be read or the export fails', async () => {
    const unreadable = inputWith({ deps: depsFor(403).deps });
    expect(await exportEntries(unreadable.input)[1]!.run()).toBeUndefined();
    expect(unreadable.toasts).toEqual(["Couldn't export. Try again."]);

    const unsaved = inputWith({
      deps: depsFor().deps,
      sync: () => ({ flush: async () => {}, getState: () => ({ status: 'error' }) }),
    });
    const { props } = await dialogOf(unsaved.input);
    expect(await props.onDownload('')).toBe(false);
    expect(unsaved.toasts).toEqual(['Generating PDF…', 'Changes not saved yet. Export again once they are.']);
  });

  it('its words come with its own slice', () => {
    expect(exportMenuSlice['office.export_menu.scope_pdf']).toBe('Scope PDF');
    expect(exportMenuSlice['office.export_menu.scope_version']).toBe('Version');
    expect(exportMenuSlice['office.export_menu.scope_working_copy']).toBe('Working copy');
    expect(exportMenuSlice['office.export_menu.scope_download']).toBe('Download');
  });
});

// EZD-736 (Q-0209 "Before every PDF export ... the user ticks: '...'"; AC-EZD-736-1; assumptions EZD-736 Settled
// "Export: a PDF entry opens a short dialog with the box and an Export button"; wording "Export"): Permit set (PDF)
// opens its dialog with the Q-0209 sentence word for word and runs nothing until Export is pressed; the Scope PDF dialog
// carries the same sentence; Cabinet schedule (CSV) is not a PDF and opens no dialog.
describe('EZD-736 responsibility box on the PDF entries', () => {
  const SENTENCE =
    'I understand EZ Draft does not guarantee code compliance or acceptance by any building department. All responsibility for these drawings and calculations is mine.';

  it('AC-EZD-736-1 Permit set (PDF) opens the dialog with the box and runs no export until Export', async () => {
    const fetchFn = vi.fn(async () => Response.json({}, { status: 500 }));
    const { input, toasts } = inputWith({
      deps: { fetch: fetchFn as unknown as typeof fetch, wait: async () => {}, download: () => {} },
    });
    const { title, props } = await permitDialogOf(input);
    expect(title).toBe('Permit set (PDF)');
    expect(props.acknowledgeLabel).toBe(SENTENCE);
    expect(props.exportLabel).toBe('Export');
    expect(props.cancelLabel).toBe('Cancel');
    expect(fetchFn).not.toHaveBeenCalled();
    expect(toasts).toEqual([]);
  });

  it('the Scope PDF dialog carries the same sentence', async () => {
    const fetchFn = vi.fn(async () => Response.json({ versions: [] }));
    const { input } = inputWith({
      deps: { fetch: fetchFn as unknown as typeof fetch, wait: async () => {}, download: () => {} },
    });
    const result = (await exportEntries(input)[1]!.run()) as unknown as {
      panel: (close: () => void, show: () => void) => { props: { acknowledgeLabel: string } };
    };
    expect(result.panel(() => {}, () => {}).props.acknowledgeLabel).toBe(SENTENCE);
  });

  it('the sentence comes with the export menu slice', () => {
    expect(exportMenuSlice['office.export_menu.acknowledge']).toBe(SENTENCE);
    expect(exportMenuSlice['office.export_menu.permit_export']).toBe('Export');
  });
});

// EZD-913 (08 Exports "CAD | DXF | Model and sheets as DXF | Export"; assumptions EZD-913 Settled "Export menu entry
// 'CAD (DXF)' ... No responsibility tick ... Offline: disabled with 'Needs connection'"; wording "Generating DXF…"):
// CAD (DXF) runs the export job for the open floor at once (no dialog, no box) and downloads its one file; it carries
// "Needs connection" for the menu to show offline.
describe('EZD-913 CAD (DXF) entry', () => {
  const P = '11111111-1111-4111-8111-111111111111';
  const J = '55555555-5555-4555-8555-555555555555';
  const FLOOR = '66666666-6666-4666-8666-666666666666';
  const cadEntry = (input: ExportEntriesInput) => exportEntries(input).find((e) => e.id === 'cad_dxf')!;
  const depsOk = () => {
    const bodies: unknown[] = [];
    const downloads: [string, string][] = [];
    const deps = {
      fetch: vi.fn(async (url: string, init?: RequestInit) => {
        if (init?.method === 'POST') {
          bodies.push(JSON.parse(String(init.body)));
          return Response.json({ jobId: J }, { status: 202 });
        }
        if (url.startsWith('/api/jobs/')) return Response.json({ job: { id: J, status: 'done' } });
        expect(url).toBe(`/api/projects/${P}/exports?job=${J}`);
        return Response.json({ files: [{ name: '336 Golfview Rd CAD.dxf', url: 'https://st.example/cad' }] });
      }) as unknown as typeof fetch,
      wait: async () => {},
      download: (url: string, name: string) => downloads.push([url, name]),
    };
    return { deps, bodies, downloads };
  };

  it('says Generating DXF…, sends the open floor and downloads the one file', async () => {
    const { deps, bodies, downloads } = depsOk();
    const { input, toasts } = inputWith({ deps, level: () => FLOOR });
    expect(await cadEntry(input).run()).toBeUndefined();
    expect(toasts).toEqual(['Generating DXF…']);
    expect(bodies).toEqual([{ acknowledged: true, cad: { level: FLOOR } }]);
    expect(downloads).toEqual([['https://st.example/cad', '336 Golfview Rd CAD.dxf']]);
  });

  it('with no open floor known it sends null (the lowest floor)', async () => {
    const { deps, bodies } = depsOk();
    await cadEntry(inputWith({ deps }).input).run();
    expect(bodies).toEqual([{ acknowledged: true, cad: { level: null } }]);
  });

  it('says why it stopped when edits are not saved or the export fails', async () => {
    const unsaved = inputWith({ sync: () => ({ flush: async () => {}, getState: () => ({ status: 'error' }) }) });
    await cadEntry(unsaved.input).run();
    expect(unsaved.toasts).toEqual(['Generating DXF…', 'Changes not saved yet. Export again once they are.']);
    const refused = inputWith({
      deps: {
        fetch: vi.fn(async () => Response.json({ error: {} }, { status: 403 })) as unknown as typeof fetch,
        wait: async () => {},
        download: () => {},
      },
    });
    await cadEntry(refused.input).run();
    expect(refused.toasts).toEqual(['Generating DXF…', "Couldn't export. Try again."]);
  });

  it('carries Needs connection for offline; its words come with its own slice', () => {
    expect(cadEntry(inputWith().input).offlineHint).toBe('Needs connection');
    expect(exportMenuSlice['office.export_menu.cad_dxf']).toBe('CAD (DXF)');
    expect(exportMenuSlice['office.export_menu.generating_dxf']).toBe('Generating DXF…');
    expect(exportMenuSlice['office.export_menu.needs_connection']).toBe('Needs connection');
  });
});

// EZD-1613 (S19 Decision 1; assumptions EZD-1613 Settled "Where it opens": "Takeoff" in the Export menu opens the tab).
describe('EZD-1613 Takeoff entry', () => {
  it('is listed last, as "Takeoff", only when the editor gives the opener, and its press opens the tab', async () => {
    expect(exportEntries(inputWith().input).map((e) => e.id)).not.toContain('takeoff');
    const openTakeoff = vi.fn();
    const entries = exportEntries(inputWith({ openTakeoff }).input);
    const last = entries[entries.length - 1]!;
    expect(last).toMatchObject({ id: 'takeoff', label: 'Takeoff' });
    expect(last.offlineHint).toBeUndefined();
    await last.run();
    expect(openTakeoff).toHaveBeenCalledTimes(1);
    expect(exportMenuSlice).toHaveProperty(['office.export_menu.takeoff'], 'Takeoff');
  });
});

// EZD-737 (AC-EZD-737-1 "Choosing an approved render puts it in the Scope PDF"; vault/build/assumptions/EZD-737.md
// Settled "Which renders can be picked", "Design option pick"; EZD-1111 wording "Design option", "Base model", "Before
// image", "After image", "Drawing"): the Scope PDF entry also reads the project's design options and approved renders
// (GET ?scope=renders) and hands them to the dialog; Download sends the picks made with the export. When they cannot be
// read the dialog still offers the drawings.
describe('EZD-737 Scope PDF entry with renders', () => {
  const J = '44444444-4444-4444-8444-444444444444';
  const P = '11111111-1111-4111-8111-111111111111';
  const OPT = '66666666-6666-4666-8666-666666666666';
  const R1 = '77777777-7777-4777-8777-777777777771';
  const R3 = '77777777-7777-4777-8777-777777777773';
  const FILE = { name: '336 Golfview Rd Scope Working copy.pdf', url: 'https://st.example/scope' };
  const depsFor = (rendersStatus = 200) => {
    const bodies: unknown[] = [];
    const deps = {
      fetch: vi.fn(async (url: string, init?: RequestInit) => {
        if (init?.method === 'POST') {
          bodies.push(JSON.parse(String(init.body)));
          return Response.json({ jobId: J }, { status: 202 });
        }
        if (url.endsWith('?scope=versions')) return Response.json({ versions: [] });
        if (url.endsWith('?scope=renders'))
          return Response.json(
            {
              options: [{ id: OPT, caption: 'Kitchen layout · A · Island' }],
              renders: [
                { id: R3, caption: 'K-03 · Island view', designOptionId: OPT },
                { id: R1, caption: 'K-01 · Kitchen view', designOptionId: null },
              ],
            },
            { status: rendersStatus },
          );
        if (url.startsWith('/api/jobs/')) return Response.json({ job: { id: J, status: 'done' } });
        return Response.json({ files: [FILE] });
      }) as unknown as typeof fetch,
      wait: async () => {},
      download: () => {},
    };
    return { deps, bodies };
  };
  type Props = {
    images: {
      designOptionLabel: string;
      baseModelLabel: string;
      beforeLabel: string;
      afterLabel: string;
      drawingLabel: string;
      designOptions: { value: string; label: string }[];
      renders: { value: string; label: string; option: string }[];
    };
    onDownload: (value: string, picks?: { designOption: string; before: string; after: string }) => Promise<boolean>;
  };
  const propsOf = async (input: ExportEntriesInput) => {
    const result = (await exportEntries(input)[1]!.run()) as unknown as {
      panel: (close: () => void, show: () => void) => { props: Props };
    };
    return result.panel(() => {}, () => {}).props;
  };

  it('AC-EZD-737-1 hands the options and renders to the dialog and sends the picked render', async () => {
    const d = depsFor();
    const props = await propsOf(inputWith({ deps: d.deps }).input);
    expect(d.deps.fetch).toHaveBeenCalledWith(`/api/projects/${P}/exports?scope=renders`, { cache: 'no-store' });
    expect(props.images).toEqual({
      designOptionLabel: 'Design option',
      baseModelLabel: 'Base model',
      beforeLabel: 'Before image',
      afterLabel: 'After image',
      drawingLabel: 'Drawing',
      designOptions: [{ value: OPT, label: 'Kitchen layout · A · Island' }],
      renders: [
        { value: R3, label: 'K-03 · Island view', option: OPT },
        { value: R1, label: 'K-01 · Kitchen view', option: '' },
      ],
    });
    expect(await props.onDownload('', { designOption: '', before: '', after: R1 })).toBe(true);
    expect(d.bodies.at(-1)).toEqual({ acknowledged: true, scope: { versionId: null, after: R1 } });
    expect(await props.onDownload('', { designOption: OPT, before: R3, after: '' })).toBe(true);
    expect(d.bodies.at(-1)).toEqual({ acknowledged: true, scope: { versionId: null, designOptionId: OPT, before: R3 } });
  });

  it('offers the drawings only when the renders cannot be read', async () => {
    const props = await propsOf(inputWith({ deps: depsFor(500).deps }).input);
    expect(props.images.designOptions).toEqual([]);
    expect(props.images.renders).toEqual([]);
  });
});
