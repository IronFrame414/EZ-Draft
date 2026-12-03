'use client';
// EZD-716 (S13 Layout "Inspector: Issue checklist; output settings; Revision log; Issue button"; board S13Sheets):
// the Sheets screen's inspector column. It holds the issue checklist; output settings, the revision log and the Issue
// button join it in their tickets (EZD-717, EZD-721).
// EZD-717: the revision log, then the Issue button in the footer (board S13Sheets).
// EZD-723 (board S13Sheets): the Output row (OutputSettings) between the checklist and the revision log.
// EZD-724: `canEdit` (Edit model, plus the edit lock) shows Dismiss on "All dimensions typed".
// EZD-718: and the note line under the revision log's draft row.
import type { ReactElement } from 'react';
import { IssueButton } from './IssueButton';
import { IssueChecklistView } from './IssueChecklist';
import { OutputSettings } from './OutputSettings';
import { RevisionLog } from './RevisionLog';
import type { SheetsScreen } from './sheets-screen-store';
import styles from './SheetsScreen.module.css';

export type SheetsInspectorProps = {
  screen: SheetsScreen;
  reviewing: boolean;
  onReview: (open: boolean) => void;
  canEdit?: boolean;
};

export function SheetsInspector({ screen, reviewing, onReview, canEdit = false }: SheetsInspectorProps): ReactElement {
  return (
    <aside className={styles.inspector} data-testid="sheets-inspector">
      <IssueChecklistView screen={screen} reviewing={reviewing} onReview={onReview} canEdit={canEdit} />
      <OutputSettings screen={screen} />
      <RevisionLog screen={screen} canEdit={canEdit} />
      <IssueButton screen={screen} />
    </aside>
  );
}
