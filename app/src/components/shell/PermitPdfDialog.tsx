'use client';

// EZD-736 (Q-0209 "Before every PDF export ... the user ticks"; AC-EZD-736-1; assumptions EZD-736 Settled "Export: a PDF
// entry opens a short dialog with the box and an Export button"; Q-0771 the responsibility tick box, no board, in the
// style of the Scope PDF dialog): the dialog the Permit set (PDF) entry opens under the Export button. Export stays
// disabled until the box is ticked and while the export runs. The box starts unticked each time the dialog opens. The
// words come from the caller (the export-menu messages load with the entry).
import { useState } from 'react';
import type { ReactElement } from 'react';
import { ResponsibilityBox } from './ResponsibilityBox';
import styles from './ScopePdfDialog.module.css';

export type PermitPdfDialogProps = {
  readonly title: string;
  readonly acknowledgeLabel: string;
  readonly exportLabel: string;
  readonly cancelLabel: string;
  /** Runs the export; answers true when the dialog should close. */
  readonly onExport: () => Promise<boolean>;
  readonly onClose: () => void;
};

export function PermitPdfDialog(props: PermitPdfDialogProps): ReactElement {
  const [ticked, setTicked] = useState(false);
  const [busy, setBusy] = useState(false);
  const run = () => {
    setBusy(true);
    props.onExport().then(
      (close) => {
        setBusy(false);
        if (close) props.onClose();
      },
      () => setBusy(false),
    );
  };
  return (
    <form
      className={styles.form}
      data-testid="permit-pdf-dialog"
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy && ticked) run();
      }}
    >
      <p className={styles.title}>{props.title}</p>
      <div className={styles.field}>
        <ResponsibilityBox
          label={props.acknowledgeLabel}
          checked={ticked}
          disabled={busy}
          onChange={setTicked}
          testId="permit-pdf-acknowledge"
        />
      </div>
      <div className={styles.actions}>
        <button type="button" className={styles.button} onClick={props.onClose}>
          {props.cancelLabel}
        </button>
        <button
          type="submit"
          className={`${styles.button} ${styles.primary}`}
          data-testid="permit-pdf-export"
          disabled={busy || !ticked}
        >
          {props.exportLabel}
        </button>
      </div>
    </form>
  );
}
