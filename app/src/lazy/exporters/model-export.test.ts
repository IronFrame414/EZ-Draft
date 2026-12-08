// EZD-1014 (vault/build/assumptions/EZD-1014.md Settled "Which version and where the files go": "Export first drains
// autosave and takes a server checkpoint, as a send does ... Files over 52,428,800 bytes fail with the error message";
// "model.exported payload and download": "After export the menu offers both files as 900 s signed downloads. No
// responsibility tick"; "AC-EZD-1014-1 tools": the Draco decoder is a local copy, never the online default; Settled
// "Draco": a browser Draco encoder): the browser side of the 3D model export, the menu entry, and the local Draco files.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import type { ExportDeps } from '../../components/shell/export-actions';
import { MODEL_FILE_MAX_BYTES, runModelExport, type ModelExportSteps } from '../export-menu/model-export-run';
import type { CheckpointOutcome } from '../../editor/thumbnail/checkpoint';
import type { MessageKey } from '../../server/messages/catalog';
import { en } from '../../server/messages/catalogs/en';
import exportMenuSlice from '../../lib/messages/screens/export-menu.messages';

const makeModelFiles = vi.fn();
vi.mock('./index', () => ({ makeModelFiles: (...a: unknown[]) => makeModelFiles(...a) }));
const makeCheckpoint = vi.fn();
vi.mock('../../editor/thumbnail/checkpoint', () => ({ makeCheckpoint: (...a: unknown[]) => makeCheckpoint(...a) }));

import { exportEntries } from '../export-menu';

const P = '11111111-1111-4111-8111-111111111111';
const V = '44444444-4444-4444-8444-444444444444';
const T = '33333333-3333-4333-8333-333333333333';
const LINKS = [
  { name: '336 Golfview Rd.glb', url: 'https://st.example/a' },
  { name: '336 Golfview Rd.usdz', url: 'https://st.example/b' },
];
const up = (kind: string) => ({ bucket: 'exports', path: `${T}/${P}/model/${V}/model.${kind}`, token: 't', url: 'u' });

type Call = { url: string; body: unknown };

function server(over: { start?: Response; complete?: Response } = {}) {
  const calls: Call[] = [];
  const fetchFn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, body: init?.body === undefined ? undefined : JSON.parse(String(init.body)) });
    if (url.endsWith('/exports/model'))
      return over.start ?? Response.json({ versionId: V, uploads: { glb: up('glb'), usdz: up('usdz') } });
    if (url.endsWith('/exports/model/complete')) return over.complete ?? Response.json({ files: LINKS });
    return new Response(null, { status: 500 });
  });
  const deps: ExportDeps = { fetch: fetchFn as never, wait: async () => {}, download: vi.fn() };
  return { calls, deps };
}

const files = (glb = 10, usdz = 20) => ({ glb: new Uint8Array(glb), usdz: new Uint8Array(usdz) });

function steps(over: Partial<ModelExportSteps> = {}, made: CheckpointOutcome = { status: 'empty', versionId: V }) {
  const upload = vi.fn(async () => {});
  const s: ModelExportSteps = {
    checkpoint: vi.fn(async () => made),
    makeFiles: vi.fn(async () => files()),
    upload: upload as never,
    ...over,
  };
  return { s, upload };
}

describe('EZD-1014 runModelExport', () => {
  it('checkpoints, builds both files, uploads each with its signed upload and answers the two downloads', async () => {
    const { calls, deps } = server();
    const { s, upload } = steps();
    const run = await runModelExport(P, null, deps, s);
    expect(run).toEqual({ outcome: 'done', files: LINKS });
    expect(s.checkpoint).toHaveBeenCalledTimes(1);
    expect(calls.map((c) => c.url)).toEqual([
      `/api/projects/${P}/exports/model`,
      `/api/projects/${P}/exports/model/complete`,
    ]);
    expect(calls[0]!.body).toEqual({ versionId: V });
    expect(calls[1]!.body).toEqual({ versionId: V });
    expect(upload).toHaveBeenCalledTimes(2);
    const [glbCall, usdzCall] = upload.mock.calls as unknown as [unknown, Blob, { contentType: string }][];
    expect(glbCall[0]).toEqual(up('glb'));
    expect(glbCall[2]).toEqual({ contentType: 'model/gltf-binary' });
    expect(glbCall[1].size).toBe(10);
    expect(usdzCall[0]).toEqual(up('usdz'));
    expect(usdzCall[2]).toEqual({ contentType: 'model/vnd.usdz+zip' });
    expect(usdzCall[1].size).toBe(20);
  });

  it('drains the outbox first and stops when edits are not saved', async () => {
    const { calls, deps } = server();
    const flush = vi.fn(async () => {});
    const { s } = steps();
    const run = await runModelExport(P, { flush, getState: () => ({ status: 'offline' }) }, deps, s);
    expect(flush).toHaveBeenCalled();
    expect(run).toEqual({ outcome: 'unsaved' });
    expect(s.checkpoint).not.toHaveBeenCalled();
    expect(calls).toEqual([]);
  });

  it('uses the newest saved version (null) for a member who may not make a checkpoint', async () => {
    const { calls, deps } = server();
    const { s } = steps({}, { status: 'failed', code: 'permission_denied' });
    expect((await runModelExport(P, null, deps, s)).outcome).toBe('done');
    expect(calls[0]!.body).toEqual({ versionId: null });
  });

  it('fails on any other checkpoint failure, building nothing', async () => {
    const { calls, deps } = server();
    const { s } = steps({}, { status: 'failed', code: 'network_failed' });
    expect(await runModelExport(P, null, deps, s)).toEqual({ outcome: 'failed' });
    expect(s.makeFiles).not.toHaveBeenCalled();
    expect(calls).toEqual([]);
  });

  it('refuses a file over 52,428,800 bytes before uploading, and takes one of exactly that size', async () => {
    expect(MODEL_FILE_MAX_BYTES).toBe(52_428_800);
    const big = server();
    const tooBig = steps({ makeFiles: async () => files(10, 52_428_801) });
    expect(await runModelExport(P, null, big.deps, tooBig.s)).toEqual({ outcome: 'too_large' });
    expect(big.calls).toEqual([]);
    expect(tooBig.upload).not.toHaveBeenCalled();
    const edge = server();
    const atLimit = steps({ makeFiles: async () => files(52_428_800, 10) });
    expect((await runModelExport(P, null, edge.deps, atLimit.s)).outcome).toBe('done');
  });

  it('skips a file the version already has, and reports 413 from the server as too large', async () => {
    const { deps } = server({
      start: Response.json({ versionId: V, uploads: { glb: null, usdz: up('usdz') } }),
      complete: Response.json({ error: { code: 'model_too_large' } }, { status: 413 }),
    });
    const { s, upload } = steps();
    expect(await runModelExport(P, null, deps, s)).toEqual({ outcome: 'too_large' });
    expect(upload).toHaveBeenCalledTimes(1);
  });

  it('fails when the start is refused or an upload throws', async () => {
    const refused = server({ start: Response.json({}, { status: 403 }) });
    expect(await runModelExport(P, null, refused.deps, steps().s)).toEqual({ outcome: 'failed' });
    const ok = server();
    const thrower = steps({ upload: (async () => Promise.reject(new Error('x'))) as never });
    expect(await runModelExport(P, null, ok.deps, thrower.s)).toEqual({ outcome: 'failed' });
    expect(ok.calls.map((c) => c.url)).not.toContain(`/api/projects/${P}/exports/model/complete`);
  });
});

