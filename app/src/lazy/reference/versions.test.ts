// EZD-908 (S11 Upload new version; S11 States "New version received: "New rev" badge"; AC-EZD-908-1;
// vault/build/assumptions/EZD-908.md Settled "Upload new version" ("Arch rev {X} · {Mon D}", newest first, the letter
// prefilled to the next one), "What a new version copies", "New rev badge and the review pill" (shows while a version
// newer than the current one has no decision), "From [Architect]" ("From {name} · received {today/date} {time}",
// "Received …" alone with no name; prefilled from the previous version)). Expected values come from those rows; the
// dates are fixed in UTC.
import { describe, expect, it, vi } from 'vitest';
import { createFakeTus } from '../../../test-utils/storage/fake-tus';
import { catalogFor } from '../../server/messages/catalog';
import { createT } from '../../lib/messages/t';
import { carryConvertStatus, carryLayerState } from '../../server/references/reference-versions';
import { receivedLine, versionText } from './ReferenceVersions';
import {
  hasNewRevision,
  nextUpload,
  referencesOf,
  uploadVersion,
  versionRowsOf,
  VersionUploadError,
  type ReferenceVersionRow,
} from './versions';

const t = createT('en', catalogFor('office', 'en') as never) as unknown as Parameters<
  typeof versionText
>[1];

const B: ReferenceVersionRow = {
  id: 'b',
  referenceId: 'b',
  versionNo: 1,
  isCurrent: true,
  status: 'ready',
  revLabel: 'B',
  sourceName: 'Smith Architects',
  decision: null,
  receivedAt: '2026-09-22T14:00:00Z',
};
const C: ReferenceVersionRow = {
  ...B,
  id: 'c',
  versionNo: 2,
  isCurrent: false,
  revLabel: 'C',
  sourceName: null,
  receivedAt: '2026-10-11T15:05:00Z',
};

describe('EZD-908 Files tab versions', () => {
  it('groups the route rows by reference, versions newest first', () => {
    const other = { ...B, id: 'x', referenceId: 'x', revLabel: 'A' };
    const rows = versionRowsOf({
      references: [B, C, other, { id: 7, status: 'ready' }],
      converting: [],
    });
    expect(rows).toHaveLength(3);
    expect(referencesOf(rows).map((g) => [g.referenceId, g.versions.map((v) => v.id)])).toEqual([
      ['b', ['c', 'b']],
      ['x', ['x']],
    ]);
  });

  it('a row from before versions is its own current version 1', () => {
    const [row] = versionRowsOf({ references: [{ id: 'old', status: 'ready' }], converting: [] });
    expect(row).toMatchObject({
      referenceId: 'old',
      versionNo: 1,
      isCurrent: true,
      decision: null,
    });
  });

  it('"New rev" shows while a newer ready version has no decision', () => {
    expect(hasNewRevision([B, C])).toBe(true);
    expect(hasNewRevision([B, { ...C, decision: 'kept' }])).toBe(false);
    expect(hasNewRevision([B, { ...C, status: 'failed' }])).toBe(false);
    expect(hasNewRevision([B])).toBe(false);
  });

  it('the dialog starts with the letter after the newest version and the last From name', () => {
    expect(nextUpload([B])).toEqual({ revLabel: 'C', sourceName: 'Smith Architects' });
    expect(nextUpload([C, B])).toEqual({ revLabel: 'D', sourceName: 'Smith Architects' });
    expect(nextUpload([{ ...B, sourceName: null }])).toEqual({ revLabel: 'C', sourceName: '' });
  });

  it('a version reads "Arch rev {X} · {Mon D}"', () => {
    expect(versionText(C, t, 'UTC')).toBe('Arch rev C · Oct 11');
    expect(versionText(B, t, 'UTC')).toBe('Arch rev B · Sep 22');
  });

  it('the received line names who it is from, and says today for today', () => {
    const later = new Date('2026-12-01T12:00:00Z');
    expect(receivedLine(B, t, later, 'UTC')).toBe(
      'From Smith Architects · received Sep 22 2:00 PM',
    );
    expect(receivedLine(C, t, later, 'UTC')).toBe('Received Oct 11 3:05 PM');
    const sameDay = new Date('2026-10-11T20:00:00Z');
    expect(receivedLine(C, t, sameDay, 'UTC')).toBe('Received today 3:05 PM');
    expect(receivedLine({ ...C, receivedAt: null }, t, later, 'UTC')).toBeNull();
  });
});

