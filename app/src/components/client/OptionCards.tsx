'use client';
// EZD-1206 (S18 Layout "Option group ('Ceiling beams · Choose one') with A/B/C cards"; S18 Controls "Option card A / B /
// C ... shows the option thumbnail"; vault/build/assumptions/EZD-1206.md Settled "The 3D layout snapshot per option",
// "No cost data"): each sent option group, its name over one card per option with the 400 px layout snapshot, the
// letter, the name and the spec line. Choosing an option is EZD-1207's. No cost is sent, so none is shown.
import { useT } from '../../lib/messages';
import type { ClientOptionGroup } from './client-page-model';
import styles from './ClientPage.module.css';

export function OptionCards({ groups }: { groups: readonly ClientOptionGroup[] }) {
  const t = useT();
  if (groups.length === 0) return null;
  return (
    <>
      {groups.map((g) => (
        <section
          key={g.groupId}
          className={styles.optionCard}
          aria-labelledby={`client-options-${g.groupId}`}
          data-testid="client-option-group"
        >
          <h2 className={styles.optionTitle} id={`client-options-${g.groupId}`}>
            {g.name}
          </h2>
          <ul className={styles.optionList}>
            {g.options.map((o) => (
              <li key={o.optionId} className={styles.optionItem} data-testid={`client-option-${o.label}`}>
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
                <span className={styles.optionLabel}>{o.label}</span>
                <span className={styles.optionName}>{o.name}</span>
                {o.spec === null ? null : <span className={styles.optionSpec}>{o.spec}</span>}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}
