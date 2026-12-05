'use client';
// EZD-645 (Q-0789; Q-0705 "built in the S03d inspector style with standard drafting marks; no new boards"; phase-57
// EZD-645 "Inspector in the S03d style (Q-0705): shape (straight, winder, spiral), width, riser count, riser height,
// tread depth, solid risers, handrails (none, one side, both sides), headroom, top and bottom landing depth, interior
// or exterior, and under its Code section (EZD-620) nosing projection, handrail height, handrail profile, under-stair
// enclosed, existing handrail sound"; AC-EZD-645-2; vault/build/assumptions/EZD-645.md Settled wording and "Handrail
// profile values"): the stair inspector. Each change is one edit (one undo step): a list or a tick on change, a length
// or the riser count on Enter or on leaving its box (LengthInput). Without Edit model and the lock the fields are
// disabled. The status shows under the title; Set status on the selection changes it.
import { useSyncExternalStore, type ReactElement } from 'react';
import {
  CURRENT_SCHEMA_VERSION,
  HANDRAIL_PROFILES,
  HANDRAIL_SIDES,
  STAIR_LOCATIONS,
  STAIR_SHAPES,
  formatLength,
  parseLength,
  parseStoredObject,
  type HandrailProfile,
  type HandrailSides,
  type LengthFieldKind,
  type StairData,
  type StairLocation,
  type StairShape,
} from '@ezdraft/geometry';
import { Icon } from '../../../components/icon/Icon';
import { LengthInput } from '../../../components/panel/LengthInput';
import { useT } from '../../../lib/messages';
import type { MessageKey } from '../../../server/messages/catalog';
import type { ModelStore } from '../../model/model-store';
import type { Change, Objects } from '../../model/patches';
import { idKey } from '../../shared/ids';
import styles from '../InspectorPanel.module.css';

export type StairAttributes = StairData['attributes'];
export type StairEntry = {
  id: string;
  status: StairData['status'];
  attributes: StairAttributes;
  data: Record<string, unknown>;
};

/** The stair `id` names, or null when it is gone or not a stair. */
export function stairOf(objects: Objects, id: string): StairEntry | null {
  const key = idKey(id);
  for (const [k, v] of objects) {
    if (idKey(k) !== key) continue;
    if (v.type !== 'stair') return null;
    const r = parseStoredObject({
      id: k,
      type: 'stair',
      schema_version: v.schemaVersion,
      data: v.data,
    });
    if (!r.ok || r.object.type !== 'stair') return null;
    return {
      id: k,
      status: r.object.data.status,
      attributes: r.object.data.attributes,
      data: r.object.data as unknown as Record<string, unknown>,
    };
  }
  return null;
}

/** The change that sets some of the stair's attributes, or null when nothing changes or the result is not valid. */
export function stairAttributesChange(
  objects: Objects,
  id: string,
  patch: Partial<StairAttributes>,
): Change | null {
  const stair = stairOf(objects, id);
  if (stair === null) return null;
  const next = { ...stair.attributes, ...patch };
  const keys = Object.keys(patch) as (keyof StairAttributes)[];
  if (keys.every((k) => stair.attributes[k] === next[k])) return null;
  const r = parseStoredObject({
    id: stair.id,
    type: 'stair',
    schema_version: CURRENT_SCHEMA_VERSION,
    data: { ...stair.data, attributes: next },
  });
  if (!r.ok) return null;
  return {
    id: stair.id,
    value: {
      type: 'stair',
      schemaVersion: CURRENT_SCHEMA_VERSION,
      data: r.object.data as unknown as Record<string, unknown>,
    },
  };
}

/** A stair length as the inspector writes it: feet and inches to the 1/16". */
export const stairLength = (inches: number): string => formatLength(inches, 16);

/** The riser count typed: a whole number, 1 or more; null when it is not one. */
export function readRiserCount(text: string): number | null {
  const s = text.trim();
  if (!/^\d{1,3}$/.test(s)) return null;
  const n = Number(s);
  return n >= 1 ? n : null;
}

const YES_NO = ['not_set', 'yes', 'no'] as const;
const yesNo = (v: boolean | null) => (v === null ? 'not_set' : v ? 'yes' : 'no');
const fromYesNo = (v: string): boolean | null => (v === 'not_set' ? null : v === 'yes');

