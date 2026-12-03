'use client';
// EZD-717 (S13 Controls "Issue Rev n | Inspector footer (primary) | Runs the code check, generates the PDF, freezes
// the version, numbers the revision, updates revision blocks. Result shows the PDF link with Copy link. | Disabled
// while a gate is open. Hidden without Issue permit sets (Rev 0) or Issue revisions (Rev 1+)"; S13 States "Generating
// PDF: background job; Issue button shows progress until the PDF link appears"; board S13Sheets inspector footer
// "Issue Rev 1", "Copy link", the PDF's file name): the Issue button. The state is the screen store's (issue()).
// Wording off the board: vault/build/assumptions/EZD-717.md.
// EZD-722 (S13 States "Blocked: gate open; Issue disabled with reason", "Offline: Issue disabled with a 'Needs
// connection' note", "Permission denied: ... hides Issue"): under the disabled button, the open gates by their
// checklist row names, and offline the "Needs connection" note. Both are the button's description. The notes live
// inside the footer, so a member without the permission sees none of them. Wording: assumptions EZD-722.
// EZD-736 (Q-0209 "Before every PDF export and every permit issue the user ticks ..."; AC-EZD-736-1; assumptions EZD-736
// Settled "Issue: checkbox and sentence just above the Issue button, disabled until ticked"; "The box starts unticked
// every time"): the responsibility box above the button. Issue stays disabled until it is ticked; pressing Issue clears
// it, so the next issue asks again. The issue sends acknowledged: true (the screen store).
import { useEffect, useId, useState, type ReactElement } from 'react';
import { Icon } from '../../components/icon/Icon';
import { ResponsibilityBox } from '../../components/shell/ResponsibilityBox';
import { useT } from '../../lib/messages';
import { useOnline } from '../../lib/network';
import { CHECKLIST_ROWS, type ChecklistRowId } from '../../lib/sheets/issue-checklist';
import type { MessageKey } from '../../server/messages/catalog';
import touch from '../../styles/touch.module.css';
import { useSheetsScreen } from './use-sheets-screen';
import type { SheetsScreen } from './sheets-screen-store';
import styles from './SheetsScreen.module.css';

export function IssueButton({ screen }: { screen: SheetsScreen }): ReactElement | null {
  return <IssueFooter screen={screen} online={useOnline()} />;
}

// The gate rows' names, in checklist order; ids the checklist does not know are left out.
function gateNames(t: ReturnType<typeof useT>, gates: readonly string[]): string {
  return CHECKLIST_ROWS.filter((id: ChecklistRowId) => gates.includes(id) && id !== 'renders')
    .map((id) => t(`office.issue_checklist.row.${id}` as MessageKey))
    .join(', ');
}

// EZD-736 (AC-EZD-736-1): Issue is pressable only with every gate clear, nothing running, a connection and the
// responsibility box ticked.
export function issueDisabled(s: { blocked: boolean; working: boolean; online: boolean; ticked: boolean }): boolean {
  return s.blocked || s.working || !s.online || !s.ticked;
}

