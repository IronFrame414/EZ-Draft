'use client';
// EZD-666 (Q-0791; Q-0705 "built in the S03d inspector style ... no new boards"; phase-58 EZD-666 "Inspector in the
// S03d style: width, depth, Mount (microwave), Connection"; vault/build/assumptions/EZD-666.md Settled wording row
// "inspector Mount (Over the range, Countertop, Built-in, Drawer), Connection (Hard-wired, Cord and plug)"): the
// microwave's and wall oven's own fields, shown under the fixture's inspector (kinds/objects.tsx), as the floor drain's
// are. The Code section below them is EZD-620's (CodeSection.tsx), from the rule registry.
// - Width and Depth: a length box each, committed on Enter or on leaving it.
// - Mount (microwave only): Not set, Over the range, Countertop, Built-in, Drawer.
// - Connection: Not set, Hard-wired, Cord and plug.
// Each change is one edit (one undo step); Not set stores null. The rest of the stored data is kept as it is. Without
// Edit model and the lock the fields are disabled.
import { useSyncExternalStore, type ReactElement } from 'react';
import {
  APPLIANCE_CONNECTIONS,
  CONNECTION_FIXTURE_KINDS,
  CURRENT_SCHEMA_VERSION,
  MICROWAVE_MOUNTS,
  formatLength,
  parseLength,
  parseStoredObject,
  type ApplianceConnection,
  type MicrowaveMount,
  type ModelObject,
} from '@ezdraft/geometry';
import { LengthInput } from '../../../components/panel/LengthInput';
import { useT } from '../../../lib/messages';
import type { MessageKey } from '../../../server/messages/catalog';
import type { ModelStore } from '../../model/model-store';
import type { Change, Objects } from '../../model/patches';
import { idKey } from '../../shared/ids';
import styles from '../InspectorPanel.module.css';
import type { InspectorKindContext } from './types';

type Fixture = Extract<ModelObject, { type: 'fixture' }>;
export type MicrowaveOvenPatch = {
  width?: number;
  depth?: number;
  mount?: MicrowaveMount | null;
  connection?: ApplianceConnection | null;
};

const KINDS: readonly string[] = CONNECTION_FIXTURE_KINDS;

/** The microwave or wall oven `id` names, or null when it is gone or another kind. */
export function microwaveOvenOf(objects: Objects, id: string): Fixture | null {
  const key = idKey(id);
  for (const [k, v] of objects) {
    if (idKey(k) !== key) continue;
    if (v.type !== 'fixture') return null;
    const r = parseStoredObject({
      id: k,
      type: 'fixture',
      schema_version: v.schemaVersion,
      data: v.data,
    });
    if (!r.ok || r.object.type !== 'fixture') return null;
    return KINDS.includes(r.object.data.attributes.kind) ? r.object : null;
  }
  return null;
}

/** The change that sets some of its values, or null when nothing changes or the result is not valid. */
export function microwaveOvenChange(
  objects: Objects,
  id: string,
  patch: MicrowaveOvenPatch,
): Change | null {
  const o = microwaveOvenOf(objects, id);
  if (o === null) return null;
  const before = o.data.attributes as Record<string, unknown>;
  const keys = Object.keys(patch) as (keyof MicrowaveOvenPatch)[];
  if (keys.every((k) => (before[k] ?? null) === (patch[k] ?? null))) return null;
  const stored = objects.get(o.id)!;
  const data = { ...stored.data, attributes: { ...(stored.data.attributes as object), ...patch } };
  const r = parseStoredObject({
    id: o.id,
    type: 'fixture',
    schema_version: CURRENT_SCHEMA_VERSION,
    data,
  });
  if (!r.ok) return null;
  return { id: o.id, value: { ...stored, schemaVersion: CURRENT_SCHEMA_VERSION, data } };
}

const NOT_SET = 'not_set';
type Store = Pick<ModelStore, 'getState' | 'subscribe' | 'applyEdit'>;

export function MicrowaveOvenFields({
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
  const o = microwaveOvenOf(objects, id);
  if (o === null) return null;
  const a = o.data.attributes;
  const off = !canEdit;
  const commit = (patch: MicrowaveOvenPatch) => {
    const change = microwaveOvenChange(store.getState().objects, id, patch);
    if (change !== null) store.applyEdit([change]);
  };
  const size = (key: 'width' | 'depth', label: MessageKey) => (
    <label className={styles.field}>
      {t(label)}
      <LengthInput
        className={styles.lengthBox}
        type="text"
        autoComplete="off"
        spellCheck={false}
        maxLength={32}
        disabled={off}
        data-testid={`appliance-${key}`}
        value={formatLength(a[key], 16)}
        onText={(text) => {
          const p = parseLength(text, 'positive');
          if (!p.ok) return p.messageKey;
          commit({ [key]: p.inches });
          return null;
        }}
        errorAs="span"
        errorClassName={styles.error}
        errorTestId={`appliance-${key}-error`}
      />
    </label>
  );

  return (
    <div className={styles.section} data-testid="appliance-fields">
      <div className={styles.grid2}>
        {size('width', 'office.inspector.appliance.width')}
        {size('depth', 'office.inspector.appliance.depth')}
      </div>
      {a.kind === 'microwave' ? (
        <label className={styles.field}>
          {t('office.inspector.appliance.mount')}
          <select
            className={styles.select}
            data-testid="appliance-mount"
            value={a.mount ?? NOT_SET}
            disabled={off}
            onChange={(e) => {
              const v = e.target.value;
              commit({
                mount: (MICROWAVE_MOUNTS as readonly string[]).includes(v)
                  ? (v as MicrowaveMount)
                  : null,
              });
            }}
          >
            <option value={NOT_SET}>{t('office.code.not_set')}</option>
            {MICROWAVE_MOUNTS.map((v) => (
              <option key={v} value={v}>
                {t(`office.inspector.appliance.mount.${v}`)}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <label className={styles.field}>
        {t('office.inspector.appliance.connection')}
        <select
          className={styles.select}
          data-testid="appliance-connection"
          value={a.connection ?? NOT_SET}
          disabled={off}
          onChange={(e) => {
            const v = e.target.value;
            commit({
              connection: (APPLIANCE_CONNECTIONS as readonly string[]).includes(v)
                ? (v as ApplianceConnection)
                : null,
            });
          }}
        >
          <option value={NOT_SET}>{t('office.code.not_set')}</option>
          {APPLIANCE_CONNECTIONS.map((v) => (
            <option key={v} value={v}>
              {t(`office.inspector.appliance.connection.${v}`)}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

/** The section for the one selected object when it is a microwave or wall oven; nothing otherwise. */
export function MicrowaveOvenSection({
  ctx,
  id,
}: {
  ctx: InspectorKindContext;
  id: string;
}): ReactElement | null {
  if (microwaveOvenOf(ctx.objects, id) === null) return null;
  return (
    <MicrowaveOvenFields key={`appliance-${id}`} store={ctx.store} id={id} canEdit={ctx.canEdit} />
  );
}
