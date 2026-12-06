'use client';
// EZD-647 (Q-0789; Q-0705 "built in the S03d inspector style with standard drafting marks; no new boards"; phase-57
// EZD-647 "Inspectors in the S03d style: guard height, infill (balusters, cable, glass, solid), largest opening, drop
// height, existing guard sound (Code section)"; AC-EZD-647-3; vault/build/assumptions/EZD-647.md Settled wording): the
// guard inspector, and the helpers the ramp and loft inspectors share. Each change is one edit (one undo step): a list
// or a tick on change, a length on Enter or on leaving its box (LengthInput). Without Edit model and the lock the
// fields are disabled. The status shows under the title; Set status on the selection changes it.
import { useSyncExternalStore, type ReactElement, type ReactNode } from 'react';
import {
  CURRENT_SCHEMA_VERSION,
  GUARD_INFILLS,
  formatLength,
  parseLength,
  parseStoredObject,
  type GuardInfill,
  type LengthFieldKind,
  type ModelObject,
} from '@ezdraft/geometry';
import { Icon } from '../../../components/icon/Icon';
import { LengthInput } from '../../../components/panel/LengthInput';
import { useT } from '../../../lib/messages';
import type { MessageKey } from '../../../server/messages/catalog';
import type { ModelStore } from '../../model/model-store';
import type { Change, Objects } from '../../model/patches';
import { idKey } from '../../shared/ids';
import styles from '../InspectorPanel.module.css';

export type RailType = 'guard' | 'ramp' | 'loft';
export type RailData<T extends RailType> = Extract<ModelObject, { type: T }>['data'];
export type RailStore = Pick<ModelStore, 'getState' | 'subscribe' | 'applyEdit'>;

/** The guard, ramp or loft `id` names, or null when it is gone or of another type. */
export function railOf<T extends RailType>(
  objects: Objects,
  id: string,
  type: T,
): { id: string; data: RailData<T> } | null {
  const key = idKey(id);
  for (const [k, v] of objects) {
    if (idKey(k) !== key) continue;
    if (v.type !== type) return null;
    const r = parseStoredObject({ id: k, type, schema_version: v.schemaVersion, data: v.data });
    if (!r.ok || r.object.type !== type) return null;
    return { id: k, data: r.object.data as RailData<T> };
  }
  return null;
}

/** The change that writes `next(data)` on the object, or null when nothing changes or the result is not valid. */
export function railChange<T extends RailType>(
  objects: Objects,
  id: string,
  type: T,
  next: (data: RailData<T>) => RailData<T>,
): Change | null {
  const o = railOf(objects, id, type);
  if (o === null) return null;
  const data = next(o.data);
  if (JSON.stringify(data) === JSON.stringify(o.data)) return null;
  const r = parseStoredObject({ id: o.id, type, schema_version: CURRENT_SCHEMA_VERSION, data });
  if (!r.ok) return null;
  return {
    id: o.id,
    value: {
      type,
      schemaVersion: CURRENT_SCHEMA_VERSION,
      data: r.object.data as unknown as Record<string, unknown>,
    },
  };
}

/** The change that sets some attributes of the object. */
export function railAttributesChange<T extends RailType>(
  objects: Objects,
  id: string,
  type: T,
  patch: Partial<RailData<T>['attributes']>,
): Change | null {
  return railChange(
    objects,
    id,
    type,
    (d) => ({ ...d, attributes: { ...d.attributes, ...patch } }) as RailData<T>,
  );
}

/** A length as these inspectors write it: feet and inches to the 1/16". */
export const railLength = (inches: number): string => formatLength(inches, 16);

/** The inches a typed length gives, null for an empty Code box, or the refusal. */
export function readRailLength(
  text: string,
  kind: LengthFieldKind,
  nullable: boolean,
): { ok: true; inches: number | null } | { ok: false; messageKey: MessageKey } {
  if (nullable && text.trim() === '') return { ok: true, inches: null };
  const p = parseLength(text, kind);
  return p.ok ? { ok: true, inches: p.inches } : { ok: false, messageKey: p.messageKey };
}

export const YES_NO = ['not_set', 'yes', 'no'] as const;
export const yesNo = (v: boolean | null) => (v === null ? 'not_set' : v ? 'yes' : 'no');
export const fromYesNo = (v: string): boolean | null => (v === 'not_set' ? null : v === 'yes');

/** The store's objects, kept current. */
export function useObjects(store: RailStore): Objects {
  return useSyncExternalStore(
    store.subscribe,
    () => store.getState().objects,
    () => store.getState().objects,
  );
}

