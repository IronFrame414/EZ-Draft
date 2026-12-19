'use client';
// EZD-208b Build step 5 (vault/plans/EZD-208b.md section 3 C1-C3; DB2, DB4, DB8-DB10; S03dStates, S03dTablet; Q-0633
// G9, G13): the tablet edit bar (Select more, Select all). EZD-217 Build step 7 (vault/plans/EZD-217.md section 3 B1,
// B2; Decided "Bar", "Bar actions"): editors get Undo, Redo, Delete, Duplicate, Copy and Paste on the bar.
// EZD-5605 (D-Tools off; AC-EZD-5605-8): Duplicate, Copy and Paste are greyed while an Assistant preview is adjusted.
// EZD-233 (11 Budgets editor route): moved out of SelectionLayer.tsx so the editor loads it lazily, on touch screens only.
// EZD-2169 (audit 2026-12-17 N4; AC-EZD-2169-1, -2): while a screen over the plan hands its commands (screen-edit.ts,
// the Countertops screen with Edit model and the lock), the bar shows that screen's Undo, Redo and Delete.
import { useSyncExternalStore, type ReactElement } from 'react';
import { Icon } from '../../components/icon/Icon';
import type { IconName } from '../../components/icon/icon-names.generated';
import { useT } from '../../lib/messages';
import type { MessageKey } from '../../server/messages/catalog';
import type { EditController, EditUi } from '../edit/edit-controller';
import { useStoreValue } from '../shared/use-store-value';
import type { SelectionController } from './selection-controller';
import { screenEdit } from './screen-edit';
import styles from './SelectionLayer.module.css';

// EZD-5605: `clipboardOff` while an Assistant preview is adjusted.
export type EditBarProps = {
  selection: SelectionController;
  edit?: EditController | null;
  clipboardOff?: boolean;
};

const NO_UI: EditUi = Object.freeze({
  canEdit: false,
  canUndo: false,
  canRedo: false,
  hasSelection: false,
  hasClip: false,
});

export function EditBar({
  selection,
  edit = null,
  clipboardOff = false,
}: EditBarProps): ReactElement {
  const t = useT();
  const selectMore = useSyncExternalStore(
    selection.subscribe,
    () => selection.getUi().selectMore,
    () => false,
  );
  const ui = useStoreValue(edit, (e) => e.getUi(), NO_UI);
  const screen = useSyncExternalStore(screenEdit.subscribe, screenEdit.get, screenEdit.get);
  const command = (
    name: 'undo' | 'redo' | 'delete' | 'duplicate' | 'copy' | 'paste',
    icon: IconName,
    label: MessageKey,
    enabled: boolean,
    run: () => void,
  ) => (
    <button
      type="button"
      data-testid={`edit-${name}`}
      className={styles.button}
      disabled={!enabled}
      onClick={run}
    >
      <Icon name={icon} size={22} />
      <span>{t(label)}</span>
    </button>
  );
  const separator = <span aria-hidden="true" className={styles.separator} />;
  return (
    <>
      <div
        role="toolbar"
        aria-label={t('office.selection.bar')}
        data-testid="edit-bar"
        className={styles.bar}
      >
        {ui.canEdit && edit !== null ? (
          <>
            {command('undo', 'undo', 'office.selection.undo', ui.canUndo, () => edit.undo())}
            {command('redo', 'redo', 'office.selection.redo', ui.canRedo, () => edit.redo())}
            {separator}
            {command('delete', 'delete', 'office.selection.delete', ui.hasSelection, () =>
              edit.deleteSelection(),
            )}
            {command(
              'duplicate',
              'content_copy',
              'office.selection.duplicate',
              ui.hasSelection && !clipboardOff,
              () => edit.duplicate('center'),
            )}
            {separator}
          </>
        ) : screen !== null ? (
          <>
            {command('undo', 'undo', 'office.selection.undo', screen.canUndo, () => screen.undo())}
            {command('redo', 'redo', 'office.selection.redo', screen.canRedo, () => screen.redo())}
            {separator}
            {command('delete', 'delete', 'office.selection.delete', screen.canDelete, () =>
              screen.delete(),
            )}
            {separator}
          </>
        ) : null}
        <button
          type="button"
          data-testid="select-more"
          aria-pressed={selectMore}
          className={styles.button}
          onClick={() => selection.setSelectMore(!selectMore)}
        >
          <Icon name="library_add_check" size={22} />
          <span>{t('office.selection.select_more')}</span>
        </button>
        <button
          type="button"
          data-testid="select-all"
          className={styles.button}
          onClick={() => selection.selectAll()}
        >
          <Icon name="select_all" size={22} />
          <span>{t('office.selection.select_all')}</span>
        </button>
        {ui.canEdit && edit !== null ? (
          <>
            {separator}
            {command(
              'copy',
              'content_paste_go',
              'office.selection.copy',
              ui.hasSelection && !clipboardOff,
              () => edit.copy(),
            )}
            {command(
              'paste',
              'content_paste',
              'office.selection.paste',
              ui.hasClip && !clipboardOff,
              () => edit.paste('center'),
            )}
          </>
        ) : null}
      </div>
      {selectMore ? (
        <div className={styles.banner} data-testid="select-more-banner">
          <span>{t('office.selection.more_banner')}</span>
          <button
            type="button"
            className={styles.done}
            data-testid="select-more-done"
            onClick={() => selection.setSelectMore(false)}
          >
            {t('office.selection.done')}
          </button>
        </div>
      ) : null}
    </>
  );
}
