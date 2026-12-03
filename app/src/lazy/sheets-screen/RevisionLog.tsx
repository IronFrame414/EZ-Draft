'use client';
// EZD-717 (S13 Layout "Inspector: ... Revision log"; Data shown "permit_revision: rev_no, issued_at, description";
// board S13Sheets "Revision log | Rev 0 | 09/29/26 | Permit set | Issued"): the permit set's issued revisions, oldest
// first.
// EZD-736 (Q-0209 "Name and time are saved in the project history"; AC-EZD-736-2; assumptions EZD-736 Settled "shown in
// that Revision log row as 'Acknowledged by {name} · {date and time}'"): under a revision whose responsibility tick was
// recorded, who ticked it and when, in the browser's time zone (`timeZone` fixes it for a test).
// EZD-718 (S13 Controls "Revision log row | Inspector | Rev (or Version), date, description or sheets, status
// (Issued/Draft). | Note line under draft rev."; board S13Sheets "Rev 1 | A3.0, A4.0 | Draft"; S13 Validation
// "Numbering"; vault/build/assumptions/EZD-718.md Settled "Revision log rows"): one row per Version N client send
// before Rev 0 and per Rev N after (Issued for a department issue, Sent for a client send), then, once Rev 0 is
// issued, the draft row: the next number, the sheets carrying its clouds and the note line (Edit model, plus the lock,
// types it; the next send stores it as the revision's description).
import { useState, type ReactElement } from 'react';
import { useT } from '../../lib/messages';
import { revisionDescription } from '../../lib/sheets/revisions';
import { revisionLogRows } from '../../lib/sheets/revision-log';
import { REVISION_NOTE_MAX } from '@ezdraft/geometry';
import { useSheetsScreen } from './use-sheets-screen';
import type { SheetsScreen } from './sheets-screen-store';
import styles from './SheetsScreen.module.css';

function NoteLine({
  screen,
  note,
  rev,
  canEdit,
}: {
  screen: SheetsScreen;
  note: string;
  rev: number;
  canEdit: boolean;
}): ReactElement | null {
  const t = useT();
  // The typed text until it is saved on leaving the field; a new revision or saved note starts it again.
  const [typed, setTyped] = useState<{ rev: number; base: string; text: string } | null>(null);
  const text = typed !== null && typed.rev === rev && typed.base === note ? typed.text : note;
  if (!canEdit)
    return note === '' ? null : (
      <p className={styles.checkDetail} data-testid="revision-note">
        {note}
      </p>
    );
  return (
    <input
      type="text"
      className={styles.revisionNote}
      data-testid="revision-note"
      aria-label={t('office.revision_log.note_placeholder')}
      placeholder={t('office.revision_log.note_placeholder')}
      maxLength={REVISION_NOTE_MAX}
      value={text}
      onChange={(e) => setTyped({ rev, base: note, text: e.target.value })}
      onBlur={() => {
        if (typed !== null) screen.setRevisionNote(typed.text);
        setTyped(null);
      }}
    />
  );
}

export function RevisionLog({
  screen,
  canEdit = false,
  timeZone,
}: {
  screen: SheetsScreen;
  canEdit?: boolean;
  timeZone?: string;
}): ReactElement | null {
  const t = useT();
  const state = useSheetsScreen(screen);
  const issue = state.issue;
  if (issue.load !== 'ready') return null;
  const revision = state.revision;
  const rows = revisionLogRows({
    revisions: issue.revisions,
    versions: issue.versions,
    draftSheets: revision.sheets,
  });
  return (
    <section
      className={styles.checklist}
      data-testid="revision-log"
      aria-labelledby="revision-log-title"
    >
      <h2 className={styles.checklistTitle} id="revision-log-title">
        {t('office.revision_log.title')}
      </h2>
      {rows.length === 0 ? (
        <p className={styles.checklistNote}>{t('office.revision_log.empty')}</p>
      ) : (
        <ul className={styles.checklistRows}>
          {rows.map((r) => {
            if (r.kind === 'version')
              return (
                <li key={`v${r.no}`} className={styles.revisionRow} data-testid={`version-${r.no}`}>
                  <span className={styles.checkTitle}>
                    {t('office.revision_log.version', { n: r.no })}
                  </span>
                  <span className={styles.checkDetail}>{r.date}</span>
                  <span className={styles.checkDetail} />
                  <span className={styles.revisionStatus}>{t('office.revision_log.sent')}</span>
                </li>
              );
            if (r.kind === 'rev') {
              const sheets = revision.sentSheets[r.no] ?? [];
              // EZD-736: who ticked the responsibility box for this revision, and when.
              const ack = issue.revisions.find((x) => x.revNo === r.no);
              const description =
                r.description ??
                (sheets.length > 0
                  ? sheets.join(', ')
                  : revisionDescription({ revNo: r.no, description: null }));
              return (
                <li
                  key={`r${r.no}`}
                  className={styles.revisionRow}
                  data-testid={`revision-${r.no}`}
                >
                  <span className={styles.checkTitle}>
                    {t('office.revision_log.rev', { n: r.no })}
                  </span>
                  <span className={styles.checkDetail}>{r.date}</span>
                  <span className={styles.checkDetail}>{description}</span>
                  <span className={styles.revisionStatus}>
                    {t(
                      r.status === 'sent'
                        ? 'office.revision_log.sent'
                        : 'office.revision_log.issued',
                    )}
                  </span>
                  {ack?.acknowledgedBy && ack.acknowledgedAt ? (
                    <span
                      className={styles.revisionAcknowledged}
                      data-testid={`revision-${r.no}-acknowledged`}
                    >
                      {t('office.revision_log.acknowledged', {
                        name: ack.acknowledgedBy,
                        at: acknowledgedDateTime(ack.acknowledgedAt, timeZone),
                      })}
                    </span>
                  ) : null}
                </li>
              );
            }
            return (
              <li key={`d${r.no}`} className={styles.revisionDraft} data-testid="revision-draft">
                <div className={styles.revisionRow}>
                  <span className={styles.checkTitle}>
                    {t('office.revision_log.rev', { n: r.no })}
                  </span>
                  <span className={styles.checkDetail} data-testid="revision-draft-sheets">
                    {r.sheets.join(', ')}
                  </span>
                  <span className={styles.checkDetail} />
                  <span className={styles.revisionDraftStatus}>
                    {t('office.revision_log.draft')}
                  </span>
                </div>
                <NoteLine screen={screen} note={revision.note} rev={r.no} canEdit={canEdit} />
              </li>
            );
          })}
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
