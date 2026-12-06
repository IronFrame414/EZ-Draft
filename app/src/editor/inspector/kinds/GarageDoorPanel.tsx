'use client';
// EZD-650 (Q-0789; Q-0705 "built in the S03d inspector style ... no new boards"; phase-57 EZD-650 "Inspector: width,
// height, impact rating (existing field), and under Code: glazed, design pressure, product approval number, automatic
// opener"; vault/build/assumptions/EZD-650.md Settled wording): the garage door's own Code fields, shown under its
// opening inspector (size, offset, rough opening, impact rating, status). Each change is one edit (one undo step): a
// list on change, a box on Enter or on leaving it. An empty box or Not set stores null. Without Edit model and the
// lock the fields are disabled.
import { useSyncExternalStore, type ReactElement } from 'react';
import { CURRENT_SCHEMA_VERSION, parseStoredObject, type OpeningData } from '@ezdraft/geometry';
import { LengthInput } from '../../../components/panel/LengthInput';
import { useT } from '../../../lib/messages';
import type { MessageKey } from '../../../server/messages/catalog';
import type { ModelStore } from '../../model/model-store';
import type { Change, Objects } from '../../model/patches';
import { idKey } from '../../shared/ids';
import styles from '../InspectorPanel.module.css';

export type GarageDoorAttributes = OpeningData['attributes'];
type Entry = { id: string; data: OpeningData };
type CodePatch = Partial<Pick<GarageDoorAttributes, 'glazed' | 'designPressure' | 'productApproval' | 'opener'>>;

/** The garage door `id` names, or null when it is gone or not a garage door. */
export function garageDoorOf(objects: Objects, id: string): Entry | null {
  const key = idKey(id);
  for (const [k, v] of objects) {
    if (idKey(k) !== key) continue;
    if (v.type !== 'opening') return null;
    const r = parseStoredObject({ id: k, type: 'opening', schema_version: v.schemaVersion, data: v.data });
    if (!r.ok || r.object.type !== 'opening' || r.object.data.attributes.kind !== 'garage_door') return null;
    return { id: k, data: r.object.data };
  }
  return null;
}

/** The change that sets some of the garage door's code values, or null when nothing changes or it is not valid. */
export function garageDoorCodeChange(objects: Objects, id: string, patch: CodePatch): Change | null {
  const g = garageDoorOf(objects, id);
  if (g === null) return null;
  const before = g.data.attributes;
  const next = { ...before, ...patch };
  const keys = Object.keys(patch) as (keyof CodePatch)[];
  if (keys.every((k) => (before[k] ?? null) === (next[k] ?? null))) return null;
  // The rest of the stored data (its Code fields in `code`) is kept as it is.
  const stored = objects.get(g.id)!;
  const data = { ...stored.data, attributes: next };
  const r = parseStoredObject({ id: g.id, type: 'opening', schema_version: CURRENT_SCHEMA_VERSION, data });
  if (!r.ok) return null;
  return { id: g.id, value: { ...stored, schemaVersion: CURRENT_SCHEMA_VERSION, data } };
}

type Patch = { ok: true; patch: CodePatch } | { ok: false; messageKey: MessageKey };

/** The design pressure typed (psf): above 0, as the schema takes it; empty is Not set. */
export function designPressurePatch(text: string): Patch {
  const s = text.trim();
  if (s === '') return { ok: true, patch: { designPressure: null } };
  const n = Number(s);
  if (!/^\d*\.?\d+$|^\d+\.$/.test(s) || !Number.isFinite(n)) return { ok: false, messageKey: 'office.code.number_invalid' };
  if (n <= 0) return { ok: false, messageKey: 'office.code.invalid' };
  return { ok: true, patch: { designPressure: n } };
}

/** The product approval number typed: trimmed, empty is Not set, at most 200 characters (the schema's limit). */
export function garageDoorApprovalPatch(text: string): CodePatch {
  const s = text.trim().slice(0, 200);
  return { productApproval: s === '' ? null : s };
}

const NOT_SET = 'not_set';
const yesNoValue = (v: boolean | null | undefined) => (v === true ? 'yes' : v === false ? 'no' : NOT_SET);
const yesNoOf = (v: string): boolean | null => (v === 'yes' ? true : v === 'no' ? false : null);
type Store = Pick<ModelStore, 'getState' | 'subscribe' | 'applyEdit'>;

export function GarageDoorCode({
  store,
  openingId,
  canEdit,
}: {
  store: Store;
  openingId: string;
  canEdit: boolean;
}): ReactElement | null {
  const t = useT();
  const objects = useSyncExternalStore(
    store.subscribe,
    () => store.getState().objects,
    () => store.getState().objects,
  );
  const g = garageDoorOf(objects, openingId);
  if (g === null) return null;
  const a = g.data.attributes;
  const off = !canEdit;
  const commit = (patch: CodePatch) => {
    const change = garageDoorCodeChange(store.getState().objects, openingId, patch);
    if (change !== null) store.applyEdit([change]);
  };
  const yesNo = (key: 'glazed' | 'opener', testId: string, label: MessageKey) => (
    <label className={styles.field}>
      {t(label)}
      <select
        className={styles.select}
        data-testid={testId}
        value={yesNoValue(a[key])}
        disabled={off}
        onChange={(e) => commit({ [key]: yesNoOf(e.target.value) })}
      >
        <option value={NOT_SET}>{t('office.code.not_set')}</option>
        <option value="yes">{t('office.code.yes')}</option>
        <option value="no">{t('office.code.no')}</option>
      </select>
    </label>
  );
  const box = (
    testId: string,
    label: MessageKey,
    value: string,
    maxLength: number,
    onText: (text: string) => MessageKey | null,
  ) => (
    <label className={styles.field}>
      {t(label)}
      <LengthInput
        className={styles.lengthBox}
        type="text"
        autoComplete="off"
        spellCheck={false}
        maxLength={maxLength}
        disabled={off}
        data-testid={testId}
        value={value}
        onText={onText}
        errorAs="span"
        errorClassName={styles.error}
        errorTestId={`${testId}-error`}
      />
    </label>
  );
  return (
    <div className={styles.section} data-testid="garage-door-code">
      <span className={styles.head}>{t('office.code.section')}</span>
      {yesNo('glazed', 'garage-door-glazed', 'office.inspector.garage_door.glazed')}
      {box(
        'garage-door-design-pressure',
        'office.inspector.garage_door.design_pressure',
        a.designPressure === null || a.designPressure === undefined ? '' : String(a.designPressure),
        32,
        (text) => {
          const r = designPressurePatch(text);
          if (!r.ok) return r.messageKey;
          commit(r.patch);
          return null;
        },
      )}
      {box(
        'garage-door-product-approval',
        'office.inspector.garage_door.product_approval',
        a.productApproval ?? '',
        200,
        (text) => {
          commit(garageDoorApprovalPatch(text));
          return null;
        },
      )}
      {yesNo('opener', 'garage-door-opener', 'office.inspector.garage_door.opener')}
    </div>
  );
}
