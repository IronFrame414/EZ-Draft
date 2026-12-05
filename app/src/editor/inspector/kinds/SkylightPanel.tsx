'use client';
// EZD-649 (Q-0789; Q-0705 "built in the S03d inspector style ... no new boards"; phase-57 EZD-649 "Inspector: width,
// depth, and under Code: glazing (laminated, fully tempered, heat-strengthened, wired, approved plastic), product
// approval, roof slope (in 12), curb height, U-factor, SHGC, height above floor"; vault/build/assumptions/EZD-649.md
// Settled wording and "Skylight wind and debris widening", Open "Impact rating and design pressure in the inspector"):
// the skylight inspector. Each change is one edit (one undo step): a list on change, a box on Enter or on leaving it.
// An empty Code box is Not set. Without Edit model and the lock the fields are disabled. The status shows under the
// title; Set status on the selection changes it.
import { useSyncExternalStore, type ReactElement } from 'react';
import {
  CURRENT_SCHEMA_VERSION,
  IMPACT_RATINGS,
  SKYLIGHT_GLAZINGS,
  formatLength,
  parseLength,
  parseStoredObject,
  type LengthFieldKind,
  type SkylightData,
  type SkylightGlazing,
} from '@ezdraft/geometry';
import { Icon } from '../../../components/icon/Icon';
import { LengthInput } from '../../../components/panel/LengthInput';
import { useT } from '../../../lib/messages';
import type { MessageKey } from '../../../server/messages/catalog';
import type { ModelStore } from '../../model/model-store';
import type { Change, Objects } from '../../model/patches';
import { idKey } from '../../shared/ids';
import styles from '../InspectorPanel.module.css';

export type SkylightAttributes = SkylightData['attributes'];
type Entry = { id: string; status: SkylightData['status']; attributes: SkylightAttributes; data: SkylightData };

/** The skylight `id` names, or null when it is gone or not a skylight. */
export function skylightOf(objects: Objects, id: string): Entry | null {
  const key = idKey(id);
  for (const [k, v] of objects) {
    if (idKey(k) !== key) continue;
    if (v.type !== 'skylight') return null;
    const r = parseStoredObject({ id: k, type: 'skylight', schema_version: v.schemaVersion, data: v.data });
    if (!r.ok || r.object.type !== 'skylight') return null;
    return { id: k, status: r.object.data.status, attributes: r.object.data.attributes, data: r.object.data };
  }
  return null;
}

/** The change that sets some of the skylight's attributes, or null when nothing changes or the result is not valid. */
export function skylightAttributesChange(
  objects: Objects,
  id: string,
  patch: Partial<SkylightAttributes>,
): Change | null {
  const s = skylightOf(objects, id);
  if (s === null) return null;
  const next = { ...s.attributes, ...patch };
  const keys = Object.keys(patch) as (keyof SkylightAttributes)[];
  if (keys.every((k) => s.attributes[k] === next[k])) return null;
  const r = parseStoredObject({
    id: s.id,
    type: 'skylight',
    schema_version: CURRENT_SCHEMA_VERSION,
    data: { ...s.data, attributes: next },
  });
  if (!r.ok) return null;
  return {
    id: s.id,
    value: {
      type: 'skylight',
      schemaVersion: CURRENT_SCHEMA_VERSION,
      data: r.object.data as unknown as Record<string, unknown>,
    },
  };
}

type LengthKey = 'width' | 'depth' | 'curbHeight' | 'heightAboveFloor';
type NumberKey = 'roofSlope' | 'uFactor' | 'shgc' | 'designPressure';
type Patch = { ok: true; patch: Partial<SkylightAttributes> } | { ok: false; messageKey: MessageKey };

const LENGTHS: Readonly<Record<LengthKey, { kind: LengthFieldKind; nullable: boolean }>> = {
  width: { kind: 'positive', nullable: false },
  depth: { kind: 'positive', nullable: false },
  curbHeight: { kind: 'other', nullable: true },
  heightAboveFloor: { kind: 'positive', nullable: true },
};

/** The patch a typed length makes, or the refusal: an empty Code box is Not set. */
export function skylightLengthPatch(key: LengthKey, text: string): Patch {
  const f = LENGTHS[key];
  if (f.nullable && text.trim() === '') return { ok: true, patch: { [key]: null } };
  const p = parseLength(text, f.kind);
  if (!p.ok) return { ok: false, messageKey: p.messageKey };
  return { ok: true, patch: { [key]: p.inches } };
}

// The plain numbers' ranges, as the schema takes them (schema/skylight.ts): a slope of 0 or more, a U-factor and a
// design pressure above 0, an SHGC from 0 to 1.
const NUMBER_OK: Readonly<Record<NumberKey, (n: number) => boolean>> = {
  roofSlope: (n) => n >= 0,
  uFactor: (n) => n > 0,
  shgc: (n) => n >= 0 && n <= 1,
  designPressure: (n) => n > 0,
};

/** The patch a typed number makes, or the refusal: empty is Not set. */
export function skylightNumberPatch(key: NumberKey, text: string): Patch {
  const s = text.trim();
  if (s === '') return { ok: true, patch: { [key]: null } };
  const n = Number(s);
  if (!/^\d*\.?\d+$|^\d+\.$/.test(s) || !Number.isFinite(n)) return { ok: false, messageKey: 'office.code.number_invalid' };
  if (!NUMBER_OK[key](n)) return { ok: false, messageKey: 'office.code.invalid' };
  return { ok: true, patch: { [key]: n } };
}

