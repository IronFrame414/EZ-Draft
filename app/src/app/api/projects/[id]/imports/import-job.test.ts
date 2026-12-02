// EZD-302 (phase-03 EZD-302 "runs as a background job"): starting an import queues one import job for the Polycam
// floor plan DXFs among the files, after import.started, and none when there is no DXF scan (a GLB alone is
// EZD-303's). Mock pattern of EZD-301's upload-routes test.
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../../server/permissions', () => ({
  requireApiPermission: vi.fn(),
  requirePermission: vi.fn(() => null),
}));
vi.mock('../../../../../server/auth/supabase-server', () => ({
  createSessionClient: () => ({}),
}));
vi.mock('../../../../../server/errors/route-failure', () => ({
  reportRouteFailure: vi.fn(async () => {}),
}));
vi.mock('../../../../../server/events', () => ({ emit: vi.fn(async () => ({})) }));
vi.mock('../../../../../server/imports/start-import', () => ({ checkImportFiles: vi.fn() }));
vi.mock('../../../../../server/jobs/enqueue', () => ({
  enqueueJob: vi.fn(async () => ({ id: 'j' })),
}));

import { emit } from '../../../../../server/events';
import { checkImportFiles } from '../../../../../server/imports/start-import';
import { enqueueJob } from '../../../../../server/jobs/enqueue';
import { requireApiPermission } from '../../../../../server/permissions';
import { POST } from './route';

const P = '11111111-1111-4111-8111-111111111111';
const F1 = '22222222-2222-4222-8222-222222222222';
const F2 = '33333333-3333-4333-8333-333333333333';
const T = '44444444-4444-4444-8444-444444444444';
const U = '55555555-5555-4555-8555-555555555555';

const call = (body: unknown) =>
  POST(
    new Request(`http://localhost/api/projects/${P}/imports`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: P }) },
  );

describe('EZD-302 import route queues detection', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('queues one import job for the DXF scans, after import.started', async () => {
    vi.mocked(requireApiPermission).mockResolvedValueOnce({
      session: { appUserId: U },
      ctx: {},
    } as never);
    vi.mocked(checkImportFiles).mockResolvedValueOnce({ ok: true, tenantId: T, scanIds: [F1] });
    const res = await call({ sourceFileIds: [F1, F2] });
    expect(res.status).toBe(202);
    expect(enqueueJob).toHaveBeenCalledTimes(1);
    expect(enqueueJob).toHaveBeenCalledWith(
      {},
      {
        kind: 'import',
        projectId: P,
        payload: { sourceFileIds: [F1] },
      },
    );
    expect(vi.mocked(emit).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(enqueueJob).mock.invocationCallOrder[0],
    );
  });

  it('queues nothing when no file is a Polycam floor plan DXF', async () => {
    vi.mocked(requireApiPermission).mockResolvedValueOnce({
      session: { appUserId: U },
      ctx: {},
    } as never);
    vi.mocked(checkImportFiles).mockResolvedValueOnce({ ok: true, tenantId: T, scanIds: [] });
    expect((await call({ sourceFileIds: [F2] })).status).toBe(202);
    expect(enqueueJob).not.toHaveBeenCalled();
  });
});