const t = (key: MessageKey, params?: Readonly<Record<string, string | number>>) =>
  (en[key] as string).replace(/\{(\w+)\}/g, (_m, k: string) => String(params?.[k] ?? `{${k}}`));

describe('EZD-1014 3D model entry', () => {
  const entryOf = (deps: ExportDeps, toasts: string[], objects: () => unknown = () => new Map()) =>
    exportEntries({
      projectId: P,
      t,
      sync: () => null,
      objects: objects as never,
      toast: (key) => toasts.push(t(key)),
      deps,
    }).find((e) => e.id === 'model_3d')!;

  it('is listed after CAD (DXF), needs a connection, and its messages come with the menu slice', () => {
    const entries = exportEntries({ projectId: P, t, sync: () => null, objects: () => null, toast: () => {} });
    const ids = entries.map((e) => e.id);
    expect(ids.indexOf('model_3d')).toBe(ids.indexOf('cad_dxf') + 1);
    const entry = entries.find((e) => e.id === 'model_3d')!;
    expect(entry.label).toBe('3D model (GLB, USDZ)');
    expect(entry.offlineHint).toBe('Needs connection');
    for (const k of ['model_3d', 'generating_model', 'model_too_large'] as const)
      expect(exportMenuSlice[`office.export_menu.${k}`]).toBe(en[`office.export_menu.${k}`]);
  });

  it('says it is generating, checkpoints without a tick box, and lists both files with Download all', async () => {
    makeCheckpoint.mockResolvedValueOnce({ status: 'empty', versionId: V });
    makeModelFiles.mockResolvedValueOnce(files());
    // The version has both files already (an export of it before), so nothing is uploaded here.
    const { deps } = server({ start: Response.json({ versionId: V, uploads: { glb: null, usdz: null } }) });
    const toasts: string[] = [];
    const result = (await entryOf(deps, toasts).run()) as
      | { title: string; files: unknown; downloadAllLabel: string }
      | undefined;
    expect(toasts).toEqual(['Generating 3D model…']);
    expect(makeCheckpoint).toHaveBeenCalledWith({ projectId: P, capture: expect.any(Function) }, { fetchImpl: deps.fetch });
    expect(makeModelFiles).toHaveBeenCalledTimes(1);
    expect(result?.title).toBe('2 files');
    expect(result?.downloadAllLabel).toBe('Download all');
    expect(result?.files).toEqual(LINKS);
  });

  it('says the model is too large, or that the export failed', async () => {
    makeCheckpoint.mockResolvedValue({ status: 'empty', versionId: V });
    makeModelFiles.mockResolvedValueOnce(files(52_428_801, 1));
    const toasts: string[] = [];
    expect(await entryOf(server().deps, toasts).run()).toBeUndefined();
    expect(toasts).toEqual(['Generating 3D model…', 'The 3D model is over 50 MB, too large to export.']);
    makeModelFiles.mockRejectedValueOnce(new Error('boom'));
    const toasts2: string[] = [];
    expect(await entryOf(server().deps, toasts2).run()).toBeUndefined();
    expect(toasts2).toEqual(['Generating 3D model…', "Couldn't export. Try again."]);
    makeCheckpoint.mockReset();
  });
});

describe('EZD-1014 local Draco files', () => {
  const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
  const sha = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex');

  it("serves the encoder's own wasm and three's glTF Draco decoder from /draco/", () => {
    const encoder = path.join(app, 'node_modules/draco3dgltf/draco_encoder.wasm');
    expect(sha(path.join(app, 'public/draco/draco_encoder.wasm'))).toBe(sha(encoder));
    const three = path.join(app, 'node_modules/three/examples/jsm/libs/draco/gltf');
    for (const f of ['draco_decoder.wasm', 'draco_wasm_wrapper.js'])
      expect(sha(path.join(app, 'public/draco', f)), f).toBe(sha(path.join(three, f)));
  });
});
