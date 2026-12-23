'use client';
// EZD-3064 (2.5D build spec "Input and editing > Inspector fields" Cabinet row "Type, width, depth, height (labeled as
// the wall's or this cabinet's), custom height checkbox, position, rotate (islands)"; behavior tests 1 and 2;
// AC-EZD-3064-1..4; vault/build/assumptions/EZD-3064.md): the Plan inspector for one cabinet box. Its fields and edits
// are in cabinet-fields.ts; each change is one edit (one undo step); without Edit model every field is read only.
import { useState, type KeyboardEvent, type ReactElement } from 'react';
import { LengthInput } from '../../../components/panel/LengthInput';
import { useT } from '../../../lib/messages';
import type { MessageKey } from '../../../server/messages/catalog';
import type { ModelStore } from '../../model/model-store';
import type { Objects } from '../../model/patches';
import styles from '../InspectorPanel.module.css';
import {
  cabinetFieldEdit,
  cabinetFieldsView,
  type CabinetFieldEdit,
  type CabinetFieldsView,
} from './cabinet-fields';

type TextField = 'width' | 'depth' | 'height' | 'fromWallStart' | 'x' | 'y';

function CabinetText({
  field,
  label,
  value,
  disabled,
  onText,
}: {
  field: TextField;
  label: string;
  value: string;
  disabled: boolean;
  onText: (field: TextField, text: string) => MessageKey | null;
}): ReactElement {
  const t = useT();
  const testId = `cabinet-${field}`;
  const [draft, setDraft] = useState(value);
  const [error, setError] = useState<MessageKey | null>(null);
  // A new value resets the draft and the error while rendering (react-hooks/set-state-in-effect).
  const [shown, setShown] = useState(value);
  if (shown !== value) {
    setShown(value);
    setDraft(value);
    setError(null);
  }
  const commit = () => {
    if (draft === value) {
      setError(null);
      return;
    }
    setError(onText(field, draft));
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commit();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setDraft(value);
      setError(null);
    }
  };
  return (
    <label className={styles.field}>
      <span data-testid={`${testId}-label`}>{label}</span>
      <LengthInput
        className={styles.lengthBox}
        type="text"
        autoComplete="off"
        spellCheck={false}
        maxLength={64}
        aria-invalid={error !== null}
        disabled={disabled}
        data-testid={testId}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={onKeyDown}
        onBlur={commit}
      />
      {error === null ? null : (
        <span className={styles.error} role="alert" data-testid={`${testId}-error`}>
          {t(error)}
        </span>
      )}
    </label>
  );
}

/** The height field's label key: whose value it is (the wall's, the island's, the peninsula's or this cabinet's). */
export function cabinetHeightLabel(
  view: Pick<CabinetFieldsView, 'heightField' | 'heightSource'>,
): MessageKey {
  return `office.inspector.cabinet.${view.heightField}_${view.heightSource}` as MessageKey;
}

export function CabinetPanel({
  store,
  objects,
  cabinetId,
  canEdit,
  islandBaseHeight,
}: {
  store: Pick<ModelStore, 'getState' | 'applyEdit'>;
  objects: Objects;
  cabinetId: string;
  canEdit: boolean;
  islandBaseHeight?: number;
}): ReactElement | null {
  const t = useT();
  const [refusal, setRefusal] = useState<MessageKey | null>(null);
  const view = cabinetFieldsView(objects, cabinetId, islandBaseHeight);
  if (view === null) return null;
  const apply = (edit: CabinetFieldEdit): MessageKey | null => {
    const r = cabinetFieldEdit(store.getState().objects, cabinetId, edit, islandBaseHeight);
    if (!r.ok) return r.messageKey;
    if (r.changes.length > 0) store.applyEdit(r.changes);
    return null;
  };
  const onText = (field: TextField, text: string) => apply({ field, text });
  const text = (field: TextField, label: MessageKey, value: string) => (
    <CabinetText field={field} label={t(label)} value={value} disabled={!canEdit} onText={onText} />
  );
  return (
    <div className={styles.section} data-testid="cabinet-fields">
      <div className={styles.field}>
        {t('office.inspector.cabinet.type')}
        <span data-testid="cabinet-type">
          {view.code} · {t(`office.inspector.cabinet.group.${view.group}` as MessageKey)}
        </span>
      </div>
      <div className={styles.grid2}>
        {text('width', 'office.inspector.cabinet.width', view.width)}
        {text('depth', 'office.inspector.cabinet.depth', view.depth)}
      </div>
      {text('height', cabinetHeightLabel(view), view.height)}
      {view.customHeight === null ? null : (
        <label className={styles.check}>
          <input
            type="checkbox"
            checked={view.customHeight}
            disabled={!canEdit}
            data-testid="cabinet-custom-height"
            onChange={(e) => setRefusal(apply({ field: 'customHeight', value: e.target.checked }))}
          />
          {t('office.inspector.cabinet.custom_height')}
        </label>
      )}
      {view.position === null ? null : view.position.kind === 'wall' ? (
        text('fromWallStart', 'office.device.fields.from_wall_start', view.position.fromWallStart)
      ) : (
        <div className={styles.grid2}>
          {text('x', 'office.inspector.cabinet.position_x', view.position.x)}
          {text('y', 'office.inspector.cabinet.position_y', view.position.y)}
        </div>
      )}
      {view.rotate ? (
        <button
          type="button"
          className={styles.select}
          data-testid="cabinet-rotate"
          disabled={!canEdit}
          onClick={() => setRefusal(apply({ field: 'rotate' }))}
        >
          {t('office.inspector.cabinet.rotate')}
        </button>
      ) : null}
      {refusal === null ? null : (
        <span className={styles.error} role="alert" data-testid="cabinet-fields-error">
          {t(refusal)}
        </span>
      )}
    </div>
  );
}