/** A length box: `onInches` gets the typed inches (null: an empty Code box). */
export function RailLength({
  testId,
  label,
  value,
  kind,
  nullable,
  disabled,
  onInches,
}: {
  testId: string;
  label: string;
  value: number | null;
  kind: LengthFieldKind;
  nullable: boolean;
  disabled: boolean;
  onInches: (inches: number | null) => void;
}): ReactElement {
  return (
    <label className={styles.field}>
      {label}
      <LengthInput
        className={styles.lengthBox}
        type="text"
        autoComplete="off"
        spellCheck={false}
        maxLength={32}
        disabled={disabled}
        data-testid={testId}
        value={value === null ? '' : railLength(value)}
        onText={(text) => {
          const r = readRailLength(text, kind, nullable);
          if (!r.ok) return r.messageKey;
          onInches(r.inches);
          return null;
        }}
        errorAs="span"
        errorClassName={styles.error}
        errorTestId={`${testId}-error`}
      />
    </label>
  );
}

/** A Yes, No or Not set list for a Code value. */
export function RailYesNo({
  testId,
  label,
  value,
  disabled,
  onValue,
}: {
  testId: string;
  label: string;
  value: boolean | null;
  disabled: boolean;
  onValue: (v: boolean | null) => void;
}): ReactElement {
  const t = useT();
  return (
    <label className={styles.field}>
      {label}
      <select
        className={styles.select}
        data-testid={testId}
        value={yesNo(value)}
        disabled={disabled}
        onChange={(e) => onValue(fromYesNo(e.target.value))}
      >
        {YES_NO.map((v) => (
          <option key={v} value={v}>
            {t(`office.code.${v}`)}
          </option>
        ))}
      </select>
    </label>
  );
}

/** The panel frame: title, status, the view-only badge, then the sections. */
export function RailFrame({
  kind,
  title,
  status,
  canEdit,
  children,
}: {
  kind: RailType;
  title: MessageKey;
  status: RailData<RailType>['status'];
  canEdit: boolean;
  children: ReactNode;
}): ReactElement {
  const t = useT();
  return (
    <div className={styles.panel} data-testid="inspector" data-inspector-kind={kind}>
      <div className={styles.header}>
        <div className={styles.titleBlock}>
          <span className={styles.title} data-testid="inspector-title">
            {t(title)}
          </span>
          <span className={styles.subtitle} data-testid="inspector-subtitle">
            {t(`office.inspector.status.${status}`)}
          </span>
        </div>
        {canEdit ? null : (
          <span className={styles.badge} data-testid="inspector-view-only">
            <Icon name="visibility" size={14} />
            {t('office.inspector.view_only')}
          </span>
        )}
      </div>
      {children}
    </div>
  );
}

export function GuardInspector({
  store,
  guardId,
  canEdit,
}: {
  store: RailStore;
  guardId: string;
  canEdit: boolean;
}): ReactElement | null {
  const t = useT();
  const objects = useObjects(store);
  const guard = railOf(objects, guardId, 'guard');
  if (guard === null) return null;
  const a = guard.data.attributes;
  const commit = (patch: Partial<RailData<'guard'>['attributes']>) => {
    const change = railAttributesChange(store.getState().objects, guardId, 'guard', patch);
    if (change !== null) store.applyEdit([change]);
  };
  return (
    <RailFrame
      kind="guard"
      title="office.inspector.guard.title"
      status={guard.data.status}
      canEdit={canEdit}
    >
      <div className={styles.section}>
        <RailLength
          testId="guard-height"
          label={t('office.inspector.guard.height')}
          value={a.height}
          kind="positive"
          nullable={false}
          disabled={!canEdit}
          onInches={(v) => v !== null && commit({ height: v })}
        />
        <label className={styles.field}>
          {t('office.inspector.guard.infill')}
          <select
            className={styles.select}
            data-testid="guard-infill"
            value={a.infill}
            disabled={!canEdit}
            onChange={(e) => {
              const v = e.target.value as GuardInfill;
              if (GUARD_INFILLS.includes(v)) commit({ infill: v });
            }}
          >
            {GUARD_INFILLS.map((k) => (
              <option key={k} value={k}>
                {t(`office.inspector.guard.infill.${k}`)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className={styles.section} data-testid="guard-code">
        <span className={styles.head}>{t('office.code.section')}</span>
        <div className={styles.grid2}>
          <RailLength
            testId="guard-largest-opening"
            label={t('office.inspector.guard.largest_opening')}
            value={a.largestOpening}
            kind="positive"
            nullable
            disabled={!canEdit}
            onInches={(v) => commit({ largestOpening: v })}
          />
          <RailLength
            testId="guard-drop-height"
            label={t('office.inspector.guard.drop_height')}
            value={a.dropHeight}
            kind="other"
            nullable
            disabled={!canEdit}
            onInches={(v) => commit({ dropHeight: v })}
          />
        </div>
        <RailYesNo
          testId="guard-existing-sound"
          label={t('office.inspector.guard.existing_sound')}
          value={a.existingSound}
          disabled={!canEdit}
          onValue={(v) => commit({ existingSound: v })}
        />
      </div>
    </RailFrame>
  );
}
