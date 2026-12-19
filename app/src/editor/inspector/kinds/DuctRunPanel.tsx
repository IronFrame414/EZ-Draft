'use client';
// EZD-2114 (AC-EZD-2114-1, -3; S03 selection rules; vault/build/assumptions/EZD-743.md Settled "Duct run data,
// drawing and wording"; vault/build/assumptions/EZD-2114.md): one duct run alone shows its inspector: its kind (Supply
// or Return), its size (8"Ø, 14"x8", as its label on plan) and the equipment or register at each end (None for an end
// on nothing). The run is reshaped by its point handles and removed by Delete. The status shows under the title;
// without Edit model and the lock the view-only badge shows, as on the other inspectors.
// EZD-2181 (audit 2026-12-17 N15 "make Supply / Return and the size editable in the inspector"): with Edit model and
// the lock, Kind is a Supply / Return choice and Size a box typed as in the Fixtures panel (8" round, 14" x 8"
// rectangular, parseDuctSize); each change is one edit (one undo step); a size that does not read is put back and
// nothing is written. Without them the two read as before.
import { useSyncExternalStore, type ReactElement } from 'react';
import {
  CURRENT_SCHEMA_VERSION,
  DUCT_RUN_KINDS,
  ductSizeLabel,
  parseStoredObject,
  type DuctRunKind,
  type DuctSize,
  type HvacKind,
  type ModelObject,
} from '@ezdraft/geometry';
import { Icon } from '../../../components/icon/Icon';
import { LengthInput } from '../../../components/panel/LengthInput';
import { useT } from '../../../lib/messages';
import type { MessageKey } from '../../../server/messages/catalog';
import type { ModelStore } from '../../model/model-store';
import type { Change, Objects } from '../../model/patches';
import { idKey } from '../../shared/ids';
import { parseDuctSize } from '../../tools/fixture-tool';
import styles from '../InspectorPanel.module.css';

type DuctRun = Extract<ModelObject, { type: 'duct_run' }>;
export type DuctRunStore = Pick<ModelStore, 'getState' | 'subscribe' | 'applyEdit'>;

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

const inches = (n: number): string => `${Number(n.toFixed(2))}"`;

/** EZD-2181: the size as typed in the Size box (8" round, 14" x 8" rectangular), which parseDuctSize reads back. */
export const ductSizeText = (size: DuctSize): string =>
  size.shape === 'round' ? inches(size.diameter) : `${inches(size.width)} x ${inches(size.height)}`;

const sameSize = (a: DuctSize, b: DuctSize): boolean =>
  a.shape === 'round'
    ? b.shape === 'round' && a.diameter === b.diameter
    : b.shape === 'rectangular' && a.width === b.width && a.height === b.height;

/** EZD-2181: the change that sets the run's kind or size, or null when nothing changes or the result is not valid. */
export function ductRunAttributesChange(
  objects: Objects,
  id: string,
  patch: { kind?: DuctRunKind; size?: DuctSize },
): Change | null {
  const run = ductRunOf(objects, id);
  if (run === null) return null;
  const a = run.data.attributes;
  const kind = patch.kind ?? a.kind;
  const size = patch.size ?? a.size;
  if (kind === a.kind && sameSize(size, a.size)) return null;
  const r = parseStoredObject({
    id: run.id,
    type: 'duct_run',
    schema_version: CURRENT_SCHEMA_VERSION,
    data: { ...run.data, attributes: { ...a, kind, size } },
  });
  if (!r.ok || r.object.type !== 'duct_run') return null;
  return {
    id: run.id,
    value: {
      type: 'duct_run',
      schemaVersion: CURRENT_SCHEMA_VERSION,
      data: r.object.data as unknown as Record<string, unknown>,
    },
  };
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
  const commit = (patch: { kind?: DuctRunKind; size?: DuctSize }) => {
    const change = ductRunAttributesChange(store.getState().objects, runId, patch);
    if (change !== null) store.applyEdit([change]);
  };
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
        {canEdit ? (
          <div className={styles.pair}>
            <label className={styles.field}>
              {t('office.duct_run.kind')}
              <select
                className={styles.select}
                data-testid="duct-run-kind-input"
                value={a.kind}
                onChange={(e) => {
                  const v = e.target.value as DuctRunKind;
                  if (DUCT_RUN_KINDS.includes(v)) commit({ kind: v });
                }}
              >
                {DUCT_RUN_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {t(`office.duct_run.kind.${k}`)}
                  </option>
                ))}
              </select>
            </label>
            <label className={styles.field}>
              {t('office.inspector.field.size')}
              <LengthInput
                className={styles.lengthBox}
                type="text"
                autoComplete="off"
                spellCheck={false}
                maxLength={32}
                data-testid="duct-run-size-input"
                value={ductSizeText(a.size)}
                onText={(text) => {
                  const size = parseDuctSize(text);
                  if (size === null) return 'revert';
                  commit({ size });
                  return null;
                }}
              />
            </label>
          </div>
        ) : (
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
        )}
        <div className={styles.pair}>
          <Row testId="duct-run-start" label={t('office.duct_run.start')} value={end(a.startId)} />
          <Row testId="duct-run-end" label={t('office.duct_run.end')} value={end(a.endId)} />
        </div>
      </div>
    </div>
  );
}
