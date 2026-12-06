'use client';
// EZD-655 (Q-0789; Q-0705 "built in the S03d inspector style ... no new boards"; phase-57 EZD-655 "Inspector: width,
// depth, fuel, and under Code: input (Btu/h), condensing, outdoor, generator kW and transfer (manual, automatic), and a
// vent terminal placed as a point on an exterior wall"; vault/build/assumptions/EZD-655.md Settled wording row): the
// inspector of one fuel-burning appliance, heater or standby generator. Each change is one edit (one undo step): a list
// on change, a box on Enter or on leaving it. An empty Code box is Not set. The fuel list offers the fuels the kind
// takes (EZD-644 HVAC_KIND_FUELS). Generator kW and Transfer show for the standby generator only; Condensing and the
// vent terminal for every kind but the generator, and the vent terminal not for the unvented gas heater (it has none).
// EZD-656 (G-013, G-067; vault/build/assumptions/EZD-656.md): Direct-vent under Code on the kinds with a vent terminal.
// Place on exterior wall puts the terminal on the nearest exterior wall to the appliance (tools/vent-terminal.ts).
// Without Edit model and the lock the fields are disabled. No sizing (Q-0780).
import { useState, useSyncExternalStore, type ReactElement } from 'react';
import {
  CURRENT_SCHEMA_VERSION,
  GENERATOR_TRANSFERS,
  HVAC_FUELS,
  HVAC_KIND_FUELS,
  formatLength,
  parseLength,
  parseStoredObject,
  type HvacData,
  type HvacFuel,
  type HvacKind,
} from '@ezdraft/geometry';
import { Icon } from '../../../components/icon/Icon';
import { LengthInput } from '../../../components/panel/LengthInput';
import { useT } from '../../../lib/messages';
import type { MessageKey } from '../../../server/messages/catalog';
import type { ModelStore } from '../../model/model-store';
import type { Change, Objects } from '../../model/patches';
import { fuelApplianceOf, ventTerminalChange } from '../../tools/vent-terminal';
import { levelModelObjects } from '../inspector-edits';
import styles from '../InspectorPanel.module.css';

export type FuelAttributes = HvacData['attributes'];
export type FuelPatch = Partial<
  Pick<
    FuelAttributes,
    'width' | 'depth' | 'fuel' | 'inputBtuh' | 'condensing' | 'outdoor' | 'directVent' | 'kw' | 'transfer'
  >
>;

/** The fuels a kind's list offers. */
export const fuelsFor = (kind: HvacKind): readonly HvacFuel[] =>
  HVAC_KIND_FUELS[kind] ?? HVAC_FUELS;
export const showsGenerator = (kind: HvacKind) => kind === 'generator';
export const showsCondensing = (kind: HvacKind) => kind !== 'generator';
export const showsVentTerminal = (kind: HvacKind) =>
  kind !== 'generator' && kind !== 'unvented_gas_heater';

/** The change that sets some of the appliance's attributes, or null when nothing changes or the result is not valid. */
export function fuelApplianceChange(objects: Objects, id: string, patch: FuelPatch): Change | null {
  const o = fuelApplianceOf(objects, id);
  if (o === null) return null;
  const before = o.data.attributes as Record<string, unknown>;
  const keys = Object.keys(patch) as (keyof FuelPatch)[];
  if (keys.every((k) => (before[k] ?? null) === (patch[k] ?? null))) return null;
  const stored = objects.get(o.id)!;
  const data = { ...stored.data, attributes: { ...(stored.data.attributes as object), ...patch } };
  const r = parseStoredObject({
    id: o.id,
    type: 'hvac',
    schema_version: CURRENT_SCHEMA_VERSION,
    data,
  });
  if (!r.ok) return null;
  return {
    id: o.id,
    value: {
      type: 'hvac',
      schemaVersion: CURRENT_SCHEMA_VERSION,
      data: r.object.data as unknown as Record<string, unknown>,
    },
  };
}

/** A typed number above 0 (commas allowed, 40,000), empty is Not set; null for anything else. */
export function positiveNumber(text: string): { ok: true; value: number | null } | { ok: false } {
  const s = text.trim().replace(/,/g, '');
  if (s === '') return { ok: true, value: null };
  if (!/^\d+(\.\d+)?$|^\.\d+$/.test(s)) return { ok: false };
  const n = Number(s);
  return n > 0 && Number.isFinite(n) ? { ok: true, value: n } : { ok: false };
}

const NOT_SET = 'not_set';
const YES_NO = [NOT_SET, 'yes', 'no'] as const;
const yesNo = (v: boolean | null | undefined) => (v == null ? NOT_SET : v ? 'yes' : 'no');
const fromYesNo = (v: string) => (v === NOT_SET ? null : v === 'yes');
const numberText = (n: number | null | undefined) => (n == null ? '' : String(n));

type Store = Pick<ModelStore, 'getState' | 'subscribe' | 'applyEdit'>;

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

