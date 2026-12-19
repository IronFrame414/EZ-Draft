'use client';
// EZD-716 (S13 Controls "Issue checklist row: Shows gate or warning status with detail; link (Review / Open) to fix.
// Green check, amber warning, red gate"; "Code check accept-with-note: Lists open code warnings; each can be accepted
// with a note"; board S13Sheets inspector; AC-EZD-716-1): the issue checklist. Its rows and the block come from the
// server (lib/sheets/issue-checklist); this only words them. Review on the code check row opens the code check results
// (EZD-612's list and its accept-with-note) over the sheet canvas; Open goes where the item is fixed (the plan, or the
// company title block). Wording off the board: assumptions EZD-716.
// EZD-724 (S13 Decision 3; board S13Sheets "All dimensions typed" row with Show and Dismiss; AC-EZD-724-1): Show goes to
// the plan; Dismiss hides the row for the set (screen.dismissDimensions) and is shown only to a member who may edit
// the model and holds the lock (`canEdit`).
import { appNavigate } from '../../lib/nav/app-navigate';
import { useEffect, useState, type ReactElement } from 'react';
import { Icon } from '../../components/icon/Icon';
import { useT } from '../../lib/messages';
import { CODE_EDITIONS, type CodeEdition } from '../../lib/code-edition/editions';
import type { ChecklistRow, ChecklistRowId, RowStatus } from '../../lib/sheets/issue-checklist';
import { fieldLabel, type TitleBlockField } from '../../lib/title-block/title-block';
import { viewportScaleLabel } from '../../lib/sheets/viewport';
import { scaleLabel } from '../../lib/submittal-profiles/profiles';
import type { ViewportScale } from '@ezdraft/geometry';
import type { MessageKey } from '../../server/messages/catalog';
import { CheckResultsPanel } from '../../editor/check/CheckResultsPanel';
import { acceptWarning, readCodeCheck, runCodeCheckNow, type CodeCheckOutcome } from '../../editor/check/check-client';
import { checkTime, type CodeCheckRun } from '../../editor/check/check-status';
import touch from '../../styles/touch.module.css';
import { useSheetsScreen } from './use-sheets-screen';
import type { SheetsScreen } from './sheets-screen-store';
import styles from './SheetsScreen.module.css';

const ICON: Record<RowStatus, 'check' | 'error' | 'report'> = { pass: 'check', warning: 'error', gate: 'report' };
const STATUS_CLASS: Record<RowStatus, string> = {
  pass: styles.checkPass ?? '',
  warning: styles.checkWarning ?? '',
  gate: styles.checkGate ?? '',
};

type T = ReturnType<typeof useT>;

function title(t: T, row: ChecklistRow): string {
  if (row.id === 'renders') return t('office.issue_checklist.row.renders', { count: Number(row.detail.count) });
  return t(`office.issue_checklist.row.${row.id}` as MessageKey);
}

function necLabel(t: T, edition: string): string {
  return (CODE_EDITIONS as readonly string[]).includes(edition)
    ? t(`office.issue_checklist.nec.${edition as CodeEdition}`)
    : edition;
}