// EZD-306 (S01 DXF: conversion choice): the layers chosen for a DXF drawing (kind dxf) go into the job; a drawing
// with no choice is reference only and queues nothing; a choice for a file that is not one of the import's dxf
// drawings is refused before import.started.
describe('EZD-306 import route carries the DXF layer choice', () => {
  const layers = [
    { name: 'WALLS', role: 'walls' },
    { name: 'DOORS', role: 'doors' },
  ];
  const signedIn = () =>
    vi.mocked(requireApiPermission).mockResolvedValueOnce({
      session: { appUserId: U },
      ctx: {},
    } as never);

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('queues the drawing with its chosen layers', async () => {
    signedIn();
    vi.mocked(checkImportFiles).mockResolvedValueOnce({
      ok: true,
      tenantId: T,
      scanIds: [],
      dxfIds: [F2],
    });
    const res = await call({ sourceFileIds: [F2], dxfLayers: [{ sourceFileId: F2, layers }] });
    expect(res.status).toBe(202);
    expect(enqueueJob).toHaveBeenCalledWith(
      {},
      {
        kind: 'import',
        projectId: P,
        payload: { sourceFileIds: [F2], dxfFiles: [{ sourceFileId: F2, layers }] },
      },
    );
  });

  it('a drawing kept as reference only queues no import, only its reference conversion (EZD-901a)', async () => {
    signedIn();
    vi.mocked(checkImportFiles).mockResolvedValueOnce({
      ok: true,
      tenantId: T,
      scanIds: [],
      dxfIds: [F2],
    });
    const res = await call({ sourceFileIds: [F2] });
    expect(res.status).toBe(202);
    expect((await res.json()).jobId).toBeNull();
    expect(enqueueJob).toHaveBeenCalledTimes(1);
    expect(enqueueJob).toHaveBeenCalledWith(
      {},
      { kind: 'reference_convert', projectId: P, payload: { sourceFileId: F2 } },
    );
  });

  // EZD-901a: a converted drawing queues its import detection first, then its reference conversion.
  it('a converted drawing queues the import job and then its reference conversion', async () => {
    signedIn();
    vi.mocked(checkImportFiles).mockResolvedValueOnce({
      ok: true,
      tenantId: T,
      scanIds: [],
      dxfIds: [F2],
    });
    await call({ sourceFileIds: [F2], dxfLayers: [{ sourceFileId: F2, layers }] });
    expect(vi.mocked(enqueueJob).mock.calls.map((c) => c[1].kind)).toEqual(['import', 'reference_convert']);
  });

  it('a choice for a file that is not a dxf drawing of the import is 400 and starts nothing', async () => {
    signedIn();
    vi.mocked(checkImportFiles).mockResolvedValueOnce({
      ok: true,
      tenantId: T,
      scanIds: [F1],
      dxfIds: [],
    });
    const res = await call({ sourceFileIds: [F1], dxfLayers: [{ sourceFileId: F1, layers }] });
    expect(res.status).toBe(400);
    expect(emit).not.toHaveBeenCalled();
    expect(enqueueJob).not.toHaveBeenCalled();
  });

  it('an empty layer list or an unknown role is 400', async () => {
    signedIn();
    expect(
      (await call({ sourceFileIds: [F2], dxfLayers: [{ sourceFileId: F2, layers: [] }] })).status,
    ).toBe(400);
    signedIn();
    expect(
      (
        await call({
          sourceFileIds: [F2],
          dxfLayers: [{ sourceFileId: F2, layers: [{ name: 'A', role: 'stairs' }] }],
        })
      ).status,
    ).toBe(400);
    expect(checkImportFiles).not.toHaveBeenCalled();
  });

  it('a choice too large for one job is 400 before import.started', async () => {
    signedIn();
    vi.mocked(checkImportFiles).mockResolvedValueOnce({
      ok: true,
      tenantId: T,
      scanIds: [],
      dxfIds: [F2],
    });
    // 100 layers of 255 characters is more than the job payload's 16384 bytes (jobs/payload-limit.ts MAX_PAYLOAD_BYTES).
    const big = Array.from({ length: 100 }, (_, i) => ({
      name: String(i).padStart(255, 'L'),
      role: 'walls',
    }));
    const res = await call({ sourceFileIds: [F2], dxfLayers: [{ sourceFileId: F2, layers: big }] });
    expect(res.status).toBe(400);
    expect(emit).not.toHaveBeenCalled();
  });
});

// EZD-921 (R31 "The architect's revision letter is typed at upload"; vault/build/assumptions/EZD-921.md Settled "Where
// the letter is typed" "1–3 characters, A–Z and 0–9, upper-cased; blank is refused"): the letter typed for each DXF
// drawing goes to its reference conversion, converted or reference only; a bad letter or another file is 400.
describe('EZD-921 architect revision letter on import', () => {
  const layers = [{ name: 'WALLS', role: 'walls' }];
  const signedIn = () =>
    vi.mocked(requireApiPermission).mockResolvedValueOnce({
      session: { appUserId: U },
      ctx: {},
    } as never);
  afterEach(() => vi.clearAllMocks());
  const dxfOnly = () =>
    vi.mocked(checkImportFiles).mockResolvedValueOnce({ ok: true, tenantId: T, scanIds: [], dxfIds: [F2] });

  it('a reference-only drawing typed C queues its conversion with revLabel C', async () => {
    signedIn();
    dxfOnly();
    const res = await call({ sourceFileIds: [F2], dxfRevLabels: [{ sourceFileId: F2, revLabel: 'C' }] });
    expect(res.status).toBe(202);
    expect(enqueueJob).toHaveBeenCalledWith(
      {},
      { kind: 'reference_convert', projectId: P, payload: { sourceFileId: F2, revLabel: 'C' } },
    );
  });

  it('a converted drawing carries its letter to the reference conversion, not the import job', async () => {
    signedIn();
    dxfOnly();
    await call({
      sourceFileIds: [F2],
      dxfLayers: [{ sourceFileId: F2, layers }],
      dxfRevLabels: [{ sourceFileId: F2, revLabel: 'B' }],
    });
    expect(vi.mocked(enqueueJob).mock.calls.map((c) => c[1])).toEqual([
      { kind: 'import', projectId: P, payload: { sourceFileIds: [F2], dxfFiles: [{ sourceFileId: F2, layers }] } },
      { kind: 'reference_convert', projectId: P, payload: { sourceFileId: F2, revLabel: 'B' } },
    ]);
  });

  it('a blank, lower-case or too-long letter is 400 before anything is read', async () => {
    for (const revLabel of ['', 'c', 'ABCD', 'C-1']) {
      signedIn();
      const res = await call({ sourceFileIds: [F2], dxfRevLabels: [{ sourceFileId: F2, revLabel }] });
      expect(res.status).toBe(400);
    }
    expect(checkImportFiles).not.toHaveBeenCalled();
  });

  it('a letter for a file that is not one of the import’s drawings is 400 and queues nothing', async () => {
    signedIn();
    dxfOnly();
    const res = await call({ sourceFileIds: [F2], dxfRevLabels: [{ sourceFileId: F1, revLabel: 'C' }] });
    expect(res.status).toBe(400);
    expect(enqueueJob).not.toHaveBeenCalled();
  });
});
