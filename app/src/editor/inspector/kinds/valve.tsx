'use client';
// EZD-662 (Q-0789; Q-0705 "built in the S03d inspector style with standard drafting marks; no new boards"; phase-57
// EZD-662 "with serves (potable, irrigation) for backflow devices"; vault/build/assumptions/EZD-662.md): one valve,
// regulator or backflow device alone shows its inspector: its type and, for a backflow device, what it serves. A type
// change that crosses between backflow and other kinds sets serves with it (Potable to start, none for the others), so
// the valve stays valid. Each change is one edit (one undo step). Without Edit model and the lock the fields are
// disabled. The status shows under the title; Set status on the selection changes it.
import { useSyncExternalStore, type ReactElement } from 'react';
import {
  CURRENT_SCHEMA_VERSION,
  VALVE_KINDS,
  VALVE_SERVES,
  parseStoredObject,
  type ValveKind,
  type ValveServes,
} from '@ezdraft/geometry';
import { Icon } from '../../../components/icon/Icon';
import { useT } from '../../../lib/messages';
import type { ModelStore } from '../../model/model-store';
import type { Change, Objects } from '../../model/patches';
import { idKey } from '../../shared/ids';
import { servesFor } from '../../tools/valve-tool';
import styles from '../InspectorPanel.module.css';
import { aloneOfType, type InspectorKind, type InspectorKindProps } from './types';

type ValveAttributes = { kind: ValveKind; serves: ValveServes | null };
type ValveEntry = { id: string; status: string; attributes: ValveAttributes; data: Record<string, unknown> };

/** The valve `id` names, or null when it is gone or not a valve. */
export function valveOf(objects: Objects, id: string): ValveEntry | null {
  const key = idKey(id);
  for (const [k, v] of objects) {
    if (idKey(k) !== key) continue;
    if (v.type !== 'valve') return null;
    const r = parseStoredObject({ id: k, type: 'valve', schema_version: v.schemaVersion, data: v.data });
    if (!r.ok || r.object.type !== 'valve') return null;
    return {
      id: k,
      status: r.object.data.status,
      attributes: r.object.data.attributes,
      data: r.object.data as unknown as Record<string, unknown>,
    };
  }
  return null;
}

/**
 * The change that sets the valve's type or serves, or null when nothing changes or the result is not valid. A new type
 * keeps serves when both are backflow kinds, starts it at Potable when only the new one is, and clears it otherwise.
 */
export function valveAttributesChange(objects: Objects, id: string, patch: Partial<ValveAttributes>): Change | null {
  const valve = valveOf(objects, id);
  if (valve === null) return null;
  const kind = patch.kind ?? valve.attributes.kind;
  const next: ValveAttributes = { kind, serves: servesFor(kind, patch.serves ?? valve.attributes.serves) };
  if (next.kind === valve.attributes.kind && next.serves === valve.attributes.serves) return null;
  const r = parseStoredObject({
    id: valve.id,
    type: 'valve',
    schema_version: CURRENT_SCHEMA_VERSION,
    data: { ...valve.data, attributes: next },
  });
  if (!r.ok) return null;
  return {
    id: valve.id,
    value: {
      type: 'valve',
      schemaVersion: CURRENT_SCHEMA_VERSION,
      data: r.object.data as unknown as Record<string, unknown>,
    },
  };
}

export function ValveInspector({
  store,
  valveId,
  canEdit,
}: {
  store: Pick<ModelStore, 'getState' | 'subscribe' | 'applyEdit'>;
  valveId: string;
  canEdit: boolean;
}): ReactElement | null {
  const t = useT();
  const objects = useSyncExternalStore(
    store.subscribe,
    () => store.getState().objects,
    () => store.getState().objects,
  );
  const valve = valveOf(objects, valveId);
  if (valve === null) return null;
  const a = valve.attributes;
  const commit = (patch: Partial<ValveAttributes>) => {
    const change = valveAttributesChange(store.getState().objects, valveId, patch);
    if (change !== null) store.applyEdit([change]);
  };
  return (
    <div className={styles.panel} data-testid="inspector" data-inspector-kind="valve">
      <div className={styles.header}>
        <div className={styles.titleBlock}>
          <span className={styles.title} data-testid="inspector-title">
            {t(`office.inspector.valve.kind.${a.kind}`)}
          </span>
          <span className={styles.subtitle} data-testid="inspector-subtitle">
            {t(`office.inspector.status.${valve.status as 'existing' | 'demo' | 'new'}`)}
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
          {t('office.inspector.valve.kind')}
          <select
            className={styles.select}
            data-testid="valve-kind"
            value={a.kind}
            disabled={!canEdit}
            onChange={(e) => {
              const v = e.target.value as ValveKind;
              if (VALVE_KINDS.includes(v)) commit({ kind: v });
            }}
          >
            {VALVE_KINDS.map((k) => (
              <option key={k} value={k}>
                {t(`office.inspector.valve.kind.${k}`)}
              </option>
            ))}
          </select>
        </label>
        {a.serves === null ? null : (
          <label className={styles.field}>
            {t('office.inspector.valve.serves')}
            <select
              className={styles.select}
              data-testid="valve-serves"
              value={a.serves}
              disabled={!canEdit}
              onChange={(e) => {
                const v = e.target.value as ValveServes;
                if (VALVE_SERVES.includes(v)) commit({ serves: v });
              }}
            >
              {VALVE_SERVES.map((v) => (
                <option key={v} value={v}>
                  {t(`office.inspector.valve.serves.${v}`)}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
    </div>
  );
}

function Panel({ ctx, id }: InspectorKindProps) {
  return <ValveInspector key={id} store={ctx.store} valveId={id} canEdit={ctx.canEdit} />;
}

export const kind: InspectorKind = {
  id: 'valve',
  order: 59.8,
  match: (ctx) => aloneOfType(ctx, 'valve'),
  Panel,
};