function detail(t: T, row: ChecklistRow): string | null {
  const d = row.detail;
  switch (row.id) {
    case 'title_block': {
      const missing = (d.missing as readonly TitleBlockField[] | undefined) ?? [];
      return missing.length === 0
        ? t('office.issue_checklist.title_block.done')
        : t('office.issue_checklist.title_block.missing', {
            fields: missing.map((f) => t(fieldLabel(f))).join(', '),
          });
    }
    case 'code_check': {
      if (d.open === undefined) return t('office.issue_checklist.code_check.not_run');
      const time = checkTime(String(d.at));
      const open = Number(d.open);
      return open > 0
        ? t('office.issue_checklist.code_check.open', { time, count: open })
        : t('office.issue_checklist.code_check.reviewed', { time, count: Number(d.accepted) });
    }
    case 'orphan_flags':
      return t('office.issue_checklist.orphan_flags.detail', { open: Number(d.open), sheets: Number(d.sheets) });
    case 'load_calc': {
      // EZD-2181 (audit N8): {sheet} is the set's panel sheet (E2.0 with one floor, E3.0 with two).
      const sheet = String(d.sheet);
      if (d.state === 'none') return t('office.issue_checklist.load_calc.none', { sheet });
      if (d.state === 'error') return t('office.issue_checklist.load_calc.error', { sheet });
      const edition = necLabel(t, String(d.edition));
      if (d.service === '') return t('office.issue_checklist.load_calc.done_no_service', { sheet, edition });
      return d.state === 'over'
        ? t('office.issue_checklist.load_calc.over', { sheet, edition, service: Number(d.service) })
        : t('office.issue_checklist.load_calc.done', { sheet, edition, service: Number(d.service) });
    }
    case 'engineer_letter':
      return t('office.issue_checklist.engineer_letter.detail', { count: Number(d.count) });
    case 'renders':
      return t('office.issue_checklist.renders.detail');
    case 'dimensions':
      return t('office.issue_checklist.dimensions.detail', { count: Number(d.count) });
    // EZD-727: one sentence per viewport or file, joined with "; " (assumptions EZD-727).
    case 'plan_scale': {
      const sheets = (d.sheets as readonly string[] | undefined) ?? [];
      const scales = (d.scales as readonly string[] | undefined) ?? [];
      const minimum = scaleLabel(Number(d.minimum));
      return sheets
        .map((sheet, i) =>
          t('office.issue_checklist.plan_scale.item', {
            sheet,
            scale: viewportScaleLabel(scales[i] as ViewportScale),
            profile: String(d.profile),
            minimum,
          }),
        )
        .join('; ');
    }
    case 'file_size': {
      const files = (d.files as readonly string[] | undefined) ?? [];
      const sizes = (d.sizes as readonly string[] | undefined) ?? [];
      const limits = (d.limits as readonly string[] | undefined) ?? [];
      const profiles = (d.profiles as readonly string[] | undefined) ?? [];
      return files
        .map((file, i) =>
          t('office.issue_checklist.file_size.item', {
            file,
            size: sizes[i] ?? '',
            profile: profiles[i] ?? '',
            limit: limits[i] ?? '',
          }),
        )
        .join('; ');
    }
  }
}

// Where Open goes: company fields live on the title block settings page; everything else is fixed on the plan.
function openHref(projectId: string, id: ChecklistRowId): string {
  return id === 'title_block' ? '/settings/title-block' : `/projects/${encodeURIComponent(projectId)}`;
}

type Review = {
  status: 'loading' | 'running' | 'failed' | 'ready';
  run: CodeCheckRun | null;
  changed: boolean;
  canRun: boolean;
  canAccept: boolean;
};

// Review: the code check results list (EZD-612) over the sheet canvas, as Check opens it over the plan. Accepting a
// warning with a note, or running the check again, reads the checklist again.
// EZD-704 (S13 Rail: Check "Runs the code check; results list opens in the inspector"): with `runFirst` (Check on the
// sheet rail) the check is run when the list opens, if the member may run it; otherwise the last run is read.
export function ChecklistReview({
  screen,
  onClose,
  runFirst = false,
  onPlan,
}: {
  screen: SheetsScreen;
  onClose: () => void;
  runFirst?: boolean;
  // EZD-2159: shows the editor's Plan tab in place (Sheets is a view of the page the plan is on).
  onPlan?: () => void;
}): ReactElement {
  const [review, setReview] = useState<Review>({
    status: 'loading',
    run: null,
    changed: false,
    canRun: false,
    canAccept: false,
  });
  const took = (out: CodeCheckOutcome) =>
    setReview((r) =>
      out.ok
        ? {
            status: 'ready',
            run: out.answer.run,
            changed: out.answer.changedSinceRun ?? false,
            canRun: out.answer.canRun,
            canAccept: out.answer.canAccept,
          }
        : { ...r, status: 'failed' },
    );
  useEffect(() => {
    let on = true;
    void readCodeCheck(screen.projectId).then((out) => {
      if (!on) return;
      took(out);
      if (!runFirst || !out.ok || !out.answer.canRun) return;
      setReview((r) => ({ ...r, status: 'running' }));
      void runCodeCheckNow(screen.projectId).then((ran) => {
        if (!on) return;
        took(ran);
        void screen.reloadChecklist();
      });
    });
    return () => {
      on = false;
    };
  }, [screen.projectId, runFirst, screen]);
  return (
    <CheckResultsPanel
      status={review.status}
      run={review.run}
      changedSinceRun={review.changed}
      canRun={review.canRun}
      canAccept={review.canAccept}
      objectName={() => null}
      // EZD-2159: Sheets and the plan are one page, so Go to switches the tab; a router hop to the same page would
      // change nothing. Outside the editor (no `onPlan`) it opens the plan's page.
      onGoTo={() => (onPlan ? onPlan() : appNavigate(openHref(screen.projectId, 'orphan_flags')))}
      onRun={() => {
        setReview((r) => ({ ...r, status: 'running' }));
        void runCodeCheckNow(screen.projectId).then((out) => {
          took(out);
          void screen.reloadChecklist();
        });
      }}
      onAccept={async (item) => {
        if (review.run === null) return false;
        const out = await acceptWarning(screen.projectId, { runId: review.run.runId, ...item });
        if (!out.ok) return false;
        took(out);
        void screen.reloadChecklist();
        return true;
      }}
      onClose={onClose}
    />
  );
}

