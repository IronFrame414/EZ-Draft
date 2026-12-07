'use client';

// EZD-920 (S12 Controls "Suggested catalog matches (not in mockup) | Inspector or panel | AI suggests catalog items from
// the rendering (door style, color, counter, hardware) to confirm. | Round 20: rendering is a style and finish
// reference, not geometry"; Decisions 5 "With no tag selected, the inspector shows Suggested finishes: AI-matched
// catalog items (door style, color, counter, hardware), each with Confirm or Skip"; Q-0785 Confirm and Confirm and
// apply; Q-0781 no board, built in the style of the S12 inspector; vault/build/assumptions/EZD-920.md Settled rows):
// the open rendering's Suggested finishes, kind by kind. Confirmed finishes show "Confirmed"; each suggestion still to
// decide has Confirm, Confirm and apply (not hardware) and Skip. A kind with nothing shows "No catalog matches". Pure
// view: the screen owns the calls and the skipped list (Skip saves nothing).
import type { ReactElement } from 'react';
import { useT } from '../../lib/messages';
import {
  APPLY_KINDS,
  FINISH_KINDS,
  type FinishItem,
  type FinishKind,
  type FinishesState,
} from '../../lib/supplier/finishes';
import type { MessageKey } from '../../server/messages/catalog';
import styles from './SuggestedFinishes.module.css';

export const finishKey = (kind: FinishKind, itemId: string) => `${kind}:${itemId}`;

// A cabinet item stands for its line and finish (Settled: "line + finish = door style and colour").
function itemTitle(kind: FinishKind, item: FinishItem): string {
  if (kind === 'door_style') return item.line ?? item.name;
  if (kind === 'color') return item.finish ?? item.line ?? item.name;
  return item.name;
}

function itemSub(kind: FinishKind, item: FinishItem): string {
  const parts =
    kind === 'door_style'
      ? [item.finish, item.brand]
      : kind === 'color'
        ? [item.line, item.brand]
        : [item.brand, item.finish];
  return parts.filter((p): p is string => p !== null && p.trim() !== '').join(' · ');
}

export function SuggestedFinishes({
  state,
  skipped,
  canConfirm,
  canApply,
  busy,
  notice,
  onConfirm,
  onSkip,
}: {
  state: FinishesState;
  // Keys (finishKey) of suggestions skipped on this screen: hidden here, never saved.
  skipped: ReadonlySet<string>;
  // Add markup, the lock and a connection: Confirm and Skip are on.
  canConfirm: boolean;
  // Also Edit model: Confirm and apply is on (Q-0785).
  canApply: boolean;
  // The finishKey being saved.
  busy: string | null;
  notice: { key: MessageKey; n?: number } | null;
  onConfirm: (kind: FinishKind, itemId: string, apply: boolean) => void;
  onSkip: (kind: FinishKind, itemId: string) => void;
}): ReactElement {
  const t = useT();
  const hasRows = FINISH_KINDS.some((k) => state.kinds[k].length > 0);
  const showKinds = state.status === 'done' || state.status === 'failed' || hasRows;
  return (
    <section className={styles.finishes} data-testid="supplier-finishes" aria-busy={state.status === 'running'}>
      <h3 className={styles.title}>{t('office.supplier.finishes_title')}</h3>
      {state.status === 'running' ? (
        <>
          <p className={styles.muted} role="status" data-testid="supplier-finishes-reading">
            {t('office.supplier.finishes_reading')}
          </p>
          <progress className={styles.progress} aria-label={t('office.supplier.finishes_reading')} />
        </>
      ) : null}
      {state.status === 'failed' ? (
        <p className={styles.error} role="alert" data-testid="supplier-finishes-failed">
          {t('office.supplier.finishes_failed')}
        </p>
      ) : null}
      {notice !== null ? (
        <p className={styles.notice} role="status" data-testid="supplier-finish-notice">
          {t(notice.key, notice.n === undefined ? undefined : { n: notice.n })}
        </p>
      ) : null}
      {showKinds
        ? FINISH_KINDS.map((kind) => {
            const rows = state.kinds[kind].filter((r) => r.confirmed || !skipped.has(finishKey(kind, r.item.id)));
            return (
              <div key={kind} className={styles.kind} data-testid={`supplier-finish-kind-${kind}`}>
                <h4 className={styles.kindTitle}>{t(`office.supplier.finish_kind.${kind}` as MessageKey)}</h4>
                {rows.length === 0 ? (
                  <p className={styles.muted} data-testid="supplier-finish-none">
                    {t('office.supplier.finish_no_matches')}
                  </p>
                ) : (
                  <ul className={styles.rows}>
                    {rows.map((r) => {
                      const key = finishKey(kind, r.item.id);
                      const sub = itemSub(kind, r.item);
                      return (
                        <li
                          key={key}
                          className={styles.row}
                          data-testid="supplier-finish-row"
                          data-item={r.item.id}
                          data-confirmed={r.confirmed ? 'true' : 'false'}
                        >
                          <div className={styles.item}>
                            <span className={styles.itemName}>{itemTitle(kind, r.item)}</span>
                            {sub !== '' ? <span className={styles.itemSub}>{sub}</span> : null}
                          </div>
                          {r.confirmed ? (
                            <span className={styles.pill} data-testid="supplier-finish-confirmed">
                              {t('office.supplier.finish_confirmed')}
                            </span>
                          ) : (
                            <div className={styles.actions}>
                              <button
                                type="button"
                                className={styles.confirm}
                                data-testid="supplier-finish-confirm"
                                disabled={!canConfirm || busy !== null || state.status !== 'done'}
                                onClick={() => onConfirm(kind, r.item.id, false)}
                              >
                                {t('office.supplier.finish_confirm')}
                              </button>
                              {APPLY_KINDS.includes(kind) ? (
                                <button
                                  type="button"
                                  className={styles.apply}
                                  data-testid="supplier-finish-apply"
                                  disabled={!canConfirm || !canApply || busy !== null || state.status !== 'done'}
                                  onClick={() => onConfirm(kind, r.item.id, true)}
                                >
                                  {t('office.supplier.finish_apply')}
                                </button>
                              ) : null}
                              <button
                                type="button"
                                className={styles.skip}
                                data-testid="supplier-finish-skip"
                                disabled={busy !== null}
                                onClick={() => onSkip(kind, r.item.id)}
                              >
                                {t('office.supplier.finish_skip')}
                              </button>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            );
          })
        : null}
      <p className={styles.note}>{t('office.supplier.finish_note')}</p>
    </section>
  );
}
