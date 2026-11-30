'use client';
// EZD-901b (board S11 status bar "Units inches · 1 unit = 1""; vault/build/assumptions/EZD-901b.md Settled "Units
// readout", "Loading and the worker"; CLAUDE.md rule 11 "a page sends only its own messages"): the reference
// drawing's Units item and "Loading layers {n} of {m}" while its visible layers load. They load with the reference
// module and its messages (screen "reference"), and the plan's status bar shows them before Cursor.
import { useSyncExternalStore, type ReactElement } from 'react';
import { StatusItem } from '../../components/shell/StatusBar';
import styles from '../../editor/status/PlanStatus.module.css';
import { REFERENCE_UNITS, type ReferenceStatusStore } from '../../editor/plan/ReferenceDrawing';
import { useT } from '../../lib/messages';
import type { MessageKey } from '../../server/messages/catalog';

export function ReferenceStatusItems(props: { status: ReferenceStatusStore }): ReactElement | null {
  const t = useT();
  const { status } = props;
  const s = useSyncExternalStore(status.subscribe, status.get, status.get);
  if (s === null) return null;
  const unit = (REFERENCE_UNITS as readonly string[]).includes(s.units) ? s.units : 'unitless';
  return (
    <>
      {s.loading !== null ? (
        <span
          className={styles.item}
          data-status-item=""
          data-testid="status-reference-loading"
          role="status"
        >
          {t('office.reference.loading', { n: s.loading.n, m: s.loading.m })}
        </span>
      ) : null}
      <StatusItem label="office.reference.units">
        <span data-testid="status-reference-units">
          {t('office.reference.units_value', {
            unit: t(`office.reference.unit_${unit}` as MessageKey),
            length: t(`office.reference.length_${unit}` as MessageKey),
          })}
        </span>
      </StatusItem>
    </>
  );
}
