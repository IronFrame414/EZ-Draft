// EZD-721 (08 Exports "Permit set"; EZD-715 POST /exports -> 202 { jobId }, GET /api/jobs/[id]; EZD-717 the outbox
// drains before a PDF): the Export menu's permit set drains the outbox, starts one permit export, reads the job until
// it is done, then downloads each file under its name; an unsaved outbox starts nothing; a refused start, a failed job
// or a failed file read downloads nothing.
import { describe, expect, it, vi } from 'vitest';
import {
  DOWNLOAD_GAP_MS,
  downloadAll,
  exportPermitSet,
  outputChoice,
  readOutputDefault,
  runPermitExport,
  type ExportDeps,
  type ExportSync,
} from './export-actions';

const P = '11111111-1111-4111-8111-111111111111';
const J = '44444444-4444-4444-8444-444444444444';

const json = (body: unknown, status = 200) => Response.json(body, { status });

function depsWith(answers: Response[]) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const downloads: [string, string][] = [];
  const deps: ExportDeps = {
    fetch: vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(input), ...(init === undefined ? {} : { init }) });
      const next = answers.shift();
      if (next === undefined) throw new Error('no answer');
      return next;
    }) as unknown as typeof fetch,
    wait: vi.fn(async () => {}),
    download: (url, name) => downloads.push([url, name]),
  };
  return { deps, calls, downloads };
}

const sync = (status: string): ExportSync & { flush: ReturnType<typeof vi.fn> } => ({
  flush: vi.fn(async () => {}),
  getState: () => ({ status }),
});

describe('EZD-721 exportPermitSet', () => {
  it('drains the outbox, starts the permit export, waits for the job and downloads its files by name', async () => {
    const s = sync('saved');
    const { deps, calls, downloads } = depsWith([
      json({ jobId: J }, 202),
      json({ job: { id: J, status: 'queued' } }),
      json({ job: { id: J, status: 'running' } }),
      json({ job: { id: J, status: 'done' } }),
      json({ files: [{ name: '336 Golfview Rd buildingplans.pdf', url: 'https://st.example/a' }] }),
    ]);
    expect(await exportPermitSet(P, s, deps)).toBe('done');
    expect(s.flush).toHaveBeenCalledTimes(1);
    expect(calls[0]!.url).toBe(`/api/projects/${P}/exports`);
    expect(calls[0]!.init?.method).toBe('POST');
    expect(JSON.parse(String(calls[0]!.init?.body))).toEqual({ acknowledged: true, set: 'permit' });
    expect(calls.slice(1, 4).map((c) => c.url)).toEqual([`/api/jobs/${J}`, `/api/jobs/${J}`, `/api/jobs/${J}`]);
    expect(calls[4]!.url).toBe(`/api/projects/${P}/exports?job=${J}`);
    expect(downloads).toEqual([['https://st.example/a', '336 Golfview Rd buildingplans.pdf']]);
  });

  it('starts nothing while edits are not saved after the drain', async () => {
    const { deps, calls } = depsWith([]);
    expect(await exportPermitSet(P, sync('error'), deps)).toBe('unsaved');
    expect(calls).toEqual([]);
  });

  it('fails with no download when the start is refused, the job fails or the files cannot be read', async () => {
    for (const answers of [
      [json({ error: { code: 'permission_denied' } }, 403)],
      [json({ jobId: J }, 202), json({ job: { id: J, status: 'failed' } })],
      [json({ jobId: J }, 202), json({ error: {} }, 404)],
      [json({ jobId: J }, 202), json({ job: { id: J, status: 'done' } }), json({ error: {} }, 404)],
      [json({ jobId: J }, 202), json({ job: { id: J, status: 'done' } }), json({ files: [] })],
    ]) {
      const { deps, downloads } = depsWith(answers);
      expect(await exportPermitSet(P, null, deps)).toBe('failed');
      expect(downloads).toEqual([]);
    }
  });
});

// EZD-723 (08 Submittal profile settings 2 "Download options: one PDF per set (default) or one page at a time";
// assumptions EZD-723 Settled rows): the Output choice is sent as the export's split only when one was made; the run
// answers every file; Download all hands them over one after another; the profile's split is the Output default.
describe('EZD-723 one page at a time', () => {
  const names = ['A0.0', 'A1.0'].map((n) => `336 Golfview Rd buildingplans ${n} Rev 0.pdf`);
  const doneWith = (files: { name: string; url: string }[]) => [
    json({ jobId: J }, 202),
    json({ job: { id: J, status: 'done' } }),
    json({ files }),
  ];

  it('sends split "sheet" when chosen, "set" when chosen, nothing when not', async () => {
    const files = names.map((name, i) => ({ name, url: `https://st.example/${i}` }));
    for (const [split, body] of [
      ['sheet', { acknowledged: true, set: 'permit', split: 'sheet' }],
      ['set', { acknowledged: true, set: 'permit', split: 'set' }],
      [undefined, { acknowledged: true, set: 'permit' }],
    ] as const) {
      const { deps, calls, downloads } = depsWith(doneWith(files));
      expect(await runPermitExport(P, null, deps, split)).toEqual({ outcome: 'done', files });
      expect(JSON.parse(String(calls[0]!.init?.body))).toEqual(body);
      expect(downloads).toEqual([]);
    }
  });

  it('Download all hands each file over in turn with a pause between two', async () => {
    const order: string[] = [];
    const deps: ExportDeps = {
      fetch: vi.fn() as unknown as typeof fetch,
      wait: vi.fn(async (ms: number) => {
        order.push(`wait ${ms}`);
      }),
      download: (_url, name) => order.push(name),
    };
    await downloadAll(
      names.map((name, i) => ({ name, url: `https://st.example/${i}` })),
      deps,
    );
    expect(order).toEqual([names[0], `wait ${DOWNLOAD_GAP_MS}`, names[1]]);
  });

  it('the Output choice is kept per project; shown is the choice, else the profile default', () => {
    outputChoice.reset();
    const Q = '22222222-2222-4222-8222-222222222222';
    expect(outputChoice.shown(P)).toBeUndefined();
    outputChoice.setDefault(P, 'set');
    expect([outputChoice.shown(P), outputChoice.chosen(P)]).toEqual(['set', undefined]);
    outputChoice.choose(P, 'sheet');
    expect([outputChoice.shown(P), outputChoice.chosen(P)]).toEqual(['sheet', 'sheet']);
    expect(outputChoice.shown(Q)).toBeUndefined();
    expect(outputChoice.tried(Q)).toBe(false);
    outputChoice.markTried(Q);
    expect([outputChoice.tried(Q), outputChoice.shown(Q)]).toEqual([true, undefined]);
    outputChoice.reset();
    expect(outputChoice.tried(Q)).toBe(false);
  });

  it('reads the profile split as the default; null when it cannot be read', async () => {
    const ok = depsWith([json({ split: 'sheet' })]);
    expect(await readOutputDefault(P, ok.deps.fetch)).toBe('sheet');
    expect(ok.calls[0]!.url).toBe(`/api/projects/${P}/exports`);
    expect(await readOutputDefault(P, depsWith([json({ error: {} }, 403)]).deps.fetch)).toBeNull();
    expect(await readOutputDefault(P, depsWith([json({ split: 'nope' })]).deps.fetch)).toBeNull();
  });
});
