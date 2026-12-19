// EZD-122 (board S20 left panel; Q-0700 05 "Versions labels and panel"): a version row's title and its date, pure.
// EZD-1106 (S11 Budgets "editor before its lazy parts 500 KB"; CLAUDE.md rule 11): moved here from versions-list.ts,
// which re-exports them, so the versions feature (in the editor's first download) carries the title and not the
// panel's grouping and cause lines.
import type { MessageParams } from '../../lib/messages/types';
import type { VersionRow } from '../../lib/versions/versions';
import type { MessageKey } from '../../server/messages/catalog';

const plain = (s: string) => s.replace(new RegExp('[\\u202f\\u00a0]', 'g'), ' ');

// "Oct 10" and "4:12 PM" in the viewer's time zone (or the one given, for tests).
export function versionDate(iso: string, timeZone?: string): { date: string; time: string } {
  const d = new Date(iso);
  return {
    date: plain(
      new Intl.DateTimeFormat('en-US', { timeZone, month: 'short', day: 'numeric' }).format(d),
    ),
    time: plain(
      new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: '2-digit' }).format(d),
    ),
  };
}

export type Text = { key: MessageKey; params?: MessageParams } | { text: string };

// The row's title: "Version N" ("Rev N" for a client send after Rev 0, EZD-2181), the snapshot name, or
// "Oct 10 · 4:12 PM".
export function versionTitle(row: VersionRow, timeZone?: string): Text {
  if (row.isSent && typeof row.revNo === 'number')
    return { key: 'office.versions.rev', params: { n: row.revNo } };
  if (row.isSent && row.versionNo !== null)
    return { key: 'office.versions.version', params: { n: row.versionNo } };
  if (row.isSnapshot && row.label !== null) return { text: row.label };
  const { date, time } = versionDate(row.createdAt, timeZone);
  return { key: 'office.versions.when', params: { date, time } };
}
