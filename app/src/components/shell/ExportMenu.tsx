'use client';

// EZD-721 (04 Header card "Export | Opens export menu (section 7)"; 08 Exports; Q-0098 `download` icon; Q-0055 icon
// only below the desktop width; Q-0769 built in the style of the nearest approved menu): the header's Export button
// and the list of outputs under it. The caller draws it only for a member who may export (AC-EZD-721-1). The entries
// load on the first press (`load`, with their messages, so the page sends none of them); the list opens once they are
// there, and an empty list draws no menu. An entry is pressed once at a time: it stays disabled while its export runs.
// EZD-723 (assumptions EZD-723 Settled "The result lists each PDF with its own link plus 'Download all'"; Q-0771 the
// per-sheet file list, no board, in the style of this menu): an entry that answers more than one file shows them in a
// panel under the button, each a link saved under its name, with "{n} files" and Download all. The entry gives the
// panel its words (its messages load with it). It closes as the menu does (outside press, Escape) or on the next
// press of Export.
// EZD-735 (assumptions EZD-735 Settled "A 'Scope PDF' entry in the Export menu ...: a small dialog with a Version select
// and Download"; Q-0771 the Scope PDF window, no board, in the style of the nearest approved board): an entry may answer
// a panel instead of files; it opens under the button as a dialog, in this menu's style, and closes as the file list
// does or when the panel calls `close`.
// EZD-736 (assumptions EZD-736 Settled "Export: a PDF entry opens a short dialog with the box and an Export button"): a
// panel may hand the menu the files its export made (`show`), which then list as an entry's files do.
// EZD-913 (assumptions EZD-913 Settled "Offline: disabled with 'Needs connection' (as EZD-721)"; S13 States): an entry
// that needs the server gives its `offlineHint`; while the browser is offline it is disabled and shows the hint.
import { useEffect, useRef, useState } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { useT } from '../../lib/messages';
import { useOnline } from '../../lib/network/online';
import { HeaderButton } from './HeaderButton';
import styles from './ExportMenu.module.css';

/** The files an export made, listed under the button. */
export type ExportFilesResult = {
  /** "{n} files". */
  readonly title: string;
  readonly downloadAllLabel: string;
  readonly files: readonly { readonly name: string; readonly url: string }[];
  readonly downloadAll: () => void;
};

/** EZD-735: a small dialog an entry opens under the button (the Scope PDF's Version select). */
export type ExportPanelResult = {
  /** The dialog's accessible name. */
  readonly title: string;
  readonly panel: (close: () => void, show: (files: ExportFilesResult) => void) => ReactNode;
};

export type ExportEntry = {
  readonly id: string;
  readonly label: string;
  /** EZD-913: shown under the label, the entry disabled, while offline ("Needs connection"); absent: works offline. */
  readonly offlineHint?: string;
  /** EZD-2147: shown under the label, the entry disabled, whatever the connection: why this member cannot use it. */
  readonly disabledHint?: string;
  /** Runs the export; the entry is disabled until the promise settles. Files answered are listed. */
  readonly run: () =>
    | Promise<ExportFilesResult | ExportPanelResult | void>
    | ExportFilesResult
    | ExportPanelResult
    | void;
};

/** Loads the entries' code and messages; answers a reader of the entries, called while the menu is open. */
export type ExportEntriesLoad = () => Promise<() => readonly ExportEntry[]>;

export function ExportMenu({ load }: { load: ExportEntriesLoad }): ReactElement {
  const t = useT();
  const online = useOnline();
  const [open, setOpen] = useState(false);
  const [entriesOf, setEntriesOf] = useState<(() => readonly ExportEntry[]) | null>(null);
  const [busy, setBusy] = useState<ReadonlySet<string>>(() => new Set());
  const [result, setResult] = useState<ExportFilesResult | ExportPanelResult | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  const shown = open || result !== null;
  useEffect(() => {
    if (!shown) return;
    const onDown = (e: PointerEvent) => {
      if (wrap.current !== null && !wrap.current.contains(e.target as Node)) {
        setOpen(false);
        setResult(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      setResult(null);
      button.current?.focus();
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [shown]);

  const toggle = () => {
    setResult(null);
    if (open) {
      setOpen(false);
      return;
    }
    if (entriesOf !== null) {
      setOpen(true);
      return;
    }
    // A failed load leaves the menu closed; the next press tries again.
    load().then(
      (read) => {
        setEntriesOf(() => read);
        setOpen(true);
      },
      () => {},
    );
  };
  const entries = open && entriesOf !== null ? entriesOf() : [];

  const press = (entry: ExportEntry) => {
    setOpen(false);
    setBusy((b) => new Set(b).add(entry.id));
    const done = () =>
      setBusy((b) => {
        const next = new Set(b);
        next.delete(entry.id);
        return next;
      });
    Promise.resolve()
      .then(() => entry.run())
      .then((r) => {
        if (r) setResult(r);
        done();
      }, done);
  };

  return (
    <div className={styles.wrap} ref={wrap}>
      <HeaderButton
        ref={button}
        icon="download"
        data-testid="header-export"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={toggle}
      >
        {t('office.header.export')}
      </HeaderButton>
      {open && entries.length > 0 ? (
        <div className={styles.menu} role="menu" aria-label={t('office.header.export')} data-testid="export-menu">
          {entries.map((entry) => {
            const offline = !online && entry.offlineHint !== undefined;
            return (
              <button
                key={entry.id}
                type="button"
                role="menuitem"
                className={styles.item}
                data-export={entry.id}
                disabled={busy.has(entry.id) || offline || entry.disabledHint !== undefined}
                onClick={() => press(entry)}
              >
                {entry.label}
                {entry.disabledHint !== undefined ? (
                  <span className={styles.hint}>{entry.disabledHint}</span>
                ) : offline ? (
                  <span className={styles.hint}>{entry.offlineHint}</span>
                ) : null}
              </button>
            );
          })}
        </div>
      ) : null}
      {result !== null && !open && 'panel' in result ? (
        <section className={styles.menu} role="dialog" aria-label={result.title} data-testid="export-panel">
          {result.panel(
            () => setResult(null),
            (files) => setResult(files),
          )}
        </section>
      ) : null}
      {result !== null && !open && !('panel' in result) ? (
        <section className={styles.menu} aria-label={result.title} data-testid="export-files">
          <p className={styles.filesTitle}>{result.title}</p>
          <ul className={styles.files}>
            {result.files.map((f) => (
              <li key={f.url}>
                <a className={styles.file} href={f.url} download={f.name} data-testid="export-file">
                  {f.name}
                </a>
              </li>
            ))}
          </ul>
          <button
            type="button"
            className={`${styles.item} ${styles.downloadAll}`}
            data-testid="export-download-all"
            onClick={() => result.downloadAll()}
          >
            {result.downloadAllLabel}
          </button>
        </section>
      ) : null}
    </div>
  );
}
