'use client';
// EZD-2175 (S13 Controls "Sheet size toggle 24x36 / 11x17 | Inspector | Sets PDF sheet size. | Stamped permit sets
// export 24x36 (ARCH D); 11x17 is for client and field copies", "Title block readout | Inspector | 'Company standard';
// Edit link opens title block fields", "Rail: Symbol key ... sets placement for the set"; S13 Decision 8; 09h "The user
// chooses per set whether the key goes on every sheet or on the cover only"; board S13Sheets inspector "Sheet size
// 24 × 36 / 11 × 17 | Title block Company standard | Key Every sheet / Cover only", above Output; audit 2026-12-17 N2):
// the open set's Sheet size, Title block and Key rows.
// Sheet size writes the set's size (Edit model, plus the lock) and the set is laid out again at it; the permit set is
// always 24 × 36 (03d sheet_set), so its 11 × 17 is disabled with the reason. Key writes the same placement the rail's
// Symbol key menu writes. Edit beside "Company standard" opens Settings > Title block, as the rail's Title block does,
// for a member who holds that permission.
import { SHEET_SIZES, type KeyPlacement } from '@ezdraft/geometry';
import type { ReactElement } from 'react';
import { useT } from '../../lib/messages';
import type { MessageKey } from '../../server/messages/catalog';
import touch from '../../styles/touch.module.css';
import a11y from '../../a11y/a11y.module.css';
import { sizeLabel } from './sheet-labels';
import { TITLE_BLOCK_HREF } from './SheetRail';
import type { SheetsScreen } from './sheets-screen-store';
import { useSheetsScreen } from './use-sheets-screen';
import styles from './SheetsScreen.module.css';

const PLACEMENTS: readonly { value: KeyPlacement; label: MessageKey }[] = [
  { value: 'every_sheet', label: 'office.sheets.settings.key_every_sheet' },
  { value: 'cover_only', label: 'office.sheets.settings.key_cover_only' },
];

export function SheetSettings({
  screen,
  canEdit,
  openTitleBlock = () => window.open(TITLE_BLOCK_HREF, '_blank', 'noopener'),
}: {
  screen: SheetsScreen;
  canEdit: boolean;
  // Opens Settings > Title block; a test passes its own.
  openTitleBlock?: () => void;
}): ReactElement | null {
  const t = useT();
  const state = useSheetsScreen(screen);
  const set = state.sets.find((s) => s.kind === state.kind) ?? null;
  if (state.load !== 'ready' || set === null) return null;
  const placement = screen.keyPlacement();
  const sizeTitle = t('office.sheets.settings.size');
  const keyTitle = t('office.sheets.settings.key');
  const permitOnly = t('office.sheets.settings.size_permit_only');
  return (
    <div className={styles.settings} data-testid="sheets-settings">
      <span className={styles.settingsHead} id="sheets-settings-size">
        {sizeTitle}
      </span>
      <div className={styles.toggle} role="group" aria-labelledby="sheets-settings-size" data-testid="sheets-size">
        {SHEET_SIZES.map((size) => {
          const fixed = set.kind === 'permit' && size !== '24x36';
          return (
            <button
              key={size}
              type="button"
              className={`${styles.toggleItem} ${styles.mono} ${touch.target}`}
              aria-pressed={set.size === size}
              disabled={!canEdit || fixed}
              title={fixed ? permitOnly : undefined}
              aria-describedby={fixed ? 'sheets-settings-size-reason' : undefined}
              data-size={size}
              onClick={() => screen.setSheetSize(size)}
            >
              {sizeLabel(size)}
            </button>
          );
        })}
      </div>
      {set.kind === 'permit' ? (
        <span id="sheets-settings-size-reason" className={a11y.srOnly}>
          {permitOnly}
        </span>
      ) : null}
      <div className={styles.settingsRow} data-testid="sheets-title-block">
        <span className={styles.outputLabel}>{t('office.sheets.settings.title_block')}</span>
        <span className={styles.settingsValue}>
          {t('office.sheets.settings.title_block_value')}
          {state.canEditTitleBlock ? (
            <>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                className={`${styles.checkLink} ${styles.outputOption} ${touch.target}`}
                aria-label={t('office.sheets.settings.title_block_edit_label')}
                data-testid="sheets-title-block-edit"
                onClick={() => openTitleBlock()}
              >
                {t('office.sheets.settings.title_block_edit')}
              </button>
            </>
          ) : null}
        </span>
      </div>
      <div className={styles.settingsRow}>
        <span className={styles.outputLabel} id="sheets-settings-key">
          {keyTitle}
        </span>
        <div
          className={`${styles.toggle} ${styles.keyToggle}`}
          role="group"
          aria-labelledby="sheets-settings-key"
          data-testid="sheets-key"
        >
          {PLACEMENTS.map((p) => (
            <button
              key={p.value}
              type="button"
              className={`${styles.toggleItem} ${touch.target}`}
              aria-pressed={placement === p.value}
              disabled={!canEdit}
              data-placement={p.value}
              onClick={() => screen.setKeyPlacement(p.value)}
            >
              {t(p.label)}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
