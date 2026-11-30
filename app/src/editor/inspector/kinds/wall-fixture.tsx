'use client';
// EZD-2044 (Q-0921, Q-0923; AC-EZD-2044-1, -5; vault/build/assumptions/EZD-2044.md): one shower head or shower handle
// alone shows its height above the floor, editable, and "Not on a wall" when its wall was deleted, above the bulk
// inspector it shows otherwise (status and the rest). Shown by the last kind (objects.tsx), as CeilingFlags is.
import { useState, type KeyboardEvent, type ReactElement } from 'react';
import { Icon } from '../../../components/icon/Icon';
import { useT } from '../../../lib/messages';
import type { MessageKey } from '../../../server/messages/catalog';
import { wallFixtureHeightEdit, wallFixtureView } from '../../edit/wall-fixture-edit';
import styles from '../InspectorPanel.module.css';
import type { InspectorKindProps } from './types';
import { LengthInput } from '../../../components/panel/LengthInput';

function HeightField({
  value,
  disabled,
  onText,
}: {
  value: string;
  disabled: boolean;
  onText: (text: string) => MessageKey | null;
}): ReactElement {
  const t = useT();
  const [draft, setDraft] = useState(value);
  const [error, setError] = useState<MessageKey | null>(null);
  const [shown, setShown] = useState(value);
  if (shown !== value) {
    setShown(value);
    setDraft(value);
    setError(null);
  }
  const commit = () => setError(draft === value ? null : onText(draft));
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
      {t('office.fixtures.mount_height')}
      <LengthInput
        className={styles.lengthBox}
        type="text"
        autoComplete="off"
        spellCheck={false}
        maxLength={64}
        aria-invalid={error !== null}
        disabled={disabled}
        data-testid="wall-fixture-height"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={onKeyDown}
        onBlur={commit}
      />
      {error === null ? null : (
        <span className={styles.error} role="alert" data-testid="wall-fixture-height-error">
          {t(error)}
        </span>
      )}
    </label>
  );
}

/** The shower head or handle section of one selected object, or nothing when it is not one. */
export function WallFixtureSection({
  ctx,
  id,
}: {
  ctx: InspectorKindProps['ctx'];
  id: string;
}): ReactElement | null {
  const t = useT();
  const view = wallFixtureView(ctx.objects, id);
  if (view === null) return null;
  const onText = (text: string): MessageKey | null => {
    const r = wallFixtureHeightEdit(ctx.store.getState().objects, id, text);
    if (!r.ok) return r.messageKey;
    ctx.store.applyEdit([r.change]);
    return null;
  };
  return (
    <>
      {view.flagged ? (
        <div className={styles.flag} role="alert" data-testid="inspector-not-on-wall">
          <span className={styles.flagTitle}>
            <Icon name="error" size={18} />
            {t('office.inspector.not_on_wall')}
          </span>
        </div>
      ) : null}
      <div className={styles.section} data-testid="wall-fixture-section">
        <HeightField key={view.id} value={view.height} disabled={!ctx.canEdit} onText={onText} />
      </div>
    </>
  );
}
