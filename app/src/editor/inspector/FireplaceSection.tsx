'use client';
// EZD-653 (Q-0789; Q-0705 "built in the S03d inspector style with standard drafting marks; no new boards"; phase-57
// EZD-653 "Inspector: construction, fuel (wood, vented gas, gas logs, unvented gas logs), opening width and height,
// hearth extension depth in front and width beyond each side, chimney (masonry, factory-built, none), surround
// (masonry veneer, tile, other), glass doors, exterior air; under Code: firebox depth, Rumford, hearth thickness, hearth
// extension thickness, firebox floor height above the extension, mantel height above the opening and projection,
// nearest combustible trim distance, manufacturer and model"; AC-EZD-653-2; vault/build/assumptions/EZD-653.md Settled
// wording): the fireplace inspector. Each change is one edit (one undo step): a list or a tick on change, a length or
// the manufacturer and model on Enter or on leaving its box. An empty Code box is Not set. Without Edit model and the
// lock the fields are disabled. The status shows under the title; Set status on the selection changes it.
import { useSyncExternalStore, type ReactElement } from 'react';
import {
  CHIMNEY_KINDS,
  CURRENT_SCHEMA_VERSION,
  FIREPLACE_CONSTRUCTIONS,
  FIREPLACE_FUELS,
  FIREPLACE_SURROUNDS,
  formatLength,
  parseLength,
  parseStoredObject,
  type FireplaceData,
  type LengthFieldKind,
} from '@ezdraft/geometry';
import { Icon } from '../../components/icon/Icon';
import { LengthInput } from '../../components/panel/LengthInput';
import { useT } from '../../lib/messages';
import type { MessageKey } from '../../server/messages/catalog';
import type { ModelStore } from '../model/model-store';
import type { Change, Objects } from '../model/patches';
import { idKey } from '../shared/ids';
import styles from './InspectorPanel.module.css';

export type FireplaceAttributes = FireplaceData['attributes'];
export type FireplaceEntry = {
  id: string;
  status: FireplaceData['status'];
  attributes: FireplaceAttributes;
  data: Record<string, unknown>;
};

/** The fireplace `id` names, or null when it is gone or not a fireplace. */
export function fireplaceOf(objects: Objects, id: string): FireplaceEntry | null {
  const key = idKey(id);
  for (const [k, v] of objects) {
    if (idKey(k) !== key) continue;
    if (v.type !== 'fireplace') return null;
    const r = parseStoredObject({ id: k, type: 'fireplace', schema_version: v.schemaVersion, data: v.data });
    if (!r.ok || r.object.type !== 'fireplace') return null;
    return {
      id: k,
      status: r.object.data.status,
      attributes: r.object.data.attributes,
      data: r.object.data as unknown as Record<string, unknown>,
    };
  }
  return null;
}

/** The change that sets some of the fireplace's attributes, or null when nothing changes or the result is not valid. */
export function fireplaceAttributesChange(
  objects: Objects,
  id: string,
  patch: Partial<FireplaceAttributes>,
): Change | null {
  const f = fireplaceOf(objects, id);
  if (f === null) return null;
  const next = { ...f.attributes, ...patch };
  const keys = Object.keys(patch) as (keyof FireplaceAttributes)[];
  if (keys.every((k) => f.attributes[k] === next[k])) return null;
  const r = parseStoredObject({
    id: f.id,
    type: 'fireplace',
    schema_version: CURRENT_SCHEMA_VERSION,
    data: { ...f.data, attributes: next },
  });
  if (!r.ok) return null;
  return {
    id: f.id,
    value: {
      type: 'fireplace',
      schemaVersion: CURRENT_SCHEMA_VERSION,
      data: r.object.data as unknown as Record<string, unknown>,
    },
  };
}

type LengthKey =
  | 'openingWidth'
  | 'openingHeight'
  | 'hearthFront'
  | 'hearthSides'
  | 'fireboxDepth'
  | 'hearthThickness'
  | 'extensionThickness'
  | 'fireboxFloorAbove'
  | 'mantelHeight'
  | 'mantelProjection'
  | 'nearestTrim';

// Each length field: its test id, label, how it reads, and whether an empty box means Not set (a Code value).
const LENGTHS: Readonly<
  Record<LengthKey, { testId: string; label: MessageKey; kind: LengthFieldKind; nullable: boolean }>
