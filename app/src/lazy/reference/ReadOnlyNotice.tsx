'use client';
// EZD-902 (S11 States "Read-only reference": "Reference is read only. Convert a layer to edit it."; vault/build/
// assumptions/EZD-902.md Settled "What locked under the model means"): the notice a Select click that hits only
// reference geometry shows, until the next click elsewhere or the reference goes.
import { useSyncExternalStore, type ReactElement } from 'react';
import type { PlanController } from '../../editor/plan/controller';
import { useT } from '../../lib/messages';
import styles from './ReadOnlyNotice.module.css';

export type ReadOnlyNoticePlan = Pick<PlanController, 'referenceNotice' | 'subscribeReferenceNotice'>;

export function ReadOnlyNotice({ plan }: { plan: ReadOnlyNoticePlan }): ReactElement | null {
  const t = useT();
  const shown = useSyncExternalStore(
    plan.subscribeReferenceNotice,
    plan.referenceNotice,
    () => false,
  );
  if (!shown) return null;
  return (
    <p className={styles.notice} data-testid="reference-read-only" role="status">
      {t('office.reference.read_only')}
    </p>
  );
}
