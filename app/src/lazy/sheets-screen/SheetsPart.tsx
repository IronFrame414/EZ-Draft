'use client';
// EZD-702a: the Sheets screen's parts behind one component, so the editor entry needs one lazy wrapper.
// EZD-716 (S13 Layout "Inspector: Issue checklist"): the canvas part docks the Sheets inspector at its right, with the
// code check results opened from the checklist over the sheet canvas (assumptions EZD-716: the editor shell's
// inspector place is not given to the Sheets screen yet).
// EZD-724: the canvas part takes `canEdit` too, for Dismiss on the checklist.
// EZD-704 (S13 Layout "rail is replaced by Sheet tools"): the `rail` part is the sheet rail (SheetRail), in the editor
// shell's rail place; the code check results are opened from the store (`review`), so Check on the rail opens them
// with a run as Review on the checklist opens them without one.
import type { ReactElement } from 'react';
import { DEFAULT_BINDINGS, type ShortcutBindings } from '../../lib/defaults/shortcut-keys';
import { SheetRail } from './SheetRail';
import { useSheetsScreen } from './use-sheets-screen';
import { SheetsCanvas } from './SheetsCanvas';
import { SheetsInspector } from './SheetsInspector';
import { SheetsPanel } from './SheetsPanel';
import { SheetsStatusEnd, SheetsStatusStart } from './SheetsStatus';
import { ChecklistReview } from './IssueChecklist';
import type { SheetsScreen } from './sheets-screen-store';
import styles from './SheetsScreen.module.css';

export type SheetsPartProps = {
  part: 'panel' | 'canvas' | 'start' | 'end' | 'rail';
  screen: SheetsScreen;
  canEdit?: boolean;
  // EZD-704: the company key map, for the sheet rail's keys and tooltips.
  bindings?: ShortcutBindings;
  // EZD-2159: shows the editor's Plan tab (Go to in the code check results over the sheet).
  onPlan?: () => void;
};

function SheetsWorkspace({
  screen,
  canEdit,
  onPlan,
}: {
  screen: SheetsScreen;
  canEdit: boolean;
  onPlan?: () => void;
}): ReactElement {
  const review = useSheetsScreen(screen).review;
  const onReview = (open: boolean) => (open ? screen.openReview(false) : screen.closeReview());
  return (
    <div className={styles.workspace}>
      <div className={styles.workspaceMain}>
        <SheetsCanvas screen={screen} canEdit={canEdit} />
        {review !== null ? (
          <ChecklistReview
            key={review.n}
            screen={screen}
            runFirst={review.run}
            onPlan={onPlan}
            onClose={() => screen.closeReview()}
          />
        ) : null}
      </div>
      <SheetsInspector screen={screen} reviewing={review !== null} onReview={onReview} canEdit={canEdit} />
    </div>
  );
}

export function SheetsPart({
  part,
  screen,
  canEdit = false,
  bindings = DEFAULT_BINDINGS,
  onPlan,
}: SheetsPartProps): ReactElement | null {
  if (part === 'rail') return <SheetRail screen={screen} canEdit={canEdit} bindings={bindings} />;
  if (part === 'panel') return <SheetsPanel screen={screen} canEdit={canEdit} />;
  if (part === 'canvas') return <SheetsWorkspace screen={screen} canEdit={canEdit} onPlan={onPlan} />;
  if (part === 'start') return <SheetsStatusStart screen={screen} />;
  return <SheetsStatusEnd screen={screen} />;
}
