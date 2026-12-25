'use client';

// EZD-3153 (2.5D build spec "Starting a model" item 2: after the detected layout is confirmed "The user then sets
// wall heights"; decision "Spec Q3. Layout import"; AC-EZD-3153-2): the Wall heights step over the plan, right after
// a layout import's Confirm. One height field for all the walls, prefilled with the project's wall height (the
// default walls were written at), and the walls in a list where any one can be given its own height. Each Set is one
// model edit, so one Undo takes it back (wall-heights.ts); a value that is not feet and inches shows the shared length
// message and changes nothing. Done closes the step; the heights can be changed later in the inspector.
import { formatLength } from '@ezdraft/geometry';
import { useId, useMemo, useState, type FormEvent, type ReactElement } from 'react';
import { useT } from '../../lib/messages';
import type { MessageKey } from '../../server/messages/catalog';
import type { ModelStore } from '../model/model-store';
import { useStoreValue } from '../shared/use-store-value';
import styles from './WallHeightsStep.module.css';
import { applyWallHeights, wallHeightRows } from './wall-heights';

const heightText = (inches: number): string => formatLength(inches, 16);

export function WallHeightsStep({
  store,
  defaultHeight,
  canEdit,
  onDone,
}: {
  store: ModelStore;
  /** The project's wall height (Defaults wall_height, else 96"). */
  defaultHeight: number;
  canEdit: boolean;
  onDone: () => void;
}): ReactElement {
  const t = useT();
  const titleId = useId();
  const objects = useStoreValue(store, (s) => s.getState().objects, store.getState().objects);
  const rows = useMemo(() => wallHeightRows(objects), [objects]);
  const [allText, setAllText] = useState(() => heightText(defaultHeight));
  const [allRefused, setAllRefused] = useState<MessageKey | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [refused, setRefused] = useState<Record<string, MessageKey>>({});

  const setAll = (e: FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    const r = applyWallHeights(
      store,
      rows.map((w) => w.id),
      allText,
    );
    if (!r.ok) {
      setAllRefused(r.messageKey);
      return;
    }
    setAllRefused(null);
    setDrafts({});
    setRefused({});
  };

  const setOne = (id: string, text: string) => {
    if (!canEdit) return;
    const r = applyWallHeights(store, [id], text);
    if (!r.ok) {
      setRefused((m) => ({ ...m, [id]: r.messageKey }));
      return;
    }
    setRefused(({ [id]: _gone, ...rest }) => rest);
    setDrafts(({ [id]: _gone, ...rest }) => rest);
  };

  return (
    <aside
      className={styles.panel}
      role="dialog"
      aria-labelledby={titleId}
      data-testid="wall-heights"
    >
      <h2 id={titleId} className={styles.title}>
        {t('office.plan.wall_heights.title')}
      </h2>
      <p className={styles.lead}>{t('office.plan.wall_heights.lead')}</p>
      <form className={styles.row} onSubmit={setAll} noValidate>
        <label className={styles.allLabel} htmlFor={`${titleId}-all`}>
          {t('office.plan.wall_heights.all')}
        </label>
        <input
          id={`${titleId}-all`}
          className={styles.input}
          data-testid="wall-heights-all"
          inputMode="text"
          autoComplete="off"
          value={allText}
          disabled={!canEdit}
          aria-invalid={allRefused !== null}
          onChange={(e) => setAllText(e.target.value)}
        />
        <button
          type="submit"
          className={styles.button}
          data-testid="wall-heights-all-set"
          disabled={!canEdit}
        >
          {t('office.plan.wall_heights.set')}
        </button>
        {allRefused ? (
          <p className={styles.refused} role="alert" data-testid="wall-heights-all-refused">
            {t(allRefused)}
          </p>
        ) : null}
      </form>
      <ul className={styles.list} aria-label={t('office.plan.wall_heights.walls')}>
        {rows.map((w) => {
          const label = t('office.plan.wall_heights.wall', { n: String(w.number) });
          const text = drafts[w.id] ?? heightText(w.height);
          const why = refused[w.id];
          return (
            <li key={w.id}>
              <form
                className={styles.row}
                data-testid="wall-heights-row"
                data-wall-id={w.id}
                data-height={w.height}
                noValidate
                onSubmit={(e) => {
                  e.preventDefault();
                  setOne(w.id, text);
                }}
              >
                <label className={styles.label} htmlFor={`${titleId}-${w.id}`}>
                  {label}
                </label>
                <input
                  id={`${titleId}-${w.id}`}
                  className={styles.input}
                  data-testid="wall-heights-input"
                  inputMode="text"
                  autoComplete="off"
                  aria-label={t('office.plan.wall_heights.wall_input', { wall: label })}
                  value={text}
                  disabled={!canEdit}
                  aria-invalid={why !== undefined}
                  onChange={(e) => setDrafts((m) => ({ ...m, [w.id]: e.target.value }))}
                />
                <button
                  type="submit"
                  className={styles.button}
                  data-testid="wall-heights-set"
                  disabled={!canEdit}
                >
                  {t('office.plan.wall_heights.set')}
                </button>
                {why ? (
                  <p className={styles.refused} role="alert">
                    {t(why)}
                  </p>
                ) : null}
              </form>
            </li>
          );
        })}
      </ul>
      <div className={styles.foot}>
        <button
          type="button"
          className={`${styles.button} ${styles.primary}`}
          data-testid="wall-heights-done"
          onClick={onDone}
        >
          {t('office.plan.wall_heights.done')}
        </button>
      </div>
    </aside>
  );
}