> = {
  openingWidth: {
    testId: 'fireplace-opening-width',
    label: 'office.inspector.fireplace.opening_width',
    kind: 'positive',
    nullable: false,
  },
  openingHeight: {
    testId: 'fireplace-opening-height',
    label: 'office.inspector.fireplace.opening_height',
    kind: 'positive',
    nullable: false,
  },
  hearthFront: {
    testId: 'fireplace-hearth-front',
    label: 'office.inspector.fireplace.hearth_front',
    kind: 'other',
    nullable: false,
  },
  hearthSides: {
    testId: 'fireplace-hearth-sides',
    label: 'office.inspector.fireplace.hearth_sides',
    kind: 'other',
    nullable: false,
  },
  fireboxDepth: {
    testId: 'fireplace-firebox-depth',
    label: 'office.inspector.fireplace.firebox_depth',
    kind: 'positive',
    nullable: true,
  },
  hearthThickness: {
    testId: 'fireplace-hearth-thickness',
    label: 'office.inspector.fireplace.hearth_thickness',
    kind: 'positive',
    nullable: true,
  },
  extensionThickness: {
    testId: 'fireplace-extension-thickness',
    label: 'office.inspector.fireplace.extension_thickness',
    kind: 'positive',
    nullable: true,
  },
  fireboxFloorAbove: {
    testId: 'fireplace-firebox-floor-above',
    label: 'office.inspector.fireplace.firebox_floor_above',
    kind: 'other',
    nullable: true,
  },
  mantelHeight: {
    testId: 'fireplace-mantel-height',
    label: 'office.inspector.fireplace.mantel_height',
    kind: 'other',
    nullable: true,
  },
  mantelProjection: {
    testId: 'fireplace-mantel-projection',
    label: 'office.inspector.fireplace.mantel_projection',
    kind: 'other',
    nullable: true,
  },
  nearestTrim: {
    testId: 'fireplace-nearest-trim',
    label: 'office.inspector.fireplace.nearest_trim',
    kind: 'other',
    nullable: true,
  },
};

/** The patch a typed length makes, or the refusal: an empty Code box is Not set. */
export function fireplaceLengthPatch(
  key: LengthKey,
  text: string,
): { ok: true; patch: Partial<FireplaceAttributes> } | { ok: false; messageKey: MessageKey } {
  const f = LENGTHS[key];
  if (f.nullable && text.trim() === '') return { ok: true, patch: { [key]: null } };
  const p = parseLength(text, f.kind);
  if (!p.ok) return { ok: false, messageKey: p.messageKey };
  return { ok: true, patch: { [key]: p.inches } };
}

/** The manufacturer and model typed: trimmed, empty is Not set, at most 200 characters (the schema's limit). */
export function manufacturerModelPatch(text: string): Partial<FireplaceAttributes> {
  const s = text.trim().slice(0, 200);
  return { manufacturerModel: s === '' ? null : s };
}

/** A fireplace length as the inspector writes it: feet and inches to the 1/16". */
export const fireplaceLength = (inches: number): string => formatLength(inches, 16);

const YES_NO = ['not_set', 'yes', 'no'] as const;
const yesNo = (v: boolean | null) => (v === null ? 'not_set' : v ? 'yes' : 'no');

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

function Select<T extends string>({
  testId,
  label,
  value,
  values,
  optionLabel,
  disabled,
  onPick,
}: {
  testId: string;
  label: string;
  value: T;
  values: readonly T[];
  optionLabel: (v: T) => string;
  disabled: boolean;
  onPick: (v: T) => void;
}): ReactElement {
  return (
    <label className={styles.field}>
      {label}
      <select
        className={styles.select}
        data-testid={testId}
        value={value}
        disabled={disabled}
        onChange={(e) => {
          const v = e.target.value as T;
          if (values.includes(v)) onPick(v);
        }}
      >
        {values.map((k) => (
          <option key={k} value={k}>
            {optionLabel(k)}
          </option>
        ))}
      </select>
    </label>
  );
}

