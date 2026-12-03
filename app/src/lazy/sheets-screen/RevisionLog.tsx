'use client';
// EZD-717 (S13 Layout "Inspector: ... Revision log"; Data shown "permit_revision: rev_no, issued_at, description";
// board S13Sheets "Revision log | Rev 0 | 09/29/26 | Permit set | Issued"): the permit set's issued revisions, oldest
// first. The draft row and its changed sheets (board "Rev 1 | A3.0, A4.0 | Draft") come with EZD-718's clouds.
// EZD-736 (Q-0209 "Name and time are saved in the project history"; AC-EZD-736-2; assumptions EZD-736 Settled "shown in
// that Revision log row as 'Acknowledged by {name} · {date and time}'"): under a revision whose responsibility tick was
// recorded, who ticked it and when, in the browser's time zone (`timeZone` fixes it for a test).
import type { ReactElement } from 'react';
import { useT } from '../../lib/messages';
import { revisionDate, revisionDescription } from '../../lib/sheets/revisions';
import { useSheetsScreen } from './use-sheets-screen';
import type { SheetsScreen } from './sheets-screen-store';
import styles from './SheetsScreen.module.css';

export function RevisionLog({
  screen,
  timeZone,
}: {
  screen: SheetsScreen;
  timeZone?: string;
}): ReactElement | null {
  const t = useT();
  const issue = useSheetsScreen(screen).issue;
  if (issue.load !== 'ready') return null;
  const rows = [...issue.revisions].sort((a, b) => a.revNo - b.revNo);
  return (
    <section className={styles.checklist} data-testid="revision-log" aria-labelledby="revision-log-title">
      <h2 className={styles.checklistTitle} id="revision-log-title">
        {t('office.revision_log.title')}
      </h2>
      {rows.length === 0 ? (
        <p className={styles.checklistNote}>{t('office.revision_log.empty')}</p>
      ) : (
        <ul className={styles.checklistRows}>
          {rows.map((r) => (
            <li key={r.id} className={styles.revisionRow} data-testid={`revision-${r.revNo}`}>
              <span className={styles.checkTitle}>{t('office.revision_log.rev', { n: r.revNo })}</span>
              <span className={styles.checkDetail}>{revisionDate(r.issuedAt)}</span>
              <span className={styles.checkDetail}>{revisionDescription(r)}</span>
              <span className={styles.revisionStatus}>{t('office.revision_log.issued')}</span>
              {r.acknowledgedBy && r.acknowledgedAt ? (
                <span className={styles.revisionAcknowledged} data-testid={`revision-${r.revNo}-acknowledged`}>
                  {t('office.revision_log.acknowledged', {
                    name: r.acknowledgedBy,
                    at: acknowledgedDateTime(r.acknowledgedAt, timeZone),
                  })}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// EZD-736 (assumptions EZD-736 Settled "Acknowledged by {name} · {date and time}"): the tick's date and time as the
// Revision log shows it, MM/DD/YY h:mm AM/PM in the time zone given (the browser's when none is), so a test can fix
// it. Kept here, not in lib/sheets/revisions, so the settings pages that read revisions do not carry it (Q-0814).
export function acknowledgedDateTime(at: string, timeZone?: string): string {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-US', {
    month: '2-digit',
    day: '2-digit',
    year: '2-digit',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
    ...(timeZone === undefined ? {} : { timeZone }),
  }).formatToParts(d);
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('month')}/${get('day')}/${get('year')} ${get('hour')}:${get('minute')} ${get('dayPeriod').toUpperCase()}`;
}
