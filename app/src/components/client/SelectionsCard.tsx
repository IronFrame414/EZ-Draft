'use client';
// EZD-1208 (S18 Controls "Selections row: Countertop edge", "Selections row: Cabinet / Hardware / others"; board
// S18Client; AC-EZD-1208-1; vault/build/assumptions/EZD-1208.md Settled "Selections card and steps"): the Selections
// card. Title "Selections" with the note "Not all shown in render"; one row per offer in the send's order: the label,
// then the choice or "Choose". A one-item finish offer shows that item as chosen and opens no step. Tapping any other
// row opens its step.
import { useT } from '../../lib/messages';
import { chosenChoice, isFixedOffer, type ClientOffer } from './client-page-model';
import styles from './Selections.module.css';

export function SelectionsCard({
  offers,
  selections,
  onOpen,
}: {
  offers: readonly ClientOffer[];
  selections: Record<string, string>;
  onOpen: (index: number) => void;
}) {
  const t = useT();
  if (offers.length === 0) return null;
  return (
    <section className={styles.card} aria-labelledby="client-selections-title" data-testid="client-selections">
      <div className={styles.cardHead}>
        <h2 className={styles.cardTitle} id="client-selections-title">
          {t('client.selections')}
        </h2>
        <p className={styles.cardNote}>{t('client.selections_note')}</p>
      </div>
      <ul className={styles.rows}>
        {offers.map((offer, i) => {
          const chosen = chosenChoice(offer, selections);
          const value = chosen ? (
            <span className={styles.rowChoice} data-testid="client-selection-choice">
              {chosen.label}
            </span>
          ) : (
            <span className={styles.rowOpen}>{t('client.choose')}</span>
          );
          return (
            <li key={offer.offerId} data-offer-id={offer.offerId}>
              {isFixedOffer(offer) ? (
                <div className={styles.row}>
                  <span className={styles.rowLabel}>{offer.label}</span>
                  {value}
                </div>
              ) : (
                <button type="button" className={styles.row} onClick={() => onOpen(i)}>
                  <span className={styles.rowLabel}>{offer.label}</span>
                  {value}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
