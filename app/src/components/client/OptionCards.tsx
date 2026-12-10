'use client';
// EZD-1206 (S18 Layout "Option group ('Ceiling beams · Choose one') with A/B/C cards"; S18 Controls "Option card A / B /
// C ... shows the option thumbnail"; vault/build/assumptions/EZD-1206.md Settled "The 3D layout snapshot per option",
// "No cost data"): each sent option group, its name over one card per option with the 400 px layout snapshot, the
// letter, the name and the spec line. No cost is sent, so none is shown.
// EZD-1207 (S18 Option card "Selects one option; border + check badge, aria-pressed"; S18 Validation "One option per
// option group"; vault/build/assumptions/EZD-1207.md Settled rows "Option cards", "Where the choice is stored"): each
// card is a button; tapping it saves the choice through POST /api/c/<token>/selections (the group's offer and the
// option id) and the render card moves to that option. After approval the cards are read-only.
import { useCallback, useState } from 'react';
import { Icon } from '../icon/Icon';
import { InlineError } from '../states/InlineError';
import { useT } from '../../lib/messages';
import type { ClientOption, ClientOptionGroup, OptionChoices } from './client-page-model';
import styles from './ClientPage.module.css';

type Outcome = 'ok' | 'locked' | 'failed';

async function postOption(token: string, offerId: string, optionId: string): Promise<Outcome> {
  try {
    const res = await fetch(`/api/c/${encodeURIComponent(token)}/selections`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'omit',
      cache: 'no-store',
      body: JSON.stringify({ offerId, choice: optionId }),
    });
    if (res.status === 200) return 'ok';
    if (res.status === 409) return 'locked';
    return 'failed';
  } catch {
    return 'failed';
  }
}

export type OptionFocus = { groupId: string; n: number } | null;

export type OptionChoiceState = {
  choices: OptionChoices;
  /** Bumped on each saved choice: the render card moves to that group's first slide. */
  focus: OptionFocus;
  saving: boolean;
  error: { groupId: string; message: 'error.selection_locked' | 'client.choice_failed' } | null;
  choose: (group: ClientOptionGroup, option: ClientOption) => void;
};

/** The client's option per group, as read with the page and as saved since. */
export function useOptionChoices(token: string, groups: readonly ClientOptionGroup[], locked: boolean): OptionChoiceState {
  const [choices, setChoices] = useState<OptionChoices>(() =>
    Object.fromEntries(groups.map((g) => [g.groupId, g.chosen])),
  );
  const [focus, setFocus] = useState<OptionFocus>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<OptionChoiceState['error']>(null);
  const choose = useCallback(
    (group: ClientOptionGroup, option: ClientOption) => {
      if (locked || saving) return;
      setSaving(true);
      setError(null);
      void postOption(token, group.offerId, option.optionId).then((r) => {
        setSaving(false);
        if (r === 'ok') {
          setChoices((prev) => ({ ...prev, [group.groupId]: option.optionId }));
          setFocus((prev) => ({ groupId: group.groupId, n: (prev?.n ?? 0) + 1 }));
        } else {
          setError({ groupId: group.groupId, message: r === 'locked' ? 'error.selection_locked' : 'client.choice_failed' });
        }
      });
    },
    [token, locked, saving],
  );
  return { choices, focus, saving, error, choose };
}

export function OptionCards({
  groups,
  choices = {},
  locked = false,
  saving = false,
  error = null,
  onChoose,
}: {
  groups: readonly ClientOptionGroup[];
  choices?: OptionChoices;
  locked?: boolean;
  saving?: boolean;
  error?: OptionChoiceState['error'];
  onChoose?: (group: ClientOptionGroup, option: ClientOption) => void;
}) {
  const t = useT();
  if (groups.length === 0) return null;
  return (
    <>
      {groups.map((g) => {
        const chosen = choices[g.groupId] ?? g.chosen;
        return (
          <section
            key={g.groupId}
            className={styles.optionCard}
            aria-label={t('client.option_choose_one', { group: g.name })}
            data-testid="client-option-group"
          >
            <div className={styles.optionHead}>
              <h2 className={styles.optionTitle}>{g.name}</h2>
              <span className={styles.optionHint}>{t('client.choose_one')}</span>
            </div>
            <ul className={styles.optionList}>
              {g.options.map((o) => {
                const on = o.optionId === chosen;
                return (
                  <li key={o.optionId} className={styles.optionCell}>
                    <button
                      type="button"
                      className={styles.optionItem}
                      aria-pressed={on}
                      disabled={locked || saving}
                      onClick={() => onChoose?.(g, o)}
                      data-testid={`client-option-${o.label}`}
                    >
                      {on ? (
                        <span className={styles.optionCheck} data-testid="client-option-check">
                          <Icon name="check" size={14} />
                        </span>
                      ) : null}
                      {o.thumb === null ? (
                        <span className={styles.optionThumb} aria-hidden="true" />
                      ) : (
                        // eslint-disable-next-line @next/next/no-img-element -- a short-lived signed link, not an app asset
                        <img
                          className={styles.optionThumb}
                          src={o.thumb}
                          alt={t('client.option_picture', { label: o.label, name: o.name })}
                          width={400}
                          height={300}
                          loading="lazy"
                          decoding="async"
                        />
                      )}
                      <span className={styles.optionLine}>
                        <span className={styles.optionLabel}>{o.label}</span>{' '}
                        <span className={styles.optionName}>{o.name}</span>
                      </span>
                      {o.spec === null ? null : <span className={styles.optionSpec}>{o.spec}</span>}
                    </button>
                  </li>
                );
              })}
            </ul>
            {error !== null && error.groupId === g.groupId ? (
              <div className={styles.optionError}>
                <InlineError message={error.message} />
              </div>
            ) : null}
          </section>
        );
      })}
    </>
  );
}
