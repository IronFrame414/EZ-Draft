'use client';
// EZD-901b (board S11 status bar "Units inches · 1 unit = 1""; vault/build/assumptions/EZD-901b.md Settled "Units
// readout", "Loading and the worker"; CLAUDE.md rule 11 "a page sends only its own messages"): the reference
// drawing's Units item and "Loading layers {n} of {m}" while its visible layers load. They load with the reference
// module and its messages (screen "reference"), and the plan's status bar shows them before Cursor.
// EZD-904 (S11 Layout "status bar adds File, Units, Layers"; board S11 status bar "File A-101_FloorPlan_RevC.dxf",
// "Layers 24 · 10 shown · 4 converted"; vault/build/assumptions/EZD-904.md Settled "Layer list"): in reference mode
// (`view` given) File before Units and Layers after it.
// EZD-903 (S11 Layout "status bar adds File, Units, Layers, Aligned"; vault/build/assumptions/EZD-903.md Settled
// "Aligned readout"): in reference mode Aligned after Layers: "Not aligned", "2 points · {residual} offset" or
// "1 point · {rotation}° · {residual} offset".
import { useSyncExternalStore, type ReactElement } from 'react';
import { StatusItem } from '../../components/shell/StatusBar';
import styles from '../../editor/status/PlanStatus.module.css';
import { REFERENCE_UNITS, type ReferenceStatusStore } from '../../editor/plan/ReferenceDrawing';
import { useT } from '../../lib/messages';
import type { MessageKey } from '../../server/messages/catalog';
import { alignedReadout } from './alignment';
import { layerCounts, type ReferenceView } from './reference-view';

const noView = () => () => {};
const noState = () => null;

export function ReferenceStatusItems(props: {
  status: ReferenceStatusStore;
  view?: ReferenceView;
}): ReactElement | null {
  const t = useT();
  const { status, view } = props;
  const s = useSyncExternalStore(status.subscribe, status.get, status.get);
  const v = useSyncExternalStore(
    view?.subscribe ?? noView,
    view?.get ?? noState,
    view?.get ?? noState,
  );
  if (s === null) return null;
  const counts = v === null ? null : layerCounts(v);
  const aligned = v === null ? null : alignedReadout(v.alignment);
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
      {v !== null && v.fileName !== null ? (
        <StatusItem label="office.reference.file">
          <span data-testid="status-reference-file">{v.fileName}</span>
        </StatusItem>
      ) : null}
      <StatusItem label="office.reference.units">
        <span data-testid="status-reference-units">
          {t('office.reference.units_value', {
            unit: t(`office.reference.unit_${unit}` as MessageKey),
            length: t(`office.reference.length_${unit}` as MessageKey),
          })}
        </span>
      </StatusItem>
      {counts !== null ? (
        <StatusItem label="office.reference.layers">
          <span data-testid="status-reference-layers">
            {t('office.reference.layers_status', counts)}
          </span>
        </StatusItem>
      ) : null}
      {aligned !== null ? (
        <StatusItem label="office.reference.aligned">
          <span data-testid="status-reference-aligned">
            {aligned.key === 'office.reference.not_aligned'
              ? t(aligned.key)
              : t(aligned.key, aligned.params)}
          </span>
        </StatusItem>
      ) : null}
    </>
  );
}