describe('EZD-908 what a new version copies', () => {
  const previous = [
    { name: 'A-WALL', color: '#ffffff', visible: true, count: 9, converted: true },
    { name: 'A-DOOR', color: '#00ff00', visible: false, count: 2, converted: false },
  ];
  const next = [
    { name: 'A-WALL', color: '#ffffff', visible: true, count: 10, converted: false },
    { name: 'A-DOOR', color: '#00ff00', visible: true, count: 3, converted: false },
    { name: 'A-NEW', color: '#ff0000', visible: true, count: 1, converted: false },
  ];

  it('same-named layers keep visibility, colour and converted; a new layer starts as the file has it', () => {
    expect(carryLayerState(previous, next)).toEqual([
      { name: 'A-WALL', color: '#ffffff', visible: true, count: 10, converted: true },
      { name: 'A-DOOR', color: '#00ff00', visible: false, count: 3, converted: false },
      { name: 'A-NEW', color: '#ff0000', visible: true, count: 1, converted: false },
    ]);
    expect(carryLayerState(null, next)).toEqual(next);
  });

  it('convert_status keeps the entries of layers the new file still has', () => {
    expect(carryConvertStatus({ 'A-WALL': 'done', 'A-GONE': 'done' }, next)).toEqual({
      'A-WALL': 'done',
    });
    expect(carryConvertStatus([], next)).toEqual({});
  });
});

describe('EZD-908 uploadVersion', () => {
  const file = Object.assign(new Blob(['0\nEOF\n']), { name: 'architect-plan-c.dxf' });

  // The app routes are stubbed and the signed upload goes to the in-memory TUS server (CLAUDE.md rule 5).
  function stub(statuses: { start?: number; complete?: number; version?: number } = {}) {
    const calls: Array<{ url: string; body: unknown }> = [];
    const tus = createFakeTus();
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (!url.startsWith('/api/')) return tus.fetchImpl(input, init);
      calls.push({ url, body: typeof init?.body === 'string' ? JSON.parse(init.body) : null });
      if (url.endsWith('/source-files')) {
        return Response.json(
          {
            sourceFile: { id: 'sf-1' },
            upload: {
              bucket: 'sources',
              path: 't/p/sf-1',
              token: 'tok',
              url: 'https://storage.test/sign/1',
            },
          },
          { status: statuses.start ?? 201 },
        );
      }
      if (url.endsWith('/complete')) return Response.json({}, { status: statuses.complete ?? 200 });
      if (url.endsWith('/versions')) {
        return Response.json({ jobId: 'job-1' }, { status: statuses.version ?? 202 });
      }
      return new Response(null, { status: 404 });
    }) as typeof fetch;
    return { calls, fetchImpl };
  }

  it('sends the file as a DXF drawing, then asks for the new version with the letter and From name', async () => {
    const { calls, fetchImpl } = stub();
    const jobId = await uploadVersion({
      projectId: 'p',
      referenceId: 'b',
      file,
      revLabel: 'C',
      sourceName: '  Smith Architects ',
      fetchImpl,
      retryDelaysMs: [0],
    });
    expect(jobId).toBe('job-1');
    expect(calls[0]).toEqual({
      url: '/api/projects/p/source-files',
      body: {
        kind: 'dxf',
        originalName: 'architect-plan-c.dxf',
        contentType: 'image/vnd.dxf',
        size: file.size,
      },
    });
    expect(calls.some((c) => c.url === '/api/source-files/sf-1/complete')).toBe(true);
    expect(calls.at(-1)).toEqual({
      url: '/api/projects/p/references/b/versions',
      body: { sourceFileId: 'sf-1', revLabel: 'C', sourceName: 'Smith Architects' },
    });
  });

  it('leaves out a blank From name', async () => {
    const { calls, fetchImpl } = stub();
    await uploadVersion({
      projectId: 'p',
      referenceId: 'b',
      file,
      revLabel: 'C',
      sourceName: ' ',
      fetchImpl,
      retryDelaysMs: [0],
    });
    expect(calls.at(-1)?.body).toEqual({ sourceFileId: 'sf-1', revLabel: 'C' });
  });

  it('a refusal is not_authorized; anything else is upload_failed', async () => {
    await expect(
      uploadVersion({
        projectId: 'p',
        referenceId: 'b',
        file,
        revLabel: 'C',
        sourceName: '',
        fetchImpl: stub({ version: 403 }).fetchImpl,
        retryDelaysMs: [0],
      }),
    ).rejects.toEqual(new VersionUploadError('not_authorized'));
    await expect(
      uploadVersion({
        projectId: 'p',
        referenceId: 'b',
        file,
        revLabel: 'C',
        sourceName: '',
        fetchImpl: stub({ start: 500 }).fetchImpl,
        retryDelaysMs: [0],
      }),
    ).rejects.toMatchObject({ code: 'upload_failed' });
  });
});

// EZD-910: a saved Keep or Accept tells the Files tab's list to read the versions again.
describe('EZD-910 versions changed', () => {
  it('calls each listener until it unsubscribes', async () => {
    const { onVersionsChanged, versionsChanged } = await import('./versions');
    const a = vi.fn();
    const b = vi.fn();
    const stopA = onVersionsChanged(a);
    const stopB = onVersionsChanged(b);
    versionsChanged();
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(1);
    stopA();
    versionsChanged();
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(2);
    stopB();
  });
});
