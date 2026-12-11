'use client';
// EZD-1208 (S18b Layout, Controls "Back arrow", "Step indicator", "Choose <profile>", States; S18 "same pattern as
// S18b"; boards S18bClientEdge; vault/build/assumptions/EZD-1208.md Settled rows "Selections card and steps",
// "Generic choice page", "S18b header"): one step of the client selections flow. Header: back arrow, "Your kitchen
// selections" (by project type), "{Company} · {project} · Version N", "n of m" (m = the offers in the send). Title
// "Choose your {label}"; one radio row per item (thumbnail, name, "brand · finish"; an edge row adds "Included" or its
// total, S18b Decision 2; no other price). Choose saves the choice (POST /api/c/<token>/selections) and goes on;
// the button reads "Choose {item}", "Chosen" when the pick is the saved choice, and is disabled with nothing picked.
// Back discards a pick not confirmed with Choose. After approval the step is read-only. The edge's cross-section,
// mini plan and render note are EZD-1209's; Ask is EZD-1204's.
// EZD-1709c (S18b States "chosen (check on the chosen row ...)", "offline"; Q-0790; vault/build/assumptions/
// EZD-1709c.md): the saved choice's row carries a check, and offline the step says to connect and Choose is off.
// EZD-1209 (S18b Layout; board S18bClientEdge; vault/build/assumptions/EZD-1209.md Settled rows): an edge offer's step
// reads "Choose your countertop edge" with the material line under it, the cross-section card of the picked profile
// (else the saved one, else the first offered) above the options, each option's section drawing as its thumbnail,
// and the mini plan and render note below. A top the send does not carry shows the options alone.
import { useState } from 'react';
import { Disclaimer } from '../disclaimer/Disclaimer';
import { Icon } from '../icon/Icon';
import { InlineError } from '../states/InlineError';
import { OfflineBannerView } from '../states/OfflineBanner';
import { EdgeAppliesTo, EdgeDrawing, EdgeMaterialLine, EdgeSectionCard } from './EdgeChoiceDetail';
import { useT } from '../../lib/messages';
import { useOnline } from '../../lib/network';
import {
  priceDeltaLabel,
  selectionsTitleKey,
  stepSubtitle,
  type ClientChoice,
  type ClientOffer,
  type ClientPageView,
} from './client-page-model';
import styles from './Selections.module.css';

const OFFLINE_KEY = 'client.choice_offline';

type SaveState =
  | { kind: 'idle' }
  | { kind: 'saving' }
  | { kind: 'failed'; message: 'error.selection_locked' | 'client.choice_failed' };

async function postChoice(token: string, offerId: string, choice: string): Promise<'ok' | 'locked' | 'failed'> {
  try {
    const res = await fetch(`/api/c/${encodeURIComponent(token)}/selections`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'omit',
      cache: 'no-store',
      body: JSON.stringify({ offerId, choice }),
    });
    if (res.status === 200) return 'ok';
    if (res.status === 409) return 'locked';
    return 'failed';
  } catch {
    return 'failed';
  }
}

function detail(choice: ClientChoice): { brand: string; finish: string } | string | null {
  if (choice.brand && choice.finish) return { brand: choice.brand, finish: choice.finish };
  return choice.brand ?? choice.finish ?? null;
}

