'use client';
// EZD-659 (Q-0789; Q-0705 "built in the S03d inspector style with standard drafting marks; no new boards"; phase-57
// EZD-659 "Inspector: kind, indoor or outdoor, self-contained listed unit, and under Code: listed integral GFCI";
// AC-EZD-659-3; vault/build/assumptions/EZD-659.md): one pool or spa alone shows its inspector. Each change is one edit
// (one undo step). Without Edit model and the lock the fields are disabled. The status shows under the title; Set
// status on the selection changes it.
import { useSyncExternalStore, type ReactElement } from 'react';
import {
  CURRENT_SCHEMA_VERSION,
  POOL_KINDS,
  parseStoredObject,
  type PoolKind,
} from '@ezdraft/geometry';
import { Icon } from '../../../components/icon/Icon';
import { useT } from '../../../lib/messages';
import type { ModelStore } from '../../model/model-store';
import type { Change, Objects } from '../../model/patches';
import { idKey } from '../../shared/ids';
import styles from '../InspectorPanel.module.css';
import { aloneOfType, type InspectorKind, type InspectorKindProps } from './types';

type PoolAttributes = {
  kind: PoolKind;
  indoor: boolean;
  selfContained: boolean;
  integralGfci: boolean | null;
  rimHeight: number | null;
};
type PoolEntry = {
  id: string;
  status: string;
  attributes: PoolAttributes;
  data: Record<string, unknown>;
};

/** The pool or spa `id` names, or null when it is gone or not a pool. */
export function poolOf(objects: Objects, id: string): PoolEntry | null {
  const key = idKey(id);
  for (const [k, v] of objects) {
    if (idKey(k) !== key) continue;
    if (v.type !== 'pool') return null;
    const r = parseStoredObject({
      id: k,
      type: 'pool',
      schema_version: v.schemaVersion,
      data: v.data,
    });
    if (!r.ok || r.object.type !== 'pool') return null;
    return {
      id: k,
      status: r.object.data.status,
      attributes: r.object.data.attributes,
      data: r.object.data as unknown as Record<string, unknown>,
    };
  }
  return null;
}

/** The change that sets some of the pool's attributes, or null when nothing changes or the result is not valid. */
export function poolAttributesChange(
  objects: Objects,
  id: string,
  patch: Partial<Omit<PoolAttributes, 'rimHeight'>>,
): Change | null {
  const pool = poolOf(objects, id);
  if (pool === null) return null;
  const next = { ...pool.attributes, ...patch };
  const keys = Object.keys(patch) as (keyof typeof patch)[];
  if (keys.every((k) => pool.attributes[k] === next[k])) return null;
  const data = { ...pool.data, attributes: next };
  const r = parseStoredObject({
    id: pool.id,
    type: 'pool',
    schema_version: CURRENT_SCHEMA_VERSION,
    data,
  });
  if (!r.ok) return null;
  return {
    id: pool.id,
    value: {
      type: 'pool',
      schemaVersion: CURRENT_SCHEMA_VERSION,
      data: r.object.data as unknown as Record<string, unknown>,
    },
  };
}

const GFCI_VALUES = ['not_set', 'yes', 'no'] as const;
const gfciValue = (v: boolean | null) => (v === null ? 'not_set' : v ? 'yes' : 'no');

export function PoolInspector({
  store,
  poolId,
  canEdit,
}: {
  store: Pick<ModelStore, 'getState' | 'subscribe' | 'applyEdit'>;
  poolId: string;
  canEdit: boolean;
}): ReactElement | null {
  const t = useT();
  const objects = useSyncExternalStore(
    store.subscribe,
    () => store.getState().objects,
    () => store.getState().objects,
  );
  const pool = poolOf(objects, poolId);
  if (pool === null) return null;
  const a = pool.attributes;
  const commit = (patch: Partial<Omit<PoolAttributes, 'rimHeight'>>) => {
    const change = poolAttributesChange(store.getState().objects, poolId, patch);
    if (change !== null) store.applyEdit([change]);
  };
  return (
    <div className={styles.panel} data-testid="inspector" data-inspector-kind="pool">
      <div className={styles.header}>
        <div className={styles.titleBlock}>
          <span className={styles.title} data-testid="inspector-title">
            {t(`office.inspector.pool.kind.${a.kind}`)}
          </span>
          <span className={styles.subtitle} data-testid="inspector-subtitle">
            {t(`office.inspector.status.${pool.status as 'existing' | 'demo' | 'new'}`)}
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
        <label className={styles.field}>
          {t('office.inspector.pool.kind')}
          <select
            className={styles.select}
            data-testid="pool-kind"
            value={a.kind}
            disabled={!canEdit}
            onChange={(e) => {
              const v = e.target.value as PoolKind;
              if (POOL_KINDS.includes(v)) commit({ kind: v });
            }}
          >
            {POOL_KINDS.map((k) => (
              <option key={k} value={k}>
                {t(`office.inspector.pool.kind.${k}`)}
              </option>
            ))}
          </select>
        </label>
        <label className={styles.check}>
          <input
            type="checkbox"
            data-testid="pool-indoor"
            checked={a.indoor}
            disabled={!canEdit}
            onChange={(e) => commit({ indoor: e.target.checked })}
          />
          {t('office.inspector.pool.indoor')}
        </label>
        <label className={styles.check}>
          <input
            type="checkbox"
            data-testid="pool-self-contained"
            checked={a.selfContained}
            disabled={!canEdit}
            onChange={(e) => commit({ selfContained: e.target.checked })}
          />
          {t('office.inspector.pool.self_contained')}
        </label>
      </div>
      <div className={styles.section} data-testid="pool-code">
        <span className={styles.head}>{t('office.code.section')}</span>
        <label className={styles.field}>
          {t('office.inspector.pool.integral_gfci')}
          <select
            className={styles.select}
            data-testid="pool-integral-gfci"
            value={gfciValue(a.integralGfci)}
            disabled={!canEdit}
            onChange={(e) => {
              const v = e.target.value;
              commit({ integralGfci: v === 'not_set' ? null : v === 'yes' });
            }}
          >
            {GFCI_VALUES.map((v) => (
              <option key={v} value={v}>
                {t(`office.code.${v}`)}
              </option>
            ))}
          </select>
        </label>
      </div>
    </div>
  );
}

function Panel({ ctx, id }: InspectorKindProps) {
  return <PoolInspector key={id} store={ctx.store} poolId={id} canEdit={ctx.canEdit} />;
}

export const kind: InspectorKind = {
  id: 'pool',
  order: 55,
  match: (ctx) => aloneOfType(ctx, 'pool'),
  Panel,
};
