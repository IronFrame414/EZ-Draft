'use client';
// EZD-2212 (CLAUDE.md rule 11; e2e/ezd-2080-editor-room.spec.ts R1): the Export menu's open list, its file list and its
// panel (EZD-721, EZD-723, EZD-735, EZD-736, EZD-913, EZD-2147; see ExportMenu.tsx), moved unchanged out of
// ExportMenu.tsx. It loads with the entries' module (lazy/export-menu) on the first press of Export.
import type { ReactElement } from 'react';
import { useT } from '../../lib/messages';
import { useOnline } from '../../lib/network/online';
import type { ExportEntry, ExportFilesResult, ExportPanelResult } from './ExportMenu';
import styles from './ExportMenu.module.css';

export type ExportMenuBodyProps = {
  readonly open: boolean;
  readonly entries: readonly ExportEntry[];
  readonly busy: ReadonlySet<string>;
  readonly result: ExportFilesResult | ExportPanelResult | null;
  readonly onPress: (entry: ExportEntry) => void;
  readonly onClose: () => void;
  readonly onShow: (files: ExportFilesResult) => void;
};

export function ExportMenuBody({
  open,
  entries,
  busy,
  result,
  onPress,
  onClose,
  onShow,
}: ExportMenuBodyProps): ReactElement {
  const t = useT();
  const online = useOnline();
  return (
    <>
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
                onClick={() => onPress(entry)}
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
          {result.panel(onClose, onShow)}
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
    </>
  );
}
