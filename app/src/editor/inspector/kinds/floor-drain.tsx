'use client';
// EZD-661 (Q-0789; Q-0705 "built in the S03d inspector style ... no new boards"; phase-57 EZD-661 "Inspector under
// Code: outlet size, removable strainer, trap seal protection (trap primer, barrier device, none)";
// vault/build/assumptions/EZD-661.md Settled wording row): the floor drain's Code fields, shown under the fixture's
// own inspector (kinds/objects.tsx), as the glass block's are.
// - Outlet size: a list of pipe sizes in inches (vault/build/assumptions/EZD-661.md), Not set first.
// - Removable strainer: Not set, Yes, No.
// - Trap seal protection: Not set, Trap primer, Barrier device, None.
// Each change is one edit (one undo step); Not set stores null. The rest of the stored data is kept as it is. Without
// Edit model and the lock the fields are disabled.
import { useSyncExternalStore, type ReactElement } from 'react';
import {
  CURRENT_SCHEMA_VERSION,
  TRAP_SEAL_PROTECTIONS,
  parseStoredObject,
  pipeSizeLabel,
  type ModelObject,
  type TrapSealProtection,
} from '@ezdraft/geometry';
import { useT } from '../../../lib/messages';
import type { ModelStore } from '../../model/model-store';
import type { Change, Objects } from '../../model/patches';
import { idKey } from '../../shared/ids';
import styles from '../InspectorPanel.module.css';
import type { InspectorKindContext } from './types';

type Fixture = Extract<ModelObject, { type: 'fixture' }>;
export type FloorDrainPatch = {
  outletSize?: number | null;
  removableStrainer?: boolean | null;
  trapSealProtection?: TrapSealProtection | null;
};

// The outlet sizes offered, in inches: the drain pipe sizes of P-140's table with 1-1/4 in. below them.
export const FLOOR_DRAIN_OUTLET_SIZES: readonly number[] = [1.25, 1.5, 2, 2.5, 3, 4];

/** The floor drain `id` names, or null when it is gone or not a floor drain. */
export function floorDrainOf(objects: Objects, id: string): Fixture | null {
  const key = idKey(id);
  for (const [k, v] of objects) {
    if (idKey(k) !== key) continue;
    if (v.type !== 'fixture') return null;
    const r = parseStoredObject({ id: k, type: 'fixture', schema_version: v.schemaVersion, data: v.data });
    if (!r.ok || r.object.type !== 'fixture') return null;
    return r.object.data.attributes.kind === 'floor_drain' ? r.object : null;
  }
  return null;
}

/** The change that sets some of the drain's Code values, or null when nothing changes or the result is not valid. */
export function floorDrainChange(objects: Objects, id: string, patch: FloorDrainPatch): Change | null {
  const o = floorDrainOf(objects, id);
  if (o === null) return null;
  const before = o.data.attributes as Record<string, unknown>;
  const keys = Object.keys(patch) as (keyof FloorDrainPatch)[];
  if (keys.every((k) => (before[k] ?? null) === (patch[k] ?? null))) return null;
  const stored = objects.get(o.id)!;
  const data = { ...stored.data, attributes: { ...(stored.data.attributes as object), ...patch } };
  const r = parseStoredObject({ id: o.id, type: 'fixture', schema_version: CURRENT_SCHEMA_VERSION, data });
  if (!r.ok) return null;
  return { id: o.id, value: { ...stored, schemaVersion: CURRENT_SCHEMA_VERSION, data } };
}

const NOT_SET = 'not_set';
const yesNo = (v: boolean | null | undefined) => (v == null ? NOT_SET : v ? 'yes' : 'no');
type Store = Pick<ModelStore, 'getState' | 'subscribe' | 'applyEdit'>;

export function FloorDrainCode({
  store,
  id,
  canEdit,
}: {
  store: Store;
  id: string;
  canEdit: boolean;
}): ReactElement | null {
  const t = useT();
  const objects = useSyncExternalStore(
    store.subscribe,
    () => store.getState().objects,
    () => store.getState().objects,
  );
  const o = floorDrainOf(objects, id);
  if (o === null) return null;
  const a = o.data.attributes;
  const off = !canEdit;
  const commit = (patch: FloorDrainPatch) => {
    const change = floorDrainChange(store.getState().objects, id, patch);
    if (change !== null) store.applyEdit([change]);
  };
  const outlet = a.outletSize ?? null;
  // A stored size not in the list is still shown as it is.
  const sizes =
    outlet === null || FLOOR_DRAIN_OUTLET_SIZES.includes(outlet)
      ? FLOOR_DRAIN_OUTLET_SIZES
      : [...FLOOR_DRAIN_OUTLET_SIZES, outlet].sort((x, y) => x - y);

  return (
    <div className={styles.section} data-testid="floor-drain-code">
      <span className={styles.head}>{t('office.code.section')}</span>
      <label className={styles.field}>
        {t('office.inspector.floor_drain.outlet_size')}
        <select
          className={styles.select}
          data-testid="floor-drain-outlet-size"
          value={outlet === null ? NOT_SET : String(outlet)}
          disabled={off}
          onChange={(e) => commit({ outletSize: e.target.value === NOT_SET ? null : Number(e.target.value) })}
        >
          <option value={NOT_SET}>{t('office.code.not_set')}</option>
          {sizes.map((s) => (
            <option key={s} value={String(s)}>
              {pipeSizeLabel(s)}
            </option>
          ))}
        </select>
      </label>
      <label className={styles.field}>
        {t('office.inspector.floor_drain.removable_strainer')}
        <select
          className={styles.select}
          data-testid="floor-drain-removable-strainer"
          value={yesNo(a.removableStrainer)}
          disabled={off}
          onChange={(e) => {
            const v = e.target.value;
            commit({ removableStrainer: v === NOT_SET ? null : v === 'yes' });
          }}
        >
          {([NOT_SET, 'yes', 'no'] as const).map((v) => (
            <option key={v} value={v}>
              {t(`office.code.${v}`)}
            </option>
          ))}
        </select>
      </label>
      <label className={styles.field}>
        {t('office.inspector.floor_drain.trap_seal')}
        <select
          className={styles.select}
          data-testid="floor-drain-trap-seal"
          value={a.trapSealProtection ?? NOT_SET}
          disabled={off}
          onChange={(e) => {
            const v = e.target.value;
            commit({
              trapSealProtection: (TRAP_SEAL_PROTECTIONS as readonly string[]).includes(v)
                ? (v as TrapSealProtection)
                : null,
            });
          }}
        >
          <option value={NOT_SET}>{t('office.code.not_set')}</option>
          {TRAP_SEAL_PROTECTIONS.map((v) => (
            <option key={v} value={v}>
              {t(`office.inspector.floor_drain.trap_seal.${v}`)}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

/** The section for the one selected object when it is a floor drain, shown under its inspector; nothing otherwise. */
export function FloorDrainSection({ ctx, id }: { ctx: InspectorKindContext; id: string }): ReactElement | null {
  if (floorDrainOf(ctx.objects, id) === null) return null;
  return <FloorDrainCode key={`floor-drain-${id}`} store={ctx.store} id={id} canEdit={ctx.canEdit} />;
}
