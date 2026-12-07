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
// EZD-922a (R26 R16 "unsupported entity types are counted and shown per reference as "N entities of type X not
// drawn""; board S11 status bar "Not drawn 3 entities · 1 type"; vault/build/assumptions/EZD-922a.md Settled "Not
// drawn readout"): in reference mode, with the drawn version's not-read counts (from `listing`'s current ready
// version, as the part draws, or `notRead`), "Not drawn" with
// "{n} entities · {t} types" after Aligned, hidden at 0. It opens an EZD-219 popover listing, most first,
// "{n} entities of type {X} not drawn".
import { useSyncExternalStore, type ReactElement } from 'react';
import { StatusItem } from '../../components/shell/StatusBar';
import styles from '../../editor/status/PlanStatus.module.css';
import { StatusPopover } from '../../editor/status/PlanStatus';
import type { ReferenceStatusStore } from '../../editor/plan/ReferenceDrawing';
import { useT } from '../../lib/messages';
import type { MessageKey } from '../../server/messages/catalog';
import { alignedReadout } from './alignment';
import { layerCounts, type ReferenceView } from './reference-view';
import type { ReferenceListing } from './ReferencePart';

// The unit names the conversion writes (reference_drawing.units). EZD-922a: moved here from
// editor/plan/ReferenceDrawing.tsx, its only reader, so they load with the module.
export const REFERENCE_UNITS = [
  'inches',
  'feet',
  'millimeters',
  'centimeters',
  'meters',
  'unitless',
] as const;

const noView = () => () => {};

/** EZD-922a: the not-read counts as rows, most first (then by type name), and their totals. */
export function notDrawnRows(notRead: Readonly<Record<string, number>>): {
  rows: Array<{ type: string; count: number }>;
  entities: number;
  types: number;
} {
  const rows = Object.entries(notRead)
    .filter(([, n]) => Number.isInteger(n) && n > 0)
    .map(([type, count]) => ({ type, count }))
    .sort((a, b) => b.count - a.count || (a.type < b.type ? -1 : a.type > b.type ? 1 : 0));
  return { rows, entities: rows.reduce((sum, r) => sum + r.count, 0), types: rows.length };
}
const noState = () => null;

export function ReferenceStatusItems(props: {
  status: ReferenceStatusStore;
  view?: ReferenceView;
  // EZD-922a: the drawn version's entities not drawn, by DXF type (reference mode only).
  notRead?: Readonly<Record<string, number>>;
  listing?: ReferenceListing | null;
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
  const notRead =
    props.notRead ??
    props.listing?.references.find((r) => r.status === 'ready' && r.isCurrent !== false)?.notRead;
  const notDrawn = notRead && typeof notRead === 'object' ? notDrawnRows(notRead) : null;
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
      {notDrawn !== null && notDrawn.entities > 0 ? (
        <StatusPopover
          testId="status-reference-not-drawn"
          label="office.reference.not_drawn"
          value={t('office.reference.not_drawn_value', {
            entities: t('office.reference.not_drawn_entities', { count: notDrawn.entities }),
            types: t('office.reference.not_drawn_types', { count: notDrawn.types }),
          })}
          dialogLabel="office.reference.not_drawn_title"
          focusSelector="[data-not-drawn-list]"
        >
          {() => (
            <div className={styles.group} role="list" tabIndex={-1} data-not-drawn-list="">
              {notDrawn.rows.map((r) => (
                <div
                  key={r.type}
                  role="listitem"
                  className={styles.option}
                  data-testid="status-reference-not-drawn-row"
                  data-type={r.type}
                >
                  {t('office.reference.not_drawn_row', { count: r.count, type: r.type })}
                </div>
              ))}
            </div>
          )}
        </StatusPopover>
      ) : null}
    </>
  );
}