// EZD-722: the footer with the connection given (IssueButton reads the browser's), so a test can render it offline.
export function IssueFooter({
  screen,
  online,
}: {
  screen: SheetsScreen;
  online: boolean;
}): ReactElement | null {
  const t = useT();
  const state = useSheetsScreen(screen);
  const issue = state.issue;
  const [copied, setCopied] = useState(false);
  const [ticked, setTicked] = useState(false);
  const reasonId = useId();
  const offlineId = useId();
  // A read that failed while offline is tried again once the connection is back.
  useEffect(() => {
    if (online && screen.get().issue.load === 'failed') void screen.reloadIssue();
  }, [online, screen]);
  if (issue.load !== 'ready' || !issue.canIssue) return null;
  const run = issue.run;
  const working = run.kind === 'issuing' || run.kind === 'generating';
  const blocked = state.checklist === null || state.checklist.blocked;
  // The checklist's open gates; else the gates the server named when it refused the issue (a code check not run, or
  // one run at issue that found open warnings).
  const reason =
    !working && state.checklist !== null && state.checklist.blocked
      ? gateNames(t, state.checklist.gates)
      : run.kind === 'blocked'
        ? gateNames(t, run.gates)
        : '';
  const described = [reason !== '' ? reasonId : null, !online ? offlineId : null]
    .filter(Boolean)
    .join(' ');
  const label =
    run.kind === 'issuing'
      ? t('office.issue.issuing', { n: run.rev })
      : run.kind === 'generating'
        ? t('office.issue.generating', { percent: run.percent })
        : t('office.issue.button', { n: issue.nextRev });

  const copy = (link: string) => {
    const clip = typeof navigator === 'undefined' ? undefined : navigator.clipboard;
    void clip?.writeText(link).then(
      () => setCopied(true),
      () => setCopied(false),
    );
  };

  return (
    <section className={styles.issue} data-testid="issue-footer">
      <ResponsibilityBox
        label={t('office.issue.acknowledge')}
        checked={ticked}
        disabled={working}
        onChange={setTicked}
        testId="issue-acknowledge"
      />
      <button
        type="button"
        className={`${styles.issueButton} ${touch.target}`}
        data-testid="issue-button"
        disabled={issueDisabled({ blocked, working, online, ticked })}
        aria-busy={working}
        aria-describedby={described === '' ? undefined : described}
        onClick={() => {
          if (!ticked) return;
          setCopied(false);
          setTicked(false);
          void screen.issue();
        }}
      >
        <Icon name="verified_user" size={18} />
        {label}
      </button>
      {reason !== '' ? (
        <p className={styles.checklistNote} id={reasonId} data-testid="issue-blocked-reason">
          {t('office.issue.blocked_reason', { gates: reason })}
        </p>
      ) : null}
      {!online ? (
        <p
          className={styles.checklistNote}
          id={offlineId}
          role="status"
          data-testid="issue-offline"
        >
          <Icon name="cloud_off" size={16} />
          {t('office.issue.needs_connection')}
        </p>
      ) : null}
      {run.kind === 'generating' ? (
        <progress
          className={styles.issueProgress}
          data-testid="issue-progress"
          max={100}
          value={run.percent}
          aria-label={label}
        />
      ) : null}
      {run.kind === 'done' ? (
        <div className={styles.issueResult} role="status" data-testid="issue-result">
          <span>{t('office.issue.issued', { n: run.rev })}</span>
          {run.file !== null ? (
            <>
              <a className={styles.issueFile} href={run.file.link} data-testid="issue-pdf-link">
                {run.file.name}
              </a>
              <button
                type="button"
                className={`${styles.checkLink} ${touch.target}`}
                data-testid="issue-copy-link"
                onClick={() => copy(run.file!.link)}
              >
                <Icon name="content_copy" size={16} />
                {copied ? t('office.issue.copied') : t('office.issue.copy_link')}
              </button>
            </>
          ) : null}
        </div>
      ) : null}
      {run.kind === 'pdf_failed' ? (
        <p className={styles.checklistNote} role="alert" data-testid="issue-pdf-failed">
          {t('office.issue.issued', { n: run.rev })} · {t('office.issue.pdf_failed')}
        </p>
      ) : null}
      {run.kind === 'blocked' ? (
        <p className={styles.checklistNote} role="alert" data-testid="issue-blocked">
          {t('office.issue_checklist.blocked')}
        </p>
      ) : null}
      {run.kind === 'unsaved' ? (
        <p className={styles.checklistNote} role="alert" data-testid="issue-unsaved">
          {t('office.issue.unsaved')}
        </p>
      ) : null}
      {run.kind === 'failed' ? (
        <p className={styles.checklistNote} role="alert" data-testid="issue-failed">
          {t('office.issue.failed')}
        </p>
      ) : null}
    </section>
  );
}
