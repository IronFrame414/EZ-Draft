// AC-EZD-2181-4: the Versions panel part of the Rev N item's tests (with client-rev-labels.db.test.ts).
// EZD-2181 (AC-EZD-2181-2; audit 2026-12-17 N9; S13 "pre-permit client sends are 'Version N'; Rev 0 at permit issue;
// changes after that are ... Rev 1, 2"): a Versions panel row of a client send after Rev 0 is titled "Rev N".
import { describe, expect, it } from 'vitest';
import type { VersionRow } from '../../lib/versions/versions';
import { catalogFor } from '../../server/messages/catalog';
import { versionTitle } from './version-title';

const sent: VersionRow = {
  id: '00000000-0000-4000-8000-000000002181',
  label: null,
  cause: 'send',
  isSnapshot: false,
  isSent: true,
  versionNo: 2,
  sentTo: 'Zed Co',
  sentAt: '2026-12-18T15:00:00Z',
  createdAt: '2026-12-18T15:00:00Z',
  author: null,
  parentId: null,
};

const en = catalogFor('office', 'en') as Record<string, unknown>;

describe('EZD-2181 Versions panel title of a client Rev', () => {
  it('AC-EZD-2181-2: a sent row with a client Rev is "Rev 1"', () => {
    expect(versionTitle({ ...sent, revNo: 1 })).toEqual({ key: 'office.versions.rev', params: { n: 1 } });
    expect(en['office.versions.rev']).toBe('Rev {n}');
  });

  it('a sent row before Rev 0 stays "Version 2"', () => {
    expect(versionTitle({ ...sent, revNo: null })).toEqual({ key: 'office.versions.version', params: { n: 2 } });
    expect(versionTitle(sent)).toEqual({ key: 'office.versions.version', params: { n: 2 } });
  });
});
