// EZD-2180 (AC-EZD-2180-1, AC-EZD-2180-3; S11 Permissions "Upload reference, upload new version, Accept/Keep revision: Upload
// references"; audit 2026-12-17 N7): Upload DXF and Upload new version start and finish a DXF drawing (source file
// kind dxf) through the source-file routes, so those routes take Upload references for kind dxf; every other kind
// keeps Edit model. The real permission check runs (can.ts); only the request context, Storage helpers and the
// session client are stubbed. Mock pattern of app/src/server/permissions/can-any.test.ts.
// AC-EZD-2180-3: this file covers the permission allowed and refused; no policy changed (the source_file and sources
// bucket policies never read Edit model or Upload references), so no database test applies
// (vault/build/assumptions/EZD-2180.md). The event is covered in ../references/route.upload.test.ts.
// AC-EZD-2180-4 (the gate passes): the gate's test step runs the app Vitest project, which takes every
// src/**/*.test.ts file, so this file and the event test are in it (last test below).
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PermissionKey } from '../../../../../lib/permissions/catalog';
import type { PermissionContext } from '../../../../../server/permissions/context';

const state = vi.hoisted(() => ({
  ctx: null as unknown,
  fileKind: null as string | null,
}));

vi.mock('../../../../../server/request-context/request-context', () => ({
  getRequestContext: async () => ({
    session: { authUserId: 'auth-1', appUserId: 'user-1', email: 'ezd2180@example.test' },
    tenantId: null,
    permissions: state.ctx,
  }),
}));
vi.mock('../../../../../server/auth/supabase-server', () => ({ createSessionClient: () => ({}) }));
vi.mock('../../../../../server/errors/route-failure', () => ({
  reportRouteFailure: vi.fn(async () => {}),
}));
vi.mock('../../../../../server/storage', async (orig) => ({
  ...(await orig<typeof import('../../../../../server/storage')>()),
  startSourceFileUpload: vi.fn(async () => ({ sourceFile: { id: 'sf-1' }, upload: { url: 'u' } })),
  completeSourceFileUpload: vi.fn(async () => ({ id: 'sf-1' })),
}));
vi.mock('../../../../../server/storage/source-files', async (orig) => ({
  ...(await orig<typeof import('../../../../../server/storage/source-files')>()),
  readSourceFileRefs: vi.fn(async (_db: unknown, ids: readonly string[]) =>
    state.fileKind === null
      ? new Map()
      : new Map([[ids[0]!.toLowerCase(), { projectId: P, kind: state.fileKind, uploaded: false }]]),
  ),
}));

import { completeSourceFileUpload, startSourceFileUpload } from '../../../../../server/storage';
import { readSourceFileRefs } from '../../../../../server/storage/source-files';
import { POST as complete } from '../../../source-files/[id]/complete/route';
import { POST as start } from './route';

const P = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const F = '33333333-3333-4333-8333-333333333333';

const ctxWith = (
  keys: PermissionKey[],
  scope: 'all' | 'listed' = 'all',
  listed: string[] = [],
): PermissionContext => ({
  appUserId: 'user-1',
  membershipId: randomUUID(),
  scope,
  permissions: new Set(keys),
  listedProjectIds: new Set(listed),
});
const FORBIDDEN = { error: { code: 'permission_denied', message_key: 'error.not_authorized' } };

const body = (kind: string, contentType = 'image/vnd.dxf') => ({
  kind,
  originalName: 'A-101.dxf',
  contentType,
  size: 2048,
});
const callStart = (b: unknown, id = P) =>
  start(
    new Request(`http://localhost/api/projects/${id}/source-files`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(b),
    }),
    { params: Promise.resolve({ id }) },
  );
const callComplete = (id = F) =>
  complete(new Request(`http://localhost/api/source-files/${id}/complete`, { method: 'POST' }), {
    params: Promise.resolve({ id }),
  });

const OTHER_KINDS: Array<[string, string]> = [
  ['polycam_dxf', 'image/vnd.dxf'],
  ['polycam_glb', 'model/gltf-binary'],
  ['pdf', 'application/pdf'],
  ['photo', 'image/jpeg'],
  ['image', 'image/png'],
];

