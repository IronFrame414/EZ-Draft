'use client';
// EZD-723 (S13 Layout "Inspector: ... output settings"; S13 Data shown "Output readout | Inspector | 'PDF, 1 file per
// set'. ... A Download one page at a time option is also offered (Round 25)"; 08 Submittal profile settings 2; board
// S13Sheets inspector "Output  1 PDF per set · One page at a time"; assumptions EZD-723 Settled "Where the choice is"):
// the permit set's Output row. The two choices sit side by side; the one in force is plain text, the other a link that
// picks it. Until the member picks, the profile's file split is in force (read from GET /api/projects/[id]/exports,
// which answers only with Export, so a member who cannot export sees no row). The choice is the page's
// (components/shell/export-actions outputChoice) and the header Export menu's Permit set entry sends it.
import { useEffect, useSyncExternalStore, type ReactElement } from 'react';
import {
  outputChoice,
  readOutputDefault,
  type OutputSplit,
} from '../../components/shell/export-actions';
import { useT } from '../../lib/messages';
import type { MessageKey } from '../../server/messages/catalog';
import touch from '../../styles/touch.module.css';
import { useSheetsScreen } from './use-sheets-screen';
import type { SheetsScreen } from './sheets-screen-store';
import styles from './SheetsScreen.module.css';

const SPLITS: readonly OutputSplit[] = ['set', 'sheet'];
const browserFetch: typeof fetch = (input, init) => fetch(input, init);

export function OutputSettings({
  screen,
  fetchFn = browserFetch,
}: {
  screen: SheetsScreen;
  fetchFn?: typeof fetch;
}): ReactElement | null {
  const t = useT();
  const kind = useSheetsScreen(screen).kind;
  const projectId = screen.projectId;
  const read = () => outputChoice.shown(projectId);
  const shown = useSyncExternalStore(outputChoice.subscribe, read, read);
  useEffect(() => {
    // Read once per project and page: a refused (no Export) or failed read is not tried again on each render.
    if (outputChoice.tried(projectId)) return;
    outputChoice.markTried(projectId);
    void readOutputDefault(projectId, fetchFn).then((split) => {
      if (split !== null) outputChoice.setDefault(projectId, split);
    });
  }, [projectId, fetchFn]);
  if (kind !== 'permit' || shown === undefined) return null;
  const label = t('office.sheets.output.label');
  return (
    <div className={styles.outputRow} data-testid="sheets-output">
      <span className={styles.outputLabel}>{label}</span>
      <span className={styles.outputChoices} role="group" aria-label={label}>
        {SPLITS.map((split, i) => {
          const text = t(`office.sheets.output.${split}` as MessageKey);
          return (
            <span key={split} className={styles.outputChoice}>
              {i > 0 ? <span aria-hidden="true">·</span> : null}
              {split === shown ? (
                <button
                  type="button"
                  className={`${styles.outputCurrent} ${touch.target}`}
                  aria-pressed="true"
                  data-output={split}
                >
                  {text}
                </button>
              ) : (
                <button
                  type="button"
                  className={`${styles.checkLink} ${styles.outputOption} ${touch.target}`}
                  aria-pressed="false"
                  data-output={split}
                  onClick={() => outputChoice.choose(projectId, split)}
                >
                  {text}
                </button>
              )}
            </span>
          );
        })}
      </span>
    </div>
  );
}
