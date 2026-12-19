// EZD-2184 (AC-EZD-2184-1, -3; audit 2026-12-17 N13; S15i states W30). Expected values: late = the newest
// success is older than twice its schedule; the nightly file copy runs every 24 hours (late after 48 h), the
// database dump weekly (late after 14 days, 336 h); pill text "Older than its schedule" (S15i states W30).
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MessagesProvider } from '../../../lib/messages';
import {
  BACKUP_SCHEDULE_HOURS,
  isBackupLate,
  type BackupRow,
  type BackupStatus,
} from '../../../lib/system-status/system-status';
import { catalogFor } from '../../../server/messages/catalog';
import { BackupsBody } from './StatusCards';

const html = (node: ReactNode) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en')}>
      {node}
    </MessagesProvider>,
  );

const NOW = Date.parse('2026-12-18T12:00:00Z');
const H = 3_600_000;
const row = (hoursAgo: number): BackupRow => ({
  finishedAt: new Date(NOW - hoursAgo * H).toISOString(),
  bytesCopied: 1000,
  location: null,
});
const data = (filesAgo: number | null, dumpAgo: number | null): BackupStatus => ({
  files: filesAgo === null ? null : row(filesAgo),
  dbDump: dumpAgo === null ? null : row(dumpAgo),
  restoreDrill: null,
});
const pills = (m: string) => m.match(/Older than its schedule/g)?.length ?? 0;

describe('EZD-2184 late backup pill', () => {
  it('schedules are a day for the file copy and a week for the dump', () => {
    expect(BACKUP_SCHEDULE_HOURS).toEqual({ files: 24, dbDump: 168 });
  });

  it('late only when older than twice the schedule', () => {
    expect(isBackupLate(null, 24, NOW)).toBe(false);
    expect(isBackupLate(row(10), 24, NOW)).toBe(false);
    expect(isBackupLate(row(48), 24, NOW)).toBe(false);
    expect(isBackupLate(row(49), 24, NOW)).toBe(true);
    expect(isBackupLate(row(200), 168, NOW)).toBe(false);
    expect(isBackupLate(row(336), 168, NOW)).toBe(false);
    expect(isBackupLate(row(337), 168, NOW)).toBe(true);
  });

  // AC-EZD-2184-1: the late pill on the backup rows; AC-EZD-2184-3: the tests below cover late and on-time
  // backups (on time, late file copy, late dump). AC-EZD-2184-4: they run in the gate's unit tests
  // (scripts/check.mjs), so the gate passes only when they do.
  it('on-time backups show no pill', () => {
    const m = html(<BackupsBody data={data(20, 100)} now={NOW} timeZone="UTC" />);
    expect(pills(m)).toBe(0);
    expect(m).not.toContain('data-testid="system-status-backup-files-late"');
    expect(m).not.toContain('data-testid="system-status-backup-db-dump-late"');
  });

  it('a late file copy shows the amber pill on its row only', () => {
    const m = html(<BackupsBody data={data(50, 100)} now={NOW} timeZone="UTC" />);
    expect(pills(m)).toBe(1);
    const pill =
      /<span data-testid="system-status-backup-files-late" class="([^"]*)"[^>]*>([\s\S]*?)<\/span>/.exec(
        m,
      );
    expect(pill).not.toBeNull();
    expect(pill![1]).toMatch(/pill/);
    expect(pill![1]).toMatch(/late/);
    expect(pill![2]).toContain('Older than its schedule');
    expect(m).not.toContain('data-testid="system-status-backup-db-dump-late"');
  });

  it('a late database dump shows the pill; a copy that never ran shows none', () => {
    const m = html(<BackupsBody data={data(null, 400)} now={NOW} timeZone="UTC" />);
    expect(pills(m)).toBe(1);
    expect(m).toContain('data-testid="system-status-backup-db-dump-late"');
    expect(m).not.toContain('data-testid="system-status-backup-files-late"');
  });

  // AC-EZD-2184-2: the text is in the message catalog; office screens are English only (no Spanish office keys:
  // SPANISH_NAMESPACES; vault/build/assumptions/EZD-2184.md records the wording as decided under the delegation).
  it('the pill text is in the English catalog', () => {
    expect(catalogFor('office', 'en')['office.system_status.backup_late']).toBe(
      'Older than its schedule',
    );
  });
});