describe('EZD-2180 source-file start route: Upload references for a DXF drawing', () => {
  afterEach(() => {
    vi.clearAllMocks();
    state.ctx = null;
    state.fileKind = null;
  });

  it('a member with Upload references and without Edit model starts a DXF drawing', async () => {
    state.ctx = ctxWith(['view_projects', 'upload_references']);
    const res = await callStart(body('dxf'));
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ sourceFile: { id: 'sf-1' }, upload: { url: 'u' } });
    expect(startSourceFileUpload).toHaveBeenCalledWith(
      {},
      { ...body('dxf'), projectId: P, uploadedBy: 'user-1' },
    );
  });

  it('the same member is refused every other kind, before anything is stored', async () => {
    state.ctx = ctxWith(['view_projects', 'upload_references']);
    for (const [kind, type] of OTHER_KINDS) {
      const res = await callStart(body(kind, type));
      expect(res.status, kind).toBe(403);
      expect(await res.json()).toEqual(FORBIDDEN);
    }
    expect(startSourceFileUpload).not.toHaveBeenCalled();
  });

  it('a member with neither key is refused a DXF drawing', async () => {
    state.ctx = ctxWith(['view_projects']);
    const res = await callStart(body('dxf'));
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual(FORBIDDEN);
    expect(startSourceFileUpload).not.toHaveBeenCalled();
  });

  it('Upload references keeps the project scope: a listed member cannot start on an unlisted project', async () => {
    state.ctx = ctxWith(['view_projects', 'upload_references'], 'listed', [OTHER]);
    const res = await callStart(body('dxf'));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({
      error: { code: 'project_not_found', message_key: 'error.project_not_found' },
    });
    state.ctx = ctxWith(['view_projects', 'upload_references'], 'listed', [P]);
    expect((await callStart(body('dxf'))).status).toBe(201);
    expect(startSourceFileUpload).toHaveBeenCalledTimes(1);
  });

  it('Edit model still starts every kind (other routes keep their permission)', async () => {
    state.ctx = ctxWith(['view_projects', 'edit_model']);
    for (const [kind, type] of [['dxf', 'image/vnd.dxf'], ...OTHER_KINDS] as Array<[string, string]>) {
      expect((await callStart(body(kind, type))).status, kind).toBe(201);
    }
  });
});

describe('EZD-2180 source-file complete route: Upload references for a DXF drawing', () => {
  afterEach(() => {
    vi.clearAllMocks();
    state.ctx = null;
    state.fileKind = null;
  });

  it('a member with Upload references and without Edit model finishes a DXF drawing', async () => {
    state.ctx = ctxWith(['view_projects', 'upload_references']);
    state.fileKind = 'dxf';
    const res = await callComplete();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ sourceFile: { id: 'sf-1' } });
    expect(completeSourceFileUpload).toHaveBeenCalledWith({}, F);
  });

  it('the same member is refused any other kind and a file their session cannot read, before stamping', async () => {
    state.ctx = ctxWith(['view_projects', 'upload_references']);
    for (const [kind] of OTHER_KINDS) {
      state.fileKind = kind;
      const res = await callComplete();
      expect(res.status, kind).toBe(403);
      expect(await res.json()).toEqual(FORBIDDEN);
    }
    state.fileKind = null;
    const missing = await callComplete();
    expect(missing.status).toBe(400);
    expect(await missing.json()).toEqual({
      error: { code: 'source_file_not_found', message_key: 'error.invalid_input' },
    });
    expect(completeSourceFileUpload).not.toHaveBeenCalled();
  });

  it('a member with neither key is refused', async () => {
    state.ctx = ctxWith(['view_projects']);
    state.fileKind = 'dxf';
    const res = await callComplete();
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual(FORBIDDEN);
    expect(completeSourceFileUpload).not.toHaveBeenCalled();
  });

  it('Edit model finishes any kind without the extra read', async () => {
    state.ctx = ctxWith(['view_projects', 'edit_model']);
    state.fileKind = 'photo';
    expect((await callComplete()).status).toBe(200);
    expect(readSourceFileRefs).not.toHaveBeenCalled();
    expect(completeSourceFileUpload).toHaveBeenCalledWith({}, F);
  });
});

describe('EZD-2180 gate', () => {
  it('AC-EZD-2180-4 the gate runs these tests: the app Vitest project includes the permission and event files', () => {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const appDir = path.resolve(here, '../../../../../..');
    const config = fs.readFileSync(path.join(appDir, 'vitest.config.mts'), 'utf8');
    expect(config).toContain("include: ['src/**/*.test.{ts,tsx}', 'test-harness/**/*.test.ts']");
    for (const file of [
      path.join(here, 'upload-references.test.ts'),
      path.join(here, '..', 'references', 'route.upload.test.ts'),
    ]) {
      expect(fs.existsSync(file), file).toBe(true);
      expect(path.relative(appDir, file).split(path.sep).join('/')).toMatch(/^src\/.+\.test\.ts$/);
    }
  });
});
