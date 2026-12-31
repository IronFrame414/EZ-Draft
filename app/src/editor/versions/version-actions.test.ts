// EZD-3081: the Versions feature's Revert, Name snapshot and cleanup save calls load with lazy/versions, out of the
// editor first load (EZD-2080 R1, CLAUDE.md rule 11); they behave as they did in features/versions.tsx.
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { VersionRow } from '../../lib/versions/versions';
import { revertVersion, saveCleanupChoices, snapshotVersion, versionErrorKey } from './version-actions';

const ROW: VersionRow = {
  id: 'v1',
  label: 'Before demo',
  cause: null,
  isSnapshot: true,
  isSent: false,
  versionNo: null,
  sentTo: null,
  sentAt: null,
  createdAt: '2026-12-01T15:00:00Z',
  author: null,
  parentId: null,
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

afterEach(() => vi.unstubAllGlobals());

describe('EZD-3081 version actions load with lazy/versions', () => {
  it('lazy/versions gives the feature its calls', async () => {
    const m = await import('../../lazy/versions');
    expect(typeof m.revertVersion).toBe('function');
    expect(typeof m.snapshotVersion).toBe('function');
    expect(typeof m.saveCleanupChoices).toBe('function');
    expect(m.versionErrorKey('stale_lock_epoch')).toBe('error.stale_lock_epoch');
  });

  it('the versions feature no longer carries the calls or the version title code itself', () => {
    const src = readFileSync(new URL('../features/versions.tsx', import.meta.url), 'utf8');
    expect(src).not.toMatch(/\bpostRevert\b|\bpostSnapshot\b|version-title'|version-actions'/);
  });

  it('maps each refusal code to its text, anything else to the action failed text', () => {
    expect(versionErrorKey('permission_denied')).toBe('error.not_authorized');
    expect(versionErrorKey('version_not_found')).toBe('error.version_not_found');
    expect(versionErrorKey('version_not_working')).toBe('error.version_not_working');
    expect(versionErrorKey('invalid_object')).toBe('error.invalid_input');
    expect(versionErrorKey('network_failed')).toBe('office.versions.action_failed');
  });

  it("Revert posts the lock epoch and the row's title as the label, and gives the new version's id", async () => {
    const fetchMock = vi.fn(async () => json(200, { version: { id: 'v9' } }));
    vi.stubGlobal('fetch', fetchMock);
    const r = await revertVersion('p1', ROW, 4, () => 'unused');
    expect(r).toEqual({ ok: true, id: 'v9' });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain('/versions/v1/revert');
    expect(JSON.parse(String(init.body))).toEqual({ lockEpoch: 4, label: 'Before demo' });
  });

  it('a refused snapshot gives its code and text; a refused cleanup save its text', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(409, { error: { code: 'stale_lock_epoch' } })));
    const r = await snapshotVersion('p1', 'v1', 'Kitchen done');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.key).toBe(versionErrorKey(r.code));
    const key = await saveCleanupChoices('p1', { lockEpoch: 1, keep: [], remove: ['v1'] });
    expect(key).not.toBeNull();
  });
});
