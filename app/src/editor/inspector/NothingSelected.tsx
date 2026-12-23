'use client';
// EZD-3066 (2.5D build spec "Input and editing > Inspector fields", Nothing selected row "Default mounting heights,
// island height, model counts, room area"; AC-EZD-3066-1..3; vault/build/assumptions/EZD-3066.md): the inspector with
// nothing selected, once the lazy inspector panel is in. The empty inspector's words stay on top (InspectorEmpty, the
// editor entry's placeholder until then, is unchanged); below them the project's default mounting heights and island
// height (editable with Edit model, each change one undo step), the open floor's model counts and each room's area.
import { useState, type ReactElement } from 'react';
import { Icon } from '../../components/icon/Icon';
import { useT } from '../../lib/messages';
import type { MessageKey } from '../../server/messages/catalog';
import type { ModelStore } from '../model/model-store';
import type { Objects } from '../model/patches';
import type { ProjectDefaults } from '../project-defaults';
import { inchText } from '../shared/inch-text';
import { useStoreValue } from '../shared/use-store-value';
import { LengthField, MAX_TEXT_LENGTH } from './kinds/SharedFields';
import {
  NOTHING_DEFAULT_KEYS,
  areaText,
  defaultInches,
  editProjectDefault,
  modelCounts,
  roomAreas,
  type ModelCounts,
  type NothingDefaultKey,
} from './nothing-selected';
import styles from './InspectorPanel.module.css';

export type NothingSelectedProps = {
  store: Pick<ModelStore, 'pushStep'>;
  objects: Objects;
  // The open floor; null when the model has none (no counts, no rooms).
  level: string | null;
  canEdit: boolean;
  coarse: boolean;
  // The open project's Defaults; null shows the spec's numbers, read only.
  defaults: ProjectDefaults | null;
  // The project save of some defaults; absent, the fields are read only.
  save?: (values: Record<string, number>) => Promise<boolean>;
};

const COUNT_ROWS: readonly (keyof ModelCounts)[] = ['walls', 'openings', 'cabinets', 'devices'];

export function NothingSelected({
  store,
  objects,
  level,
  canEdit,
  coarse,
  defaults,
  save,
}: NothingSelectedProps): ReactElement {
  const t = useT();
  const values = useStoreValue(defaults, (d) => d.get(), null);
  const [failed, setFailed] = useState(false);
  const editable = canEdit && defaults !== null && save !== undefined;
  const onText = (key: NothingDefaultKey) => (text: string) => {
    if (defaults === null || save === undefined) return null;
    setFailed(false);
    return editProjectDefault(
      { store, defaults, save, onFailed: () => setFailed(true) },
      key,
      text,
    );
  };
  const counts = level === null ? null : modelCounts(objects, level);
  const rooms = level === null ? [] : roomAreas(objects, level);
  const row = (key: NothingDefaultKey) => {
    const label = t(`office.nothing_selected.${key}` as MessageKey);
    const value = inchText(defaultInches(values, key));
    return (
      <div key={key} className={styles.row} data-testid={`inspector-nothing-${key}`}>
        <span>{label}</span>
        {editable ? (
          <LengthField
            testId={`inspector-nothing-${key}-input`}
            label={label}
            value={value}
            mixed={false}
            onText={onText(key)}
            maxLength={MAX_TEXT_LENGTH}
          />
        ) : (
          <span className={styles.mono} data-testid={`inspector-nothing-${key}-value`}>
            {value}
          </span>
        )}
      </div>
    );
  };
  return (
    <div className={styles.panel} data-testid="inspector" data-inspector-kind="empty">
      <div className={`${styles.empty} ${styles.emptyTop}`} data-testid="inspector-empty">
        <span className={styles.emptyIcon}>
          <Icon name="arrow_selector_tool" size={30} />
        </span>
        <span className={styles.emptyText}>{t('office.inspector.empty')}</span>
        <span className={styles.hint} data-testid="inspector-empty-hint">
          {t(coarse ? 'office.inspector.empty_hint_touch' : 'office.inspector.empty_hint')}
        </span>
      </div>
      <div className={styles.section} data-testid="inspector-nothing-mounting">
        <span className={styles.head}>{t('office.nothing_selected.mounting_title')}</span>
        <div className={styles.layers}>{NOTHING_DEFAULT_KEYS.slice(0, 5).map(row)}</div>
      </div>
      <div className={styles.section} data-testid="inspector-nothing-island">
        <div className={styles.layers}>{row('island_base_height')}</div>
        {failed ? (
          <span className={styles.error} role="alert" data-testid="inspector-nothing-save-failed">
            {t('office.nothing_selected.save_failed')}
          </span>
        ) : null}
      </div>
      {counts === null ? null : (
        <div className={styles.section} data-testid="inspector-nothing-counts">
          <span className={styles.head}>{t('office.nothing_selected.counts_title')}</span>
          <div className={styles.layers}>
            {COUNT_ROWS.map((k) => (
              <div key={k} className={styles.row} data-testid={`inspector-nothing-count-${k}`}>
                <span>{t(`office.nothing_selected.count.${k}`)}</span>
                <span className={styles.mono}>{counts[k]}</span>
              </div>
            ))}
          </div>
        </div>
      )}
      {level === null ? null : (
        <div className={styles.section} data-testid="inspector-nothing-rooms">
          <span className={styles.head}>{t('office.nothing_selected.rooms_title')}</span>
          {rooms.length === 0 ? (
            <span className={styles.hint} data-testid="inspector-nothing-no-rooms">
              {t('office.nothing_selected.no_rooms')}
            </span>
          ) : (
            <div className={styles.layers}>
              {rooms.map((r) => (
                <div key={r.id} className={styles.row} data-testid="inspector-nothing-room">
                  <span>{r.name}</span>
                  <span className={styles.mono} data-testid="inspector-nothing-room-area">
                    {t('office.nothing_selected.area', { area: areaText(r.areaSqFt) })}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