type Store = Pick<ModelStore, 'getState' | 'subscribe' | 'applyEdit'>;
type LengthKey =
  | 'width'
  | 'riserHeight'
  | 'treadDepth'
  | 'headroom'
  | 'topLanding'
  | 'bottomLanding'
  | 'nosingProjection'
  | 'handrailHeight';

// Each length field: its test id, label, how it reads, and whether an empty box means Not set (a Code value).
const LENGTHS: Readonly<
  Record<LengthKey, { testId: string; label: MessageKey; kind: LengthFieldKind; nullable: boolean }>
> = {
  width: { testId: 'stair-width', label: 'office.inspector.stair.width', kind: 'positive', nullable: false },
  riserHeight: {
    testId: 'stair-riser-height',
    label: 'office.inspector.stair.riser_height',
    kind: 'positive',
    nullable: false,
  },
  treadDepth: {
    testId: 'stair-tread-depth',
    label: 'office.inspector.stair.tread_depth',
    kind: 'positive',
    nullable: false,
  },
  headroom: {
    testId: 'stair-headroom',
    label: 'office.inspector.stair.headroom',
    kind: 'positive',
    nullable: false,
  },
  topLanding: {
    testId: 'stair-top-landing',
    label: 'office.inspector.stair.top_landing',
    kind: 'other',
    nullable: false,
  },
  bottomLanding: {
    testId: 'stair-bottom-landing',
    label: 'office.inspector.stair.bottom_landing',
    kind: 'other',
    nullable: false,
  },
  nosingProjection: {
    testId: 'stair-nosing-projection',
    label: 'office.inspector.stair.nosing_projection',
    kind: 'other',
    nullable: true,
  },
  handrailHeight: {
    testId: 'stair-handrail-height',
    label: 'office.inspector.stair.handrail_height',
    kind: 'positive',
    nullable: true,
  },
};

/** The patch a typed length makes, or the refusal: an empty Code box is Not set. */
export function stairLengthPatch(
  key: LengthKey,
  text: string,
): { ok: true; patch: Partial<StairAttributes> } | { ok: false; messageKey: MessageKey } {
  const f = LENGTHS[key];
  if (f.nullable && text.trim() === '') return { ok: true, patch: { [key]: null } };
  const p = parseLength(text, f.kind);
  if (!p.ok) return { ok: false, messageKey: p.messageKey };
  return { ok: true, patch: { [key]: p.inches } };
}