export function FireplaceInspector({
  store,
  fireplaceId,
  canEdit,
}: {
  store: Store;
  fireplaceId: string;
  canEdit: boolean;
}): ReactElement | null {
  const t = useT();
  const objects = useSyncExternalStore(
    store.subscribe,
    () => store.getState().objects,
    () => store.getState().objects,
  );
  const f = fireplaceOf(objects, fireplaceId);
  if (f === null) return null;
  const a = f.attributes;
  const off = !canEdit;
  const commit = (patch: Partial<FireplaceAttributes>) => {
    const change = fireplaceAttributesChange(store.getState().objects, fireplaceId, patch);
    if (change !== null) store.applyEdit([change]);
  };
  const length = (key: LengthKey) => {
    const spec = LENGTHS[key];
    const v = a[key];
    return (
      <Box
        testId={spec.testId}
        label={t(spec.label)}
        value={v === null ? '' : fireplaceLength(v)}
        disabled={off}
        onText={(text) => {
          const r = fireplaceLengthPatch(key, text);
          if (!r.ok) return r.messageKey;
          commit(r.patch);
          return null;
        }}
      />
    );
  };
  const tick = (key: 'glassDoors' | 'exteriorAir', testId: string, label: MessageKey) => (
    <label className={styles.check}>
      <input
        type="checkbox"
        data-testid={testId}
        checked={a[key]}
        disabled={off}
        onChange={(e) => commit({ [key]: e.target.checked })}
      />
      {t(label)}
    </label>
  );
  return (
    <div className={styles.panel} data-testid="inspector" data-inspector-kind="fireplace">
      <div className={styles.header}>
        <div className={styles.titleBlock}>
          <span className={styles.title} data-testid="inspector-title">
            {t(`office.inspector.fireplace.construction.${a.construction}`)}
          </span>
          <span className={styles.subtitle} data-testid="inspector-subtitle">
            {t(`office.inspector.status.${f.status}`)}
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
        <Select
          testId="fireplace-construction"
          label={t('office.inspector.fireplace.construction')}
          value={a.construction}
          values={FIREPLACE_CONSTRUCTIONS}
          optionLabel={(k) => t(`office.inspector.fireplace.construction.${k}`)}
          disabled={off}
          onPick={(v) => commit({ construction: v })}
        />
        <Select
          testId="fireplace-fuel"
          label={t('office.inspector.fireplace.fuel')}
          value={a.fuel}
          values={FIREPLACE_FUELS}
          optionLabel={(k) => t(`office.inspector.fireplace.fuel.${k}`)}
          disabled={off}
          onPick={(v) => commit({ fuel: v })}
        />
        <div className={styles.grid2}>
          {length('openingWidth')}
          {length('openingHeight')}
          {length('hearthFront')}
          {length('hearthSides')}
        </div>
        <Select
          testId="fireplace-chimney"
          label={t('office.inspector.fireplace.chimney')}
          value={a.chimney}
          values={CHIMNEY_KINDS}
          optionLabel={(k) => t(`office.inspector.fireplace.chimney.${k}`)}
          disabled={off}
          onPick={(v) => commit({ chimney: v })}
        />
        <Select
          testId="fireplace-surround"
          label={t('office.inspector.fireplace.surround')}
          value={a.surround}
          values={FIREPLACE_SURROUNDS}
          optionLabel={(k) => t(`office.inspector.fireplace.surround.${k}`)}
          disabled={off}
          onPick={(v) => commit({ surround: v })}
        />
        {tick('glassDoors', 'fireplace-glass-doors', 'office.inspector.fireplace.glass_doors')}
        {tick('exteriorAir', 'fireplace-exterior-air', 'office.inspector.fireplace.exterior_air')}
      </div>
      <div className={styles.section} data-testid="fireplace-code">
        <span className={styles.head}>{t('office.code.section')}</span>
        <div className={styles.grid2}>{length('fireboxDepth')}</div>
        <Select
          testId="fireplace-rumford"
          label={t('office.inspector.fireplace.rumford')}
          value={yesNo(a.rumford)}
          values={YES_NO}
          optionLabel={(v) => t(`office.code.${v}`)}
          disabled={off}
          onPick={(v) => commit({ rumford: v === 'not_set' ? null : v === 'yes' })}
        />
        <div className={styles.grid2}>
          {length('hearthThickness')}
          {length('extensionThickness')}
          {length('fireboxFloorAbove')}
          {length('mantelHeight')}
          {length('mantelProjection')}
          {length('nearestTrim')}
        </div>
        <Box
          testId="fireplace-manufacturer-model"
          label={t('office.inspector.fireplace.manufacturer_model')}
          value={a.manufacturerModel ?? ''}
          disabled={off}
          maxLength={200}
          onText={(text) => {
            commit(manufacturerModelPatch(text));
            return null;
          }}
        />
      </div>
    </div>
  );
}
