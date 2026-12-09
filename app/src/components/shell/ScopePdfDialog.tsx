'use client';

// EZD-735 (assumptions EZD-735 Settled "A 'Scope PDF' entry in the Export menu (EZD-721), needing Export permission: a
// small dialog with a Version select and Download"; Q-0771 the Scope PDF window, no board, in the style of the nearest
// approved menu): the dialog the Scope PDF entry opens under the Export button. The Version select lists the working
// copy first, then each sent version and revision, newest first; Download runs the export of the picked one and stays
// disabled while it runs. The words come from the caller (the export-menu messages load with the entry).
// EZD-736 (Q-0209 "Before every PDF export ... the user ticks"; AC-EZD-736-1; assumptions EZD-737 "The Scope PDF dialog
// keeps EZD-736's box"): the responsibility box above the buttons; Download stays disabled until it is ticked. It starts
// unticked each time the dialog opens.
// EZD-737 (AC-EZD-737-1; Q-0190 "drawings or renders, from any revision or design option"; vault/build/assumptions/
// EZD-737.md Settled "Which renders can be picked", "Design option pick"; EZD-1111 wording "Before image", "After
// image", "Drawing", "Design option", "Base model"): with `images`, a Design option select (shown when the project has
// options; "Base model" first) and Before image and After image selects ("Drawing" first, then the approved renders of
// the picked option). Changing the option drops a picked render that no longer belongs to it. Download hands the picks
// to the caller. Without `images` (the Detail PDF) the dialog is as before.
import { useState } from 'react';
import type { ReactElement } from 'react';
import { ResponsibilityBox } from './ResponsibilityBox';
import styles from './ScopePdfDialog.module.css';

export type ScopePdfOption = { readonly value: string; readonly label: string };

/** EZD-737: a render the Before or After image can be; `option` is its design option ('' the base model). */
export type ScopePdfRenderOption = ScopePdfOption & { readonly option: string };

/** EZD-737: the picks ('' the base model, or the drawing). */
export type ScopePdfPicks = { readonly designOption: string; readonly before: string; readonly after: string };

export type ScopePdfImages = {
  readonly designOptionLabel: string;
  readonly baseModelLabel: string;
  readonly beforeLabel: string;
  readonly afterLabel: string;
  readonly drawingLabel: string;
  /** The project's design options (not the base model). */
  readonly designOptions: readonly ScopePdfOption[];
  readonly renders: readonly ScopePdfRenderOption[];
};

/** EZD-737: the renders the Before and After selects list for a design option ('' the base model). */
export function rendersOfOption(
  renders: readonly ScopePdfRenderOption[],
  designOption: string,
): ScopePdfRenderOption[] {
  return renders.filter((r) => r.option === designOption);
}

/** EZD-737: the picks after the design option changes; a render not of the new option goes back to the drawing. */
export function pickDesignOption(
  picks: ScopePdfPicks,
  designOption: string,
  renders: readonly ScopePdfRenderOption[],
): ScopePdfPicks {
  const own = new Set(rendersOfOption(renders, designOption).map((r) => r.value));
  const keep = (id: string) => (own.has(id) ? id : '');
  return { designOption, before: keep(picks.before), after: keep(picks.after) };
}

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
  readonly onDownload: (value: string, picks: ScopePdfPicks) => Promise<boolean>;
  readonly onClose: () => void;
  /** EZD-737: the design option and render selects (the Scope PDF only). */
  readonly images?: ScopePdfImages;
};

export function ScopePdfDialog(props: ScopePdfDialogProps): ReactElement {
  const [value, setValue] = useState(props.options[0]?.value ?? '');
  const [busy, setBusy] = useState(false);
  const [ticked, setTicked] = useState(false);
  const [picks, setPicks] = useState<ScopePdfPicks>({ designOption: '', before: '', after: '' });
  const images = props.images;
  const renders = rendersOfOption(images?.renders ?? [], picks.designOption);
  const pickOption = (designOption: string) =>
    setPicks((p) => pickDesignOption(p, designOption, images?.renders ?? []));
  const renderSelect = (label: string, key: 'before' | 'after') => (
    <label className={styles.field}>
      {label}
      <select
        className={styles.select}
        data-testid={`scope-pdf-${key}`}
        value={picks[key]}
        disabled={busy}
        onChange={(e) => {
          const v = e.target.value;
          setPicks((p) => ({ ...p, [key]: v }));
        }}
      >
        <option value="">{images!.drawingLabel}</option>
        {renders.map((r) => (
          <option key={r.value} value={r.value}>
            {r.label}
          </option>
        ))}
      </select>
    </label>
  );
  const download = () => {
    setBusy(true);
    props.onDownload(value, picks).then(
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
      {images !== undefined && images.designOptions.length > 0 ? (
        <label className={styles.field}>
          {images.designOptionLabel}
          <select
            className={styles.select}
            data-testid="scope-pdf-design-option"
            value={picks.designOption}
            disabled={busy}
            onChange={(e) => pickOption(e.target.value)}
          >
            <option value="">{images.baseModelLabel}</option>
            {images.designOptions.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {images !== undefined ? renderSelect(images.beforeLabel, 'before') : null}
      {images !== undefined ? renderSelect(images.afterLabel, 'after') : null}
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