function Box({
  testId,
  label,
  value,
  disabled,
  onText,
}: {
  testId: string;
  label: string;
  value: string;
  disabled: boolean;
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
        maxLength={32}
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

export function StairInspector({
  store,
  stairId,
  canEdit,
}: {
  store: Store;
  stairId: string;
  canEdit: boolean;
}): ReactElement | null {
  const t = useT();
  const objects = useSyncExternalStore(
    store.subscribe,
    () => store.getState().objects,
    () => store.getState().objects,
  );
  const stair = stairOf(objects, stairId);
  if (stair === null) return null;
  const a = stair.attributes;
  const commit = (patch: Partial<StairAttributes>) => {
    const change = stairAttributesChange(store.getState().objects, stairId, patch);
    if (change !== null) store.applyEdit([change]);
  };
  const length = (key: LengthKey) => {
    const f = LENGTHS[key];
    const v = a[key];
    return (
      <Box
        testId={f.testId}
        label={t(f.label)}
        value={v === null ? '' : stairLength(v)}
        disabled={!canEdit}
        onText={(text) => {
          const r = stairLengthPatch(key, text);
          if (!r.ok) return r.messageKey;
          commit(r.patch);
          return null;
        }}
      />
    );
  };
  return (
    <div className={styles.panel} data-testid="inspector" data-inspector-kind="stair">
      <div className={styles.header}>
        <div className={styles.titleBlock}>
          <span className={styles.title} data-testid="inspector-title">
            {t('office.inspector.stair.title')}
          </span>
          <span className={styles.subtitle} data-testid="inspector-subtitle">
            {t(`office.inspector.status.${stair.status}`)}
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
          {t('office.inspector.stair.shape')}
          <select
            className={styles.select}
            data-testid="stair-shape"
            value={a.shape}
            disabled={!canEdit}
            onChange={(e) => {
              const v = e.target.value as StairShape;
              if (STAIR_SHAPES.includes(v)) commit({ shape: v });
            }}
          >
            {STAIR_SHAPES.map((k) => (
              <option key={k} value={k}>
                {t(`office.inspector.stair.shape.${k}`)}
              </option>
            ))}
          </select>
        </label>
        <div className={styles.grid2}>
          {length('width')}
          <Box
            testId="stair-risers"
            label={t('office.inspector.stair.risers')}
            value={String(a.riserCount)}
            disabled={!canEdit}
            onText={(text) => {
              const n = readRiserCount(text);
              if (n === null) return 'office.inspector.stair.risers_refused';
              commit({ riserCount: n });
              return null;
            }}
          />
          {length('riserHeight')}
          {length('treadDepth')}
        </div>
        <label className={styles.check}>
          <input
            type="checkbox"
            data-testid="stair-solid-risers"
            checked={a.solidRisers}
            disabled={!canEdit}
            onChange={(e) => commit({ solidRisers: e.target.checked })}
          />
          {t('office.inspector.stair.solid_risers')}
        </label>
        <label className={styles.field}>
          {t('office.inspector.stair.handrails')}
          <select
            className={styles.select}
            data-testid="stair-handrails"
            value={a.handrails}
            disabled={!canEdit}
            onChange={(e) => {
              const v = e.target.value as HandrailSides;
              if (HANDRAIL_SIDES.includes(v)) commit({ handrails: v });
            }}
          >
            {HANDRAIL_SIDES.map((k) => (
              <option key={k} value={k}>
                {t(`office.inspector.stair.handrails.${k}`)}
              </option>
            ))}
          </select>
        </label>
        <div className={styles.grid2}>
          {length('headroom')}
          {length('topLanding')}
          {length('bottomLanding')}
        </div>
        <label className={styles.field}>
          {t('office.inspector.stair.location')}
          <select
            className={styles.select}
            data-testid="stair-location"
            value={a.location}
            disabled={!canEdit}
            onChange={(e) => {
              const v = e.target.value as StairLocation;
              if (STAIR_LOCATIONS.includes(v)) commit({ location: v });
            }}
          >
            {STAIR_LOCATIONS.map((k) => (
              <option key={k} value={k}>
                {t(`office.inspector.stair.location.${k}`)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className={styles.section} data-testid="stair-code">
        <span className={styles.head}>{t('office.code.section')}</span>
        <div className={styles.grid2}>
          {length('nosingProjection')}
          {length('handrailHeight')}
        </div>
        <label className={styles.field}>
          {t('office.inspector.stair.handrail_profile')}
          <select
            className={styles.select}
            data-testid="stair-handrail-profile"
            value={a.handrailProfile ?? 'not_set'}
            disabled={!canEdit}
            onChange={(e) => {
              const v = e.target.value;
              if (v === 'not_set') commit({ handrailProfile: null });
              else if (HANDRAIL_PROFILES.includes(v as HandrailProfile))
                commit({ handrailProfile: v as HandrailProfile });
            }}
          >
            <option value="not_set">{t('office.code.not_set')}</option>
            {PROFILE_ORDER.map((k) => (
              <option key={k} value={k}>
                {t(`office.inspector.stair.handrail_profile.${k}`)}
              </option>
            ))}
          </select>
        </label>
        {(
          [
            ['underStairEnclosed', 'stair-under-enclosed', 'office.inspector.stair.under_stair_enclosed'],
            [
              'existingHandrailSound',
              'stair-existing-handrail-sound',
              'office.inspector.stair.existing_handrail_sound',
            ],
          ] as const
        ).map(([key, testId, label]) => (
          <label key={key} className={styles.field}>
            {t(label)}
            <select
              className={styles.select}
              data-testid={testId}
              value={yesNo(a[key])}
              disabled={!canEdit}
              onChange={(e) => commit({ [key]: fromYesNo(e.target.value) })}
            >
              {YES_NO.map((v) => (
                <option key={v} value={v}>
                  {t(`office.code.${v}`)}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
    </div>
  );
}

// The Settled order: Type I round, Type I non-round, Type II, Not graspable.
const PROFILE_ORDER: readonly HandrailProfile[] = ['type_1', 'type_1_non_round', 'type_2', 'other'];
