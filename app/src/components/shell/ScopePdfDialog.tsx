'use client';

// EZD-735 (assumptions EZD-735 Settled "A 'Scope PDF' entry in the Export menu (EZD-721), needing Export permission: a
// small dialog with a Version select and Download"; Q-0771 the Scope PDF window, no board, in the style of the nearest
// approved menu): the dialog the Scope PDF entry opens under the Export button. The Version select lists the working
// copy first, then each sent version and revision, newest first; Download runs the export of the picked one and stays
// disabled while it runs. The words come from the caller (the export-menu messages load with the entry).
// EZD-736 (Q-0209 "Before every PDF export ... the user ticks"; AC-EZD-736-1; assumptions EZD-737 "The Scope PDF dialog
// keeps EZD-736's box"): the responsibility box above the buttons; Download stays disabled until it is ticked. It starts
// unticked each time the dialog opens.
import { useState } from 'react';
import type { ReactElement } from 'react';
import { ResponsibilityBox } from './ResponsibilityBox';
import styles from './ScopePdfDialog.module.css';

export type ScopePdfOption = { readonly value: string; readonly label: string };

export type ScopePdfDialogProps = {
  readonly title: string;
  readonly versionLabel: string;
  readonly downloadLabel: string;
  readonly cancelLabel: string;
  /** The Q-0209 sentence beside the responsibility box. */
  readonly acknowledgeLabel: string;
  /** The working copy first (value ''), then the sent versions and revisions. */
  readonly options: readonly ScopePdfOption[];
  /** Runs the export of the picked version ('' the working copy); answers true when the dialog should close. */
  readonly onDownload: (value: string) => Promise<boolean>;
  readonly onClose: () => void;
};

export function ScopePdfDialog(props: ScopePdfDialogProps): ReactElement {
  const [value, setValue] = useState(props.options[0]?.value ?? '');
  const [busy, setBusy] = useState(false);
  const [ticked, setTicked] = useState(false);
  const download = () => {
    setBusy(true);
    props.onDownload(value).then(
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
      data-testid="scope-pdf-dialog"
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy && ticked) download();
      }}
    >
      <p className={styles.title}>{props.title}</p>
      <label className={styles.field}>
        {props.versionLabel}
        <select
          className={styles.select}
          data-testid="scope-pdf-version"
          value={value}
          disabled={busy}
          onChange={(e) => setValue(e.target.value)}
        >
          {props.options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
      <div className={styles.field}>
        <ResponsibilityBox
          label={props.acknowledgeLabel}
          checked={ticked}
          disabled={busy}
          onChange={setTicked}
          testId="scope-pdf-acknowledge"
        />
      </div>
      <div className={styles.actions}>
        <button type="button" className={styles.button} onClick={props.onClose}>
          {props.cancelLabel}
        </button>
        <button
          type="submit"
          className={`${styles.button} ${styles.primary}`}
          data-testid="scope-pdf-download"
          disabled={busy || !ticked}
        >
          {props.downloadLabel}
        </button>
      </div>
    </form>
  );
}