function Select({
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
  value: string;
  values: readonly string[];
  optionLabel: (v: string) => string;
  disabled: boolean;
  onPick: (v: string) => void;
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
          if (values.includes(e.target.value)) onPick(e.target.value);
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

export function FuelAppliancePanel({
  store,
  id,
  canEdit,
}: {
  store: Store;
  id: string;
  canEdit: boolean;
}): ReactElement | null {
  const t = useT();
  const [ventProblem, setVentProblem] = useState(false);
  const objects = useSyncExternalStore(
    store.subscribe,
    () => store.getState().objects,
    () => store.getState().objects,
  );
  const o = fuelApplianceOf(objects, id);
  if (o === null) return null;
  const a = o.data.attributes;
  const kind = a.kind;
  const off = !canEdit;
  const commit = (patch: FuelPatch) => {
    const change = fuelApplianceChange(store.getState().objects, id, patch);
    if (change !== null) store.applyEdit([change]);
  };
  const size = (key: 'width' | 'depth', testId: string, label: MessageKey) => (
    <Box
      testId={testId}
      label={t(label)}
      value={formatLength(a[key], 16)}
      disabled={off}
      onText={(text) => {
        const p = parseLength(text, 'positive');
        if (!p.ok) return p.messageKey;
        commit({ [key]: p.inches });
        return null;
      }}
    />
  );
  const number = (key: 'inputBtuh' | 'kw', testId: string, label: MessageKey) => (
    <Box
      testId={testId}
      label={t(label)}
      value={numberText(a[key])}
      disabled={off}
      onText={(text) => {
        const r = positiveNumber(text);
        if (!r.ok) return 'office.inspector.fuel.number_invalid';
        commit({ [key]: r.value });
        return null;
      }}
    />
  );
  const yesNoSelect = (key: 'condensing' | 'outdoor' | 'directVent', testId: string, label: MessageKey) => (
    <Select
      testId={testId}
      label={t(label)}
      value={yesNo(a[key])}
      values={YES_NO}
      optionLabel={(v) => t(`office.code.${v}` as MessageKey)}
      disabled={off}
      onPick={(v) => commit({ [key]: fromYesNo(v) })}
    />
  );
  const vent = a.ventTerminal ?? null;
  const placeVent = (remove: boolean) => {
    const all = store.getState().objects;
    const change = ventTerminalChange(all, levelModelObjects(all, o.data.level), id, { remove });
    if (change !== null) store.applyEdit([change]);
    setVentProblem(!remove && change === null && vent === null);
  };
  return (
    <div className={styles.panel} data-testid="inspector" data-inspector-kind="fuel_appliance">
      <div className={styles.header}>
        <div className={styles.titleBlock}>
          <span className={styles.title} data-testid="inspector-title">
            {t(`office.inspector.fuel.kind.${kind}` as MessageKey)}
          </span>
          <span className={styles.subtitle} data-testid="inspector-subtitle">
            {t(`office.inspector.status.${o.data.status}`)}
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
          {size('width', 'fuel-width', 'office.inspector.fuel.width')}
          {size('depth', 'fuel-depth', 'office.inspector.fuel.depth')}
        </div>
        <Select
          testId="fuel-fuel"
          label={t('office.inspector.fuel.fuel')}
          value={a.fuel ?? NOT_SET}
          values={[NOT_SET, ...fuelsFor(kind)]}
          optionLabel={(v) =>
            v === NOT_SET
              ? t('office.code.not_set')
              : t(`office.inspector.fuel.fuel.${v}` as MessageKey)
          }
          disabled={off}
          onPick={(v) => commit({ fuel: v === NOT_SET ? null : (v as HvacFuel) })}
        />
      </div>
      <div className={styles.section} data-testid="fuel-code">
        <span className={styles.head}>{t('office.code.section')}</span>
        <div className={styles.grid2}>
          {number('inputBtuh', 'fuel-input', 'office.inspector.fuel.input')}
        </div>
        {showsCondensing(kind)
          ? yesNoSelect('condensing', 'fuel-condensing', 'office.inspector.fuel.condensing')
          : null}
        {yesNoSelect('outdoor', 'fuel-outdoor', 'office.inspector.fuel.outdoor')}
        {/* EZD-656 (G-013, G-067): Direct-vent, on the kinds that have a vent terminal (the Code field's own words). */}
        {showsVentTerminal(kind)
          ? yesNoSelect('directVent', 'fuel-direct-vent', 'office.code_object.field.direct_vent')
          : null}
        {showsGenerator(kind) ? (
          <>
            <div className={styles.grid2}>
              {number('kw', 'fuel-kw', 'office.inspector.fuel.kw')}
            </div>
            <Select
              testId="fuel-transfer"
              label={t('office.inspector.fuel.transfer')}
              value={a.transfer ?? NOT_SET}
              values={[NOT_SET, ...GENERATOR_TRANSFERS]}
              optionLabel={(v) =>
                v === NOT_SET
                  ? t('office.code.not_set')
                  : t(`office.inspector.fuel.transfer.${v}` as MessageKey)
              }
              disabled={off}
              onPick={(v) =>
                commit({
                  transfer: v === NOT_SET ? null : (v as (typeof GENERATOR_TRANSFERS)[number]),
                })
              }
            />
          </>
        ) : null}
        {showsVentTerminal(kind) ? (
          <div className={styles.field}>
            {t('office.inspector.fuel.vent')}
            <span className={styles.readOnly} data-testid="fuel-vent-state">
              {t(
                vent === null
                  ? 'office.inspector.fuel.vent.none'
                  : 'office.inspector.fuel.vent.placed',
              )}
            </span>
            <div className={styles.pair}>
              <button
                type="button"
                className={styles.small}
                data-testid="fuel-vent-place"
                disabled={off}
                onClick={() => placeVent(false)}
              >
                {t('office.inspector.fuel.vent.place')}
              </button>
              {vent === null ? null : (
                <button
                  type="button"
                  className={styles.small}
                  data-testid="fuel-vent-remove"
                  disabled={off}
                  onClick={() => placeVent(true)}
                >
                  {t('office.inspector.fuel.vent.remove')}
                </button>
              )}
            </div>
            {ventProblem ? (
              <span className={styles.error} data-testid="fuel-vent-error" role="alert">
                {t('office.inspector.fuel.vent.no_wall')}
              </span>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