export function ChoiceStep({
  token,
  page,
  offer,
  index,
  count,
  chosenKey,
  locked,
  onBack,
  onChosen,
}: {
  token: string;
  page: ClientPageView;
  offer: ClientOffer;
  index: number;
  count: number;
  chosenKey: string | null;
  locked: boolean;
  onBack: () => void;
  onChosen: (choice: string) => void;
}) {
  const t = useT();
  const online = useOnline();
  const [pick, setPick] = useState<string | null>(chosenKey);
  const [save, setSave] = useState<SaveState>({ kind: 'idle' });
  const picked = offer.choices.find((c) => c.key === pick) ?? null;
  const sub = stepSubtitle(page);
  const isEdge = offer.kind === 'edge_profile';
  const top = isEdge ? (offer.top ?? null) : null;
  const shown = picked ?? offer.choices[0] ?? null;

  const choose = async () => {
    if (!picked || save.kind === 'saving') return;
    if (picked.key === chosenKey) {
      onChosen(picked.key);
      return;
    }
    setSave({ kind: 'saving' });
    const r = await postChoice(token, offer.offerId, picked.key);
    if (r === 'ok') {
      setSave({ kind: 'idle' });
      onChosen(picked.key);
    } else {
      setSave({ kind: 'failed', message: r === 'locked' ? 'error.selection_locked' : 'client.choice_failed' });
    }
  };

  let buttonLabel: string;
  if (!picked) buttonLabel = t('client.choose');
  else if (picked.key === chosenKey) buttonLabel = t('client.chosen');
  else buttonLabel = t('client.choose_item', { item: picked.label });

  return (
    <div className={styles.step} data-client-state="step" data-offer-id={offer.offerId}>
      <header className={styles.stepHeader}>
        <button type="button" className={styles.back} aria-label={t('client.back')} onClick={onBack}>
          <Icon name="arrow_back" size={20} />
        </button>
        <div className={styles.stepTitles}>
          <p className={styles.stepTitle}>{t(selectionsTitleKey(page.project.type))}</p>
          <p className={styles.stepSub}>{t(sub.key, sub.params)}</p>
        </div>
        <p className={styles.stepOf} data-testid="client-step-of">
          {t('client.step_of', { n: index + 1, m: count })}
        </p>
      </header>
      <main className={styles.stepBody}>
        {!online && !locked ? (
          <div className={styles.offline}>
            <OfflineBannerView message={OFFLINE_KEY} />
          </div>
        ) : null}
        <h1 className={top === null ? styles.heading : styles.headingTight}>
          {isEdge ? t('client.edge_title') : t('client.choose_your', { item: offer.label.toLowerCase() })}
        </h1>
        {top === null ? null : (
          <>
            <EdgeMaterialLine top={top} />
            <EdgeSectionCard top={top} choice={shown} />
          </>
        )}
        <div role="radiogroup" aria-label={t('client.options')} className={styles.options}>
          {offer.choices.map((c) => {
            const d = detail(c);
            const price = offer.kind === 'edge_profile' ? priceDeltaLabel(c.priceDeltaTotal ?? 0) : null;
            return (
              <label key={c.key} className={styles.option}>
                <input
                  type="radio"
                  name={`offer-${offer.offerId}`}
                  value={c.key}
                  checked={pick === c.key}
                  disabled={locked}
                  onChange={() => {
                    setPick(c.key);
                    setSave({ kind: 'idle' });
                  }}
                />
                {isEdge ? (
                  <EdgeDrawing choice={c} className={styles.thumb} />
                ) : (
                  <span className={styles.thumb} aria-hidden="true" />
                )}
                <span className={styles.optionText}>
                  <span className={styles.optionName}>{c.label}</span>
                  {d === null ? null : (
                    <span className={styles.optionDetail}>
                      {typeof d === 'string' ? d : t('client.brand_finish', d)}
                    </span>
                  )}
                </span>
                {price ? (
                  <span className={styles.optionPrice}>
                    {price.key === 'client.included' ? t(price.key) : t(price.key, price.params)}
                  </span>
                ) : null}
                {c.key === chosenKey ? (
                  <span className={styles.chosenCheck} data-testid="client-chosen-check" aria-hidden="true">
                    <Icon name="check" size={18} />
                  </span>
                ) : null}
              </label>
            );
          })}
        </div>
        {top === null ? null : <EdgeAppliesTo top={top} />}
        {locked ? <p className={styles.locked}>{t('client.choice_locked')}</p> : null}
        {save.kind === 'failed' ? (
          <div className={styles.error}>
            <InlineError message={save.message} />
          </div>
        ) : null}
      </main>
      {locked ? null : (
        <footer className={styles.stepFooter}>
          <button
            type="button"
            className={styles.choose}
            disabled={!picked || !online || save.kind === 'saving'}
            onClick={() => void choose()}
          >
            {buttonLabel}
          </button>
        </footer>
      )}
      <div className={styles.disclaimer}>
        <Disclaimer placement="page" />
      </div>
    </div>
  );
}
