// EZD-721 (08 Exports "Permit set"; EZD-715 POST /exports -> 202 { jobId }, GET /api/jobs/[id]; EZD-717 the outbox
// drains before a PDF): the Export menu's permit set drains the outbox, starts one permit export, reads the job until
// it is done, then downloads each file under its name; an unsaved outbox starts nothing; a refused start, a failed job
// or a failed file read downloads nothing.
import { describe, expect, it, vi } from 'vitest';
import { exportPermitSet, type ExportDeps, type ExportSync } from './export-actions';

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
    expect(JSON.parse(String(calls[0]!.init?.body))).toEqual({ set: 'permit' });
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
