'use client';
// EZD-3067 (AC-EZD-3067-1): the status bar's model counts for the open floor. Read from the model store as one
// string, so the item renders again only when a count changes (an edit, a delete, an undo or a floor switch), never
// on a pointer move.
import type { ReactElement } from 'react';
import { useStore } from 'zustand';
import { StatusItem } from '../../components/shell/StatusBar';
import { useT } from '../../lib/messages';
import type { FloorChoice } from '../floors/floors';
import { useChosenFloor } from '../floors/use-chosen-floor';
import type { ModelStore } from '../model/model-store';
import { openFloorId } from '../plan/batches';
import { modelCounts } from './model-counts';
import styles from './PlanStatus.module.css';
import { PlanStatusStart } from './PlanStatus';

export function PlanCounts({
  store,
  floors,
}: {
  store: ModelStore;
  floors?: FloorChoice;
}): ReactElement {
  const t = useT();
  const chosen = useChosenFloor(floors);
  const key = useStore(store, (s) => {
    const c = modelCounts(
      s.objects,
      floors === undefined ? undefined : openFloorId(s.objects, chosen),
    );
    return `${c.walls},${c.openings},${c.cabinets},${c.devices}`;
  });
  const [walls, openings, cabinets, devices] = key.split(',').map(Number);
  const text = t('office.status.counts_value', { walls, openings, cabinets, devices });
  return (
    <div className={styles.counts}>
      <StatusItem label="office.status.counts" title={text}>
        <span data-testid="status-counts" data-counts={key}>
          {text}
        </span>
      </StatusItem>
    </div>
  );
}

// EZD-3067: the plan's start items (View, Scale, Snap), then the model counts once the session is open. The counts
// are a cell that gives way (cut with an ellipsis, full text as tooltip) when the bar runs out of room (EZD-1981), so
// they sit in the start group, which shrinks; kept here so ProjectEditor stays under its size limit (EZD-1914).
export function PlanStatusStartWithCounts({
  store,
  floors,
  ...start
}: Parameters<typeof PlanStatusStart>[0] & {
  store: ModelStore | undefined;
  floors: FloorChoice | null;
}): ReactElement {
  return (
    <>
      <PlanStatusStart {...start} />
      {store !== undefined ? <PlanCounts store={store} floors={floors ?? undefined} /> : null}
    </>
  );
}
