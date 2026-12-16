'use client';
// EZD-1412 (S17 States "Revision conflict on reconnect: queued actions made against an older revision are flagged; a
// sheet lists them with 'Resend against Rev N' or 'Discard' per item"; S17 Decision 7; vault/build/assumptions/
// EZD-1412.md Settled "Wording for Josh to confirm": title "Made on an older version", line "These were saved on
// {label}. The office has issued {current label} since.", buttons "Resend against {current label}" and "Discard"): the
// bottom sheet, loaded only when this phone holds a flagged action (FieldPackScreen). Actions are grouped by the
// version they were made on and the one issued since, each group under its line. A failed Resend or Discard says so on
// its row and keeps it.
// EZD-2123 (a11y audit 2026-12-11 A2; AC-EZD-2123-1, -2): built on InlineDialog, not modal: focus moves to Close,
// Escape or a tap outside closes it, and focus goes back to where it was when the sheet came up.
import { useState, type ReactElement } from 'react';
import { InlineDialog } from '../a11y/InlineDialog';
import { Icon } from '../components/icon/Icon';
import type { Language } from '../lib/messages/types';
import { useT } from '../lib/messages';
import type { FieldAction } from '../lib/outbox/field-action';
import { formatMeasure } from './measure';
import { STALE_ACTION_KEYS, staleGroups, versionText } from './stale-actions';
import { resendOps } from './stale-resend';
import type { FieldPack } from './types';
import styles from './StaleActionsSheet.module.css';

export type StaleActionsSheetProps = {
  actions: readonly FieldAction[];
  pack: FieldPack | null;
  language: Language;
  // Resend with the ops re-read on the pack shown (stale-resend.ts).
  onResend: (action: FieldAction, ops: Record<string, unknown>) => Promise<void>;
  onDiscard: (action: FieldAction) => Promise<'done' | 'failed'>;
  onClose: () => void;
};

// A short detail beside the action's name: a measurement's value, a task's text, a note.
function detailOf(a: FieldAction, pack: FieldPack | null, language: Language): string | null {
  if (
    (a.kind === 'measurement' || a.kind === 'conflict_flag') &&
    typeof a.ops.measured === 'number'
  ) {
    return formatMeasure(a.ops.measured);
  }
  if ((a.kind === 'task_check' || a.kind === 'task_photo') && typeof a.ops.taskId === 'string') {
    const task = pack?.tasks?.find((x) => x.id === a.ops.taskId);
    if (task !== undefined) return language === 'es' && task.textEs ? task.textEs : task.textEn;
  }
  return typeof a.ops.note === 'string' && a.ops.note.trim() !== '' ? a.ops.note : null;
}

export function StaleActionsSheet({
  actions,
  pack,
  language,
  onResend,
  onDiscard,
  onClose,
}: StaleActionsSheetProps): ReactElement {
  const t = useT();
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const label = (r: Parameters<typeof versionText>[0]) => {
    const v = versionText(r);
    return v === null ? null : t(v.key, v.params);
  };

  const run = async (a: FieldAction, step: () => Promise<boolean>) => {
    setBusy(a.id);
    setFailed(null);
    let ok = false;
    try {
      ok = await step();
    } catch {
      ok = false;
    }
    setBusy(null);
    if (!ok) setFailed(a.id);
  };

  return (
    <InlineDialog
      onClose={onClose}
      modal={false}
      outsideCloses
      className={styles.sheet}
      aria-label={t('field.pack.stale.title')}
      aria-labelledby={undefined}
      data-testid="stale-actions-sheet"
    >
      <header className={styles.header}>
        <h2 className={styles.title}>{t('field.pack.stale.title')}</h2>
        <button
          type="button"
          className={styles.close}
          aria-label={t('field.pack.stale.close')}
          data-testid="stale-actions-close"
          onClick={onClose}
        >
          <Icon name="close" size={20} />
        </button>
      </header>
      {staleGroups(actions).map((g) => {
        const made = label(g.made);
        const current = label(g.current);
        return (
          <section key={`${made ?? '-'}|${current ?? '-'}`} data-testid="stale-actions-group">
            <p className={styles.line} data-testid="stale-actions-line">
              {made !== null && current !== null
                ? t('field.pack.stale.line', { label: made, current })
                : t('field.pack.stale.line_unnamed')}
            </p>
            <ul className={styles.list}>
              {g.actions.map((a) => {
                const detail = detailOf(a, pack, language);
                return (
                  <li key={a.id} className={styles.item} data-testid="stale-action" data-id={a.id}>
                    <span className={styles.what}>
                      {t(STALE_ACTION_KEYS[a.kind])}
                      {detail === null ? null : <span className={styles.detail}> · {detail}</span>}
                    </span>
                    <span className={styles.actions}>
                      <button
                        type="button"
                        className={`${styles.button} ${styles.primary}`}
                        data-testid="stale-action-resend"
                        disabled={busy !== null}
                        onClick={() =>
                          void run(a, async () => {
                            await onResend(a, resendOps(a, pack));
                            return true;
                          })
                        }
                      >
                        {current === null
                          ? t('field.pack.stale.resend_unnamed')
                          : t('field.pack.stale.resend', { current })}
                      </button>
                      <button
                        type="button"
                        className={styles.button}
                        data-testid="stale-action-discard"
                        disabled={busy !== null}
                        onClick={() => void run(a, async () => (await onDiscard(a)) === 'done')}
                      >
                        {t('field.pack.stale.discard')}
                      </button>
                    </span>
                    {failed === a.id ? (
                      <p className={styles.error} role="alert">
                        {t('field.pack.stale.failed')}
                      </p>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </InlineDialog>
  );
}

export default StaleActionsSheet;