/** The product approval typed: trimmed, empty is Not set, at most 200 characters (the schema's limit). */
export function productApprovalPatch(text: string): Partial<SkylightAttributes> {
  const s = text.trim().slice(0, 200);
  return { productApproval: s === '' ? null : s };
}

const NOT_SET = 'not_set';
type Store = Pick<ModelStore, 'getState' | 'subscribe' | 'applyEdit'>;

function Box({
  testId,
  label,
  value,
  disabled,
  maxLength = 32,
  onText,
}: {
  testId: string;
  label: string;
  value: string;
  disabled: boolean;
  maxLength?: number;
  onText: (text: string) => MessageKey | null;
}): ReactElement {
  return (
    <label className={styles.field}>
      {label}
      <LengthInput
        className={styles.lengthBox}
        type="text"
        autoComplete="off"
        spellCheck={false}
        maxLength={maxLength}
        disabled={disabled}
        data-testid={testId}
        value={value}
        onText={onText}
        errorAs="span"
        errorClassName={styles.error}
        errorTestId={`${testId}-error`}
      />
    </label>
  );
}

const TITLE: Readonly<Record<SkylightAttributes['kind'], MessageKey>> = {
  skylight: 'office.fixtures.detail.skylight',
  tubular: 'office.fixtures.detail.tubular',
};

export function SkylightInspector({
  store,
  skylightId,
  canEdit,
}: {
  store: Store;
  skylightId: string;
  canEdit: boolean;
}): ReactElement | null {
  const t = useT();
  const objects = useSyncExternalStore(
    store.subscribe,
    () => store.getState().objects,
    () => store.getState().objects,
  );
  const s = skylightOf(objects, skylightId);
  if (s === null) return null;
  const a = s.attributes;
  const off = !canEdit;
  const commit = (patch: Partial<SkylightAttributes>) => {
    const change = skylightAttributesChange(store.getState().objects, skylightId, patch);
    if (change !== null) store.applyEdit([change]);
  };
  const apply = (r: Patch): MessageKey | null => {
    if (!r.ok) return r.messageKey;
    commit(r.patch);
    return null;
  };
  const length = (key: LengthKey, testId: string, label: MessageKey) => {
    const v = a[key];
    return (
      <Box
        testId={testId}
        label={t(label)}
        value={v === null ? '' : formatLength(v, 16)}
        disabled={off}
        onText={(text) => apply(skylightLengthPatch(key, text))}
      />
    );
  };
  const number = (key: NumberKey, testId: string, label: MessageKey) => {
    const v = a[key];
    return (
      <Box
        testId={testId}
        label={t(label)}
        value={v === null ? '' : String(v)}
        disabled={off}
        onText={(text) => apply(skylightNumberPatch(key, text))}
      />
    );
  };
  return (
    <div className={styles.panel} data-testid="inspector" data-inspector-kind="skylight">
      <div className={styles.header}>
        <div className={styles.titleBlock}>
          <span className={styles.title} data-testid="inspector-title">
            {t(TITLE[a.kind])}
          </span>
          <span className={styles.subtitle} data-testid="inspector-subtitle">
            {t(`office.inspector.status.${s.status}`)}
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
        <div className={styles.grid2}>
          {length('width', 'skylight-width', 'office.inspector.skylight.width')}
          {length('depth', 'skylight-depth', 'office.inspector.skylight.depth')}
        </div>
        <label className={styles.field}>
          {t('office.inspector.field.impact')}
          <select
            className={styles.select}
            data-testid="skylight-impact"
            value={a.impactRating}
            disabled={off}
            onChange={(e) => {
              const v = IMPACT_RATINGS.find((k) => k === e.target.value);
              if (v !== undefined) commit({ impactRating: v });
            }}
          >
            {IMPACT_RATINGS.map((k) => (
              <option key={k} value={k}>
                {t(`office.inspector.impact.${k}`)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className={styles.section} data-testid="skylight-code">
        <span className={styles.head}>{t('office.code.section')}</span>
        <label className={styles.field}>
          {t('office.inspector.skylight.glazing')}
          <select
            className={styles.select}
            data-testid="skylight-glazing"
            value={a.glazing ?? NOT_SET}
            disabled={off}
            onChange={(e) => {
              const v = e.target.value;
              if (v === NOT_SET) commit({ glazing: null });
              else if ((SKYLIGHT_GLAZINGS as readonly string[]).includes(v))
                commit({ glazing: v as SkylightGlazing });
            }}
          >
            <option value={NOT_SET}>{t('office.code.not_set')}</option>
            {SKYLIGHT_GLAZINGS.map((k) => (
              <option key={k} value={k}>
                {t(`office.inspector.skylight.glazing.${k}`)}
              </option>
            ))}
          </select>
        </label>
        <Box
          testId="skylight-product-approval"
          label={t('office.inspector.skylight.product_approval')}
          value={a.productApproval ?? ''}
          disabled={off}
          maxLength={200}
          onText={(text) => {
            commit(productApprovalPatch(text));
            return null;
          }}
        />
        <div className={styles.grid2}>
          {number('roofSlope', 'skylight-roof-slope', 'office.inspector.skylight.roof_slope')}
          {length('curbHeight', 'skylight-curb-height', 'office.inspector.skylight.curb_height')}
          {number('uFactor', 'skylight-u-factor', 'office.inspector.skylight.u_factor')}
          {number('shgc', 'skylight-shgc', 'office.inspector.skylight.shgc')}
          {length('heightAboveFloor', 'skylight-height-above-floor', 'office.inspector.skylight.height_above_floor')}
          {number('designPressure', 'skylight-design-pressure', 'office.code_object.field.design_pressure_rating')}
        </div>
      </div>
    </div>
  );
}
