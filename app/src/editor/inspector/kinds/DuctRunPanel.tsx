'use client';
// EZD-2114 (AC-EZD-2114-1, -3; S03 selection rules; vault/build/assumptions/EZD-743.md Settled "Duct run data,
// drawing and wording"; vault/build/assumptions/EZD-2114.md): one duct run alone shows its inspector: its kind (Supply
// or Return), its size (8"Ø, 14"x8", as its label on plan) and the equipment or register at each end (None for an end
// on nothing). Read only: the run is reshaped by its point handles and removed by Delete. The status shows under the
// title; without Edit model and the lock the view-only badge shows, as on the other inspectors.
import { useSyncExternalStore, type ReactElement } from 'react';
import {
  ductSizeLabel,
  parseStoredObject,
  type HvacKind,
  type ModelObject,
} from '@ezdraft/geometry';
import { Icon } from '../../../components/icon/Icon';
import { useT } from '../../../lib/messages';
import type { MessageKey } from '../../../server/messages/catalog';
import type { ModelStore } from '../../model/model-store';
import type { Objects } from '../../model/patches';
import { idKey } from '../../shared/ids';
import styles from '../InspectorPanel.module.css';

type DuctRun = Extract<ModelObject, { type: 'duct_run' }>;
export type DuctRunStore = Pick<ModelStore, 'getState' | 'subscribe'>;

function parsed(objects: Objects, id: string): ModelObject | null {
  const key = idKey(id);
  for (const [k, v] of objects) {
    if (idKey(k) !== key) continue;
    const r = parseStoredObject({ id: k, type: v.type, schema_version: v.schemaVersion, data: v.data });
    return r.ok ? r.object : null;
  }
  return null;
}

/** The duct run `id` names, or null when it is gone or of another type. */
export function ductRunOf(objects: Objects, id: string): DuctRun | null {
  const o = parsed(objects, id);
  return o !== null && o.type === 'duct_run' ? o : null;
}

/** The name of the equipment or register an end is on: its Fixtures panel name; null for none or one that is gone. */
export function ductEndKey(objects: Objects, id: string | null): MessageKey | null {
  if (id === null) return null;
  const o = parsed(objects, id);
  if (o === null || o.type !== 'hvac') return null;
  return hvacNameKey(o.data.attributes.kind);
}

const hvacNameKey = (kind: HvacKind): MessageKey =>
  kind === 'exhaust_fan' ? 'office.fixtures.detail.exhaust_fan' : `office.fixtures.mechanical.${kind}`;

function Row({ testId, label, value }: { testId: string; label: string; value: string }): ReactElement {
  return (
    <div className={styles.field}>
      {label}
      <span className={styles.readOnly} data-testid={testId}>
        {value}
      </span>
    </div>
  );
}

export function DuctRunInspector({
  store,
  runId,
  canEdit,
}: {
  store: DuctRunStore;
  runId: string;
  canEdit: boolean;
}): ReactElement | null {
  const t = useT();
  const objects = useSyncExternalStore(
    store.subscribe,
    () => store.getState().objects,
    () => store.getState().objects,
  );
  const run = ductRunOf(objects, runId);
  if (run === null) return null;
  const a = run.data.attributes;
  const end = (id: string | null) => {
    const key = ductEndKey(objects, id);
    return t(key ?? 'office.duct_run.none');
  };
  return (
    <div className={styles.panel} data-testid="inspector" data-inspector-kind="duct_run">
      <div className={styles.header}>
        <div className={styles.titleBlock}>
          <span className={styles.title} data-testid="inspector-title">
            {t('office.duct_run.title')}
          </span>
          <span className={styles.subtitle} data-testid="inspector-subtitle">
            {t(`office.inspector.status.${run.data.status}`)}
          </span>
        </div>
        {canEdit ? null : (
          <span className={styles.badge} data-testid="inspector-view-only">
            <Icon name="visibility" size={14} />
            {t('office.inspector.view_only')}
          </span>
        )}
      </div>
      <div className={styles.section}>
        <div className={styles.pair}>
          <Row
            testId="duct-run-kind"
            label={t('office.duct_run.kind')}
            value={t(`office.duct_run.kind.${a.kind}`)}
          />
          <Row
            testId="duct-run-size"
            label={t('office.inspector.field.size')}
            value={ductSizeLabel(a.size)}
          />
        </div>
        <div className={styles.pair}>
          <Row testId="duct-run-start" label={t('office.duct_run.start')} value={end(a.startId)} />
          <Row testId="duct-run-end" label={t('office.duct_run.end')} value={end(a.endId)} />
        </div>
      </div>
    </div>
  );
}