export function IssueChecklistView({
  screen,
  reviewing,
  onReview,
  canEdit = false,
}: {
  screen: SheetsScreen;
  reviewing: boolean;
  onReview: (open: boolean) => void;
  canEdit?: boolean;
}): ReactElement {
  const t = useT();
  const state = useSheetsScreen(screen);
  const checklist = state.checklist;

  return (
    <section className={styles.checklist} data-testid="issue-checklist" aria-labelledby="issue-checklist-title">
      <h2 className={styles.checklistTitle} id="issue-checklist-title">
        {t('office.issue_checklist.title')}
      </h2>
      {checklist === null ? (
        <p className={styles.checklistNote} role="status" data-testid="issue-checklist-load">
          {state.checklistLoad === 'failed' ? t('office.issue_checklist.failed') : t('office.issue_checklist.loading')}
        </p>
      ) : (
        <>
          <p className={styles.checklistNote}>
            {t('office.issue_checklist.summary', {
              count: Number(checklist.rows.find((r) => r.id === 'orphan_flags')?.detail.sheets ?? 0),
            })}
          </p>
          <ul className={styles.checklistRows}>
            {checklist.rows.map((row) => (
              <li
                key={row.id}
                className={styles.checklistRow}
                data-testid={`issue-check-${row.id}`}
                data-status={row.status}
              >
                <span className={`${styles.checkIcon} ${STATUS_CLASS[row.status]}`}>
                  <Icon name={ICON[row.status]} size={16} />
                  <span className={styles.srOnly}>{t(`office.issue_checklist.status.${row.status}`)}</span>
                </span>
                <span className={styles.checkText}>
                  <span className={styles.checkTitle}>{title(t, row)}</span>
                  <span className={styles.checkDetail}>{detail(t, row)}</span>
                </span>
                {row.link === 'review' ? (
                  <button
                    type="button"
                    className={`${styles.checkLink} ${touch.target}`}
                    data-testid={`issue-check-${row.id}-review`}
                    aria-expanded={reviewing}
                    onClick={() => onReview(!reviewing)}
                  >
                    {t('office.issue_checklist.review')}
                  </button>
                ) : row.link === 'open' ? (
                  <a
                    className={`${styles.checkLink} ${touch.target}`}
                    href={openHref(screen.projectId, row.id)}
                    data-testid={`issue-check-${row.id}-open`}
                  >
                    {t('office.issue_checklist.open')}
                  </a>
                ) : row.link === 'show' ? (
                  <a
                    className={`${styles.checkLink} ${touch.target}`}
                    href={openHref(screen.projectId, row.id)}
                    data-testid={`issue-check-${row.id}-show`}
                  >
                    {t('office.issue_checklist.show')}
                  </a>
                ) : row.link === 'renders' ? (
                  // EZD-1119: Review opens the Render tab's renders list, where a render is approved.
                  <a
                    className={`${styles.checkLink} ${touch.target}`}
                    href={`/projects/${encodeURIComponent(screen.projectId)}?view=render`}
                    data-testid={`issue-check-${row.id}-review`}
                  >
                    {t('office.issue_checklist.review')}
                  </a>
                ) : null}
                {row.id === 'dimensions' && canEdit ? (
                  <button
                    type="button"
                    className={`${styles.checkLink} ${styles.checkDismiss} ${touch.target}`}
                    data-testid="issue-check-dimensions-dismiss"
                    onClick={() => screen.dismissDimensions()}
                  >
                    {t('office.issue_checklist.dismiss')}
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
          <p className={styles.checklistNote} data-testid="issue-checklist-block" role="status">
            {checklist.blocked ? t('office.issue_checklist.blocked') : t('office.issue_checklist.warnings_only')}
          </p>
        </>
      )}
    </section>
  );
}
