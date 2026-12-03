// EZD-2036 (AC-EZD-2036-1; Q-0915 "showing when, who, what and on which object, never the IP address or the event
// details"): one Project history row in words. When: the date and time in Florida time (the company's time zone,
// assumptions EZD-2036). Who: the name copied onto the row when it was written (it outlives a removed member), or
// "System" for a system action. What: the event name in words (field.event.*), else the raw name. Object: the object
// kind in words (office.history.object.*), else the raw kind.
import type { T } from '../../../../../lib/messages/t';
import type { HistoryRow } from '../../../../../server/events/project-history';

export const HISTORY_TIME_ZONE = 'America/New_York';

type Lookup = T<string>;

export type HistoryLine = {
  id: string;
  at: string;
  when: string;
  who: string;
  what: string;
  object: string;
};

// Intl puts a narrow no-break space before AM and PM; the page shows a plain space.
const plain = (s: string): string => s.replace(/[\u202f\u00a0]/g, ' ');

export function historyWhen(
  iso: string,
  timeZone: string = HISTORY_TIME_ZONE,
): { date: string; time: string } {
  const d = new Date(iso);
  return {
    date: plain(
      new Intl.DateTimeFormat('en-US', {
        timeZone,
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      }).format(d),
    ),
    time: plain(
      new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: '2-digit' }).format(d),
    ),
  };
}

function text(
  t: Lookup,
  key: string,
  fallback: string,
  params?: Record<string, string | number>,
): string {
  return t.has(key) ? t(key, params) : fallback;
}

export function historyLine(row: HistoryRow, t: Lookup, timeZone?: string): HistoryLine {
  const { date, time } = historyWhen(row.at, timeZone);
  return {
    id: row.id,
    at: row.at,
    when: text(t, 'office.history.when', `${date} · ${time}`, { date, time }),
    who: row.actorName ?? text(t, 'office.history.system', 'System'),
    what: text(t, `field.event.${row.action}`, row.action),
    object: text(t, `office.history.object.${row.objectType}`, row.objectType),
  };
}

/** The page's address for page n: the first page has no `?page=`. */
export function historyHref(projectId: string, page: number): string {
  const base = `/projects/${encodeURIComponent(projectId)}/history`;
  return page <= 1 ? base : `${base}?page=${page}`;
}
