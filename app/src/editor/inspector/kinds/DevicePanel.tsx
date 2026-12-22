'use client';
// EZD-507 (S05 Controls "Fixture type tag edit (not in mockup) | Inspector, on a light | Set type tag, lumens, color
// temperature, trim, catalog item. | Edit model."; vault/build/assumptions.md EZD-507): the inspector for one selected
// light or fan: its kind and status, and its Fixture type. Each change is one edit (one undo step); without Edit model every
// field is read only. The catalog item is picked from the lighting catalog (EZD-401 picker).
// EZD-515 (S05 Validation "Ceiling fan blade clearance to walls and beams: warning when closer than the clearance in
// company settings under Defaults", "Hosted ceiling item left off any ceiling surface: red flag"; Q-0630 "the words
// show in the inspector on click"; AC-EZD-515-1; vault/build/assumptions.md EZD-515): a fan's Blade span, and the
// flag lines of a fan closer than the clearance or a hosted ceiling item off any ceiling.
// EZD-668 (phase-58 EZD-668 "Inspector in the S06 and S03d style (Q-0705, Q-0790): Serves (set by clicking an air
// handler or condenser (EZD-731) or a fixture after choosing Serves; it names the served object), Lockable, height";
// vault/build/assumptions/EZD-668.md): a disconnect's Serves and Lockable; its height is the height note's. Each change
// is one edit (one undo step).
// EZD-671 (phase-58 EZD-671 "Inspector in the S06 and S03d style (Q-0705, Q-0790): Connection (Hard-wired, Receptacle),
// Receptacle and In-use cover (shown for Receptacle only), Volts, Output amps, Load management, Holster height";
// vault/build/assumptions/EZD-671.md Settled wording row): an EV charger's section. Each change is one edit (one undo
// step); its height is the height note's.
// EZD-3065 (2.5D build spec "Inspector fields" Device row "Type, height to center, from wall start, circuit";
// AC-EZD-3065-1..4; vault/build/assumptions/EZD-3065.md): the device's own fields, in device-fields.ts.
import {
  fanClearanceWarnings,
  formatLength,
  isOffCeiling,
  keepClearWarning,
} from '@ezdraft/geometry';
import {
  useEffect,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type ReactElement,
} from 'react';
import { CatalogPicker } from '../../../components/catalog/CatalogPicker';
import { Icon } from '../../../components/icon/Icon';
import type { CatalogItem } from '../../../lib/catalog/catalog';
import { useT } from '../../../lib/messages';
import type { MessageKey } from '../../../server/messages/catalog';
import { heightNoteEdit, heightNoteView, type HeightNoteEdit } from '../../electrical/height-note';
import { disconnectChange, type DisconnectPatch } from '../../electrical/disconnect';
import { evChargerEdit, evChargerView, type EvChargerEdit } from './ev-charger-view';
import { deviceFieldEdit, deviceFieldsView, type DeviceFieldEdit } from './device-fields';
import { disconnectView } from './disconnect-view';
import { servesPick } from '../../electrical/serves-pick';
import { levelModelObjects } from '../inspector-edits';
import type { ModelStore } from '../../model/model-store';
import type { Objects } from '../../model/patches';
import {
  fixtureTypeEdit,
  fixtureTypeView,
  type FixtureTypeEdit,
  type FixtureTypeField,
} from '../../tools/fixture-type';
import styles from '../InspectorPanel.module.css';
import { LengthInput } from '../../../components/panel/LengthInput';

export type DevicePanelProps = {
  store: Pick<ModelStore, 'getState' | 'subscribe' | 'applyEdit'>;
  deviceId: string;
  canEdit: boolean;
  // Tests pass their own; the page reads GET /api/catalog.
  loadCatalog?: () => Promise<CatalogItem[]>;
  // EZD-515: the Defaults "Fan blade clearance"; null or absent is Not set (no fan check).
  fanClearance?: number | null;
};

async function fetchCatalogItems(): Promise<CatalogItem[]> {
  const res = await fetch('/api/catalog', { cache: 'no-store', credentials: 'same-origin' });
  if (res.status !== 200) throw new Error('catalog_load_failed');
  return ((await res.json()) as { items: CatalogItem[] }).items;
}

function TypeText<F extends string = FixtureTypeField>({
  field,
  label,
  value,
  disabled,
  onText,
}: {
  field: F;
  label: MessageKey;
  value: string;
  disabled: boolean;
  onText: (field: F, text: string) => MessageKey | null;
}): ReactElement {
  const t = useT();
  const testId = `device-${field}`;
  const [draft, setDraft] = useState(value);
  const [error, setError] = useState<MessageKey | null>(null);
  // A new value resets the draft and the error while rendering (react-hooks/set-state-in-effect).
  const [shown, setShown] = useState(value);
  if (shown !== value) {
    setShown(value);
    setDraft(value);
    setError(null);
  }
  const commit = () => {
    if (draft === value) {
      setError(null);
      return;
    }
    setError(onText(field, draft));
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commit();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setDraft(value);
      setError(null);
    }
  };
  return (
    <label className={styles.field}>
      {t(label)}
      <LengthInput
        className={styles.lengthBox}
        type="text"
        autoComplete="off"
        spellCheck={false}
        maxLength={64}
        aria-invalid={error !== null}
        disabled={disabled}
        data-testid={testId}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={onKeyDown}
        onBlur={commit}
      />
      {error === null ? null : (
        <span className={styles.error} role="alert" data-testid={`${testId}-error`}>
          {t(error)}
        </span>
      )}
    </label>
  );
}

// ---- EZD-515 fan clearance and hosted flags (S05 Validation "Ceiling fan blade clearance to walls and beams: warning
// when closer than the clearance in company settings under Defaults", "Hosted ceiling item left off any ceiling
// surface: red flag"; Q-0630 "the words show in the inspector on click"; AC-EZD-515-1) ----

export type CeilingFlagView = {
  /** True when the item is a hosted ceiling item in no room on its floor. */
  offCeiling: boolean;
  /** The fan's clearance warnings: the gap and the clearance as shown. */
  clearance: { against: 'wall' | 'beam'; gap: string; clearance: string }[];
  /** EZD-514: the member a can lands on where the room's framing is known; null when clear or unchecked. */
  keepClear: 'joist' | 'beam' | null;
};

/** The flags of one selected object, or null when it has none. `fanClearance` null is Not set (no fan check). */
export function ceilingFlagView(
  objects: Objects,
  id: string,
  fanClearance: number | null,
): CeilingFlagView | null {
  const key = id.toLowerCase();
  let level: string | null = null;
  for (const [k, v] of objects)
    if (k.toLowerCase() === key) {
      if (v.type !== 'device' && v.type !== 'access' && v.type !== 'hvac') return null;
      const l = (v.data as { level?: unknown }).level;
      level = typeof l === 'string' ? l : null;
    }
  if (level === null) return null;
  const all = levelModelObjects(objects, level);
  const o = all.find((x) => x.id.toLowerCase() === key);
  if (o === undefined) return null;
  const offCeiling = isOffCeiling(o, all);
  const clearance =
    fanClearance === null
      ? []
      : fanClearanceWarnings(o, all, fanClearance).map((w) => ({
          against: w.against,
          gap: formatLength(w.gap, 16),
          clearance: formatLength(fanClearance, 16),
        }));
  const keepClear = keepClearWarning(o, all)?.kind ?? null;
  return offCeiling || clearance.length > 0 || keepClear !== null
    ? { offCeiling, clearance, keepClear }
    : null;
}

// EZD-514 (S05 Validation "Keep-clear warning when a can lands on a joist or beam").
const KEEP_CLEAR_KEYS: Record<'joist' | 'beam', MessageKey> = {
  joist: 'office.device.keep_clear.joist',
  beam: 'office.device.keep_clear.beam',
};

const CLEARANCE_KEYS: Record<'wall' | 'beam', MessageKey> = {
  wall: 'office.device.fan_clearance.wall',
  beam: 'office.device.fan_clearance.beam',
};

/** The flag lines of one selected ceiling item, or nothing when it has none. */
export function CeilingFlags({
  objects,
  id,
  canEdit,
  fanClearance,
}: {
  objects: Objects;
  id: string;
  canEdit: boolean;
  fanClearance: number | null;
}): ReactElement | null {
  const t = useT();
  const flags = ceilingFlagView(objects, id, fanClearance);
  if (flags === null) return null;
  return (
    <>
      {flags.offCeiling ? (
        <div className={styles.flag} role="alert" data-testid="inspector-not-on-ceiling">
          <span className={styles.flagTitle}>
            <Icon name="error" size={18} />
            {t('office.device.not_on_ceiling')}
          </span>
          {canEdit ? (
            <span className={`${styles.hint} ${styles.flagHint}`}>
              {t('office.device.not_on_ceiling_hint')}
            </span>
          ) : null}
        </div>
      ) : null}
      {flags.clearance.map((w) => (
        <div
          key={w.against}
          className={styles.flag}
          role="alert"
          data-testid={`device-fan-clearance-${w.against}`}
        >
          <span className={styles.flagTitle}>
            <Icon name="error" size={18} />
            {t(CLEARANCE_KEYS[w.against], { gap: w.gap, clearance: w.clearance })}
          </span>
        </div>
      ))}
      {flags.keepClear === null ? null : (
        <div className={styles.flag} role="alert" data-testid="device-keep-clear">
          <span className={styles.flagTitle}>
            <Icon name="error" size={18} />
            {t(KEEP_CLEAR_KEYS[flags.keepClear])}
          </span>
        </div>
      )}
    </>
  );
}

const NOT_SET = 'not_set';
const yesNoValue = (v: boolean | null) => (v === true ? 'yes' : v === false ? 'no' : NOT_SET);
const yesNoOf = (v: string): boolean | null => (v === 'yes' ? true : v === 'no' ? false : null);

/** EZD-668: a disconnect's Serves and Lockable, or nothing when the device is not a disconnect. */
export function DisconnectSection({
  store,
  objects,
  deviceId,
  canEdit,
}: {
  store: Pick<ModelStore, 'getState' | 'applyEdit'>;
  objects: Objects;
  deviceId: string;
  canEdit: boolean;
}): ReactElement | null {
  const t = useT();
  const pick = useSyncExternalStore(servesPick.subscribe, servesPick.get, servesPick.get);
  const view = disconnectView(objects, deviceId);
  // A pick left open for this disconnect ends when it leaves the inspector or editing stops.
  useEffect(
    () => () => {
      if (servesPick.get().disconnect === deviceId) servesPick.set({ disconnect: null });
    },
    [deviceId],
  );
  if (view === null) return null;
  const choosing = pick.disconnect === deviceId;
  const apply = (patch: DisconnectPatch) => {
    const change = disconnectChange(store.getState().objects, deviceId, patch);
    if (change !== null) store.applyEdit([change]);
  };
  return (
    <div className={styles.section} data-testid="device-disconnect">
      <div className={styles.field}>
        {t('office.inspector.disconnect.serves')}
        <span data-testid="device-disconnect-serves">
          {view.served === null
            ? t('office.inspector.disconnect.serves_none')
            : t(view.served.label)}
        </span>
        {canEdit ? (
          <span>
            <button
              type="button"
              className={styles.select}
              data-testid="device-disconnect-choose"
              aria-pressed={choosing}
              disabled={!pick.available}
              title={
                pick.available ? undefined : t('office.inspector.disconnect.choose_electrical')
              }
              onClick={() => servesPick.set({ disconnect: choosing ? null : deviceId })}
            >
              {t(
                choosing
                  ? 'office.inspector.disconnect.cancel'
                  : 'office.inspector.disconnect.choose',
              )}
            </button>
            {view.served === null ? null : (
              <button
                type="button"
                className={styles.select}
                data-testid="device-disconnect-clear"
                onClick={() => apply({ servesObjectId: null })}
              >
                {t('office.inspector.disconnect.clear')}
              </button>
            )}
          </span>
        ) : null}
        {choosing && canEdit ? (
          <span className={styles.hint} data-testid="device-disconnect-hint">
            {t('office.inspector.disconnect.pick_hint')}
          </span>
        ) : null}
      </div>
      <label className={styles.field}>
        {t('office.inspector.disconnect.lockable')}
        <select
          className={styles.select}
          data-testid="device-disconnect-lockable"
          value={yesNoValue(view.lockable)}
          disabled={!canEdit}
          onChange={(e) => apply({ lockable: yesNoOf(e.target.value) })}
        >
          <option value={NOT_SET}>{t('office.code.not_set')}</option>
          <option value="yes">{t('office.code.yes')}</option>
          <option value="no">{t('office.code.no')}</option>
        </select>
      </label>
    </div>
  );
}

const EV_SELECTS = {
  connection: { options: ['hardwired', 'receptacle'], key: 'connection' },
  receptacleRating: {
    options: ['125v_15a', '125v_20a', '250v_30a', '250v_50a', 'other'],
    key: 'receptacle',
  },
  volts: { options: [120, 240], key: 'volts' },
  loadManagement: { options: ['none', 'ems', 'adjustable_setting'], key: 'load_management' },
} as const;
type EvSelectField = keyof typeof EV_SELECTS;

/** EZD-671: an EV charger's fields, or nothing when the device is not an EV charger. */
export function EvChargerSection({
  store,
  objects,
  deviceId,
  canEdit,
}: {
  store: Pick<ModelStore, 'getState' | 'applyEdit'>;
  objects: Objects;
  deviceId: string;
  canEdit: boolean;
}): ReactElement | null {
  const t = useT();
  const view = evChargerView(objects, deviceId);
  if (view === null) return null;
  const apply = (edit: EvChargerEdit): MessageKey | null => {
    const r = evChargerEdit(store.getState().objects, deviceId, edit);
    if (!r.ok) return r.messageKey;
    store.applyEdit([r.change]);
    return null;
  };
  const onText = (field: 'outputAmps' | 'holsterHeight', text: string) => apply({ field, text });
  const select = (field: EvSelectField) => {
    const { options, key } = EV_SELECTS[field];
    const value = view[field];
    return (
      <label className={styles.field}>
        {t(`office.inspector.ev_charger.${key}` as MessageKey)}
        <select
          className={styles.select}
          data-testid={`device-ev-${field}`}
          value={value === null ? NOT_SET : String(value)}
          disabled={!canEdit}
          onChange={(e) => {
            const v = e.target.value;
            const picked =
              v === NOT_SET
                ? null
                : ((options as readonly (string | number)[]).find((o) => String(o) === v) ?? null);
            apply({ field, value: picked } as EvChargerEdit);
          }}
        >
          <option value={NOT_SET}>{t('office.code.not_set')}</option>
          {options.map((o) => (
            <option key={o} value={String(o)}>
              {t(`office.inspector.ev_charger.${key}.${o}` as MessageKey)}
            </option>
          ))}
        </select>
      </label>
    );
  };
  const receptacle = view.connection === 'receptacle';
  return (
    <div className={styles.section} data-testid="device-ev-charger">
      {select('connection')}
      {receptacle ? select('receptacleRating') : null}
      {receptacle ? (
        <label className={styles.field}>
          {t('office.inspector.ev_charger.in_use_cover')}
          <select
            className={styles.select}
            data-testid="device-ev-inUseCover"
            value={yesNoValue(view.inUseCover)}
            disabled={!canEdit}
            onChange={(e) => apply({ field: 'inUseCover', value: yesNoOf(e.target.value) })}
          >
            <option value={NOT_SET}>{t('office.code.not_set')}</option>
            <option value="yes">{t('office.code.yes')}</option>
            <option value="no">{t('office.code.no')}</option>
          </select>
        </label>
      ) : null}
      {select('volts')}
      <div className={styles.grid2}>
        <TypeText
          field="outputAmps"
          label="office.inspector.ev_charger.output_amps"
          value={view.outputAmps}
          disabled={!canEdit}
          onText={onText}
        />
        <TypeText
          field="holsterHeight"
          label="office.inspector.ev_charger.holster_height"
          value={view.holsterHeight}
          disabled={!canEdit}
          onText={onText}
        />
      </div>
      {select('loadManagement')}
    </div>
  );
}

const NO_CIRCUIT = '';

/** EZD-3065: Type, Height to center, From wall start and Circuit; nothing when the id names no device. */
export function DeviceFieldsSection({
  store,
  objects,
  deviceId,
  canEdit,
}: {
  store: Pick<ModelStore, 'getState' | 'applyEdit'>;
  objects: Objects;
  deviceId: string;
  canEdit: boolean;
}): ReactElement | null {
  const t = useT();
  const [refusal, setRefusal] = useState<MessageKey | null>(null);
  const view = deviceFieldsView(objects, deviceId);
  if (view === null) return null;
  const apply = (edit: DeviceFieldEdit): MessageKey | null => {
    const r = deviceFieldEdit(store.getState().objects, deviceId, edit);
    if (!r.ok) return r.messageKey;
    if (r.changes.length > 0) store.applyEdit(r.changes);
    return null;
  };
  const onText = (field: 'heightToCenter' | 'fromWallStart', text: string) =>
    apply(
      field === 'heightToCenter' ? { field: 'height', text } : { field: 'fromWallStart', text },
    );
  return (
    <div className={styles.section} data-testid="device-fields">
      <label className={styles.field}>
        {t('office.device.fields.type')}
        <select
          className={styles.select}
          data-testid="device-kind"
          value={view.kind}
          disabled={!canEdit}
          onChange={(e) =>
            setRefusal(apply({ field: 'kind', value: e.target.value as typeof view.kind }))
          }
        >
          {view.types.map((k) => (
            <option key={k} value={k}>
              {t(`office.fixtures.detail.${k}` as MessageKey)}
            </option>
          ))}
        </select>
      </label>
      {view.height === null && view.fromWallStart === null ? null : (
        <div className={styles.grid2}>
          {view.height === null ? null : view.heightReadOnly ? (
            <div className={styles.field}>
              {t('office.device.fields.height_to_center')}
              <span data-testid="device-heightToCenter-readonly">
                {view.height === '' ? t('office.code.not_set') : view.height}
              </span>
            </div>
          ) : (
            <TypeText
              field="heightToCenter"
              label="office.device.fields.height_to_center"
              value={view.height}
              disabled={!canEdit}
              onText={onText}
            />
          )}
          {view.fromWallStart === null ? null : (
            <TypeText
              field="fromWallStart"
              label="office.device.fields.from_wall_start"
              value={view.fromWallStart}
              disabled={!canEdit}
              onText={onText}
            />
          )}
        </div>
      )}
      <label className={styles.field}>
        {t('office.device.fields.circuit')}
        <select
          className={styles.select}
          data-testid="device-circuit"
          value={view.circuit ?? NO_CIRCUIT}
          disabled={!canEdit}
          onChange={(e) =>
            setRefusal(
              apply({
                field: 'circuit',
                value: e.target.value === NO_CIRCUIT ? null : e.target.value,
              }),
            )
          }
        >
          <option value={NO_CIRCUIT}>{t('office.device.fields.circuit_none')}</option>
          {view.circuits.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
      </label>
      {refusal === null ? null : (
        <span className={styles.error} role="alert" data-testid="device-fields-error">
          {t(refusal)}
        </span>
      )}
    </div>
  );
}

export function DevicePanel({
  store,
  deviceId,
  canEdit,
  loadCatalog = fetchCatalogItems,
  fanClearance = null,
}: DevicePanelProps): ReactElement | null {
  const t = useT();
  const objects = useSyncExternalStore(
    store.subscribe,
    () => store.getState().objects,
    () => store.getState().objects,
  );
  const [picking, setPicking] = useState(false);
  const [refusal, setRefusal] = useState<MessageKey | null>(null);
  const [names, setNames] = useState<ReadonlyMap<string, string>>(new Map());
  const view = fixtureTypeView(objects, deviceId);
  // EZD-603: every device has its height note; only a light or fan has the fixture type.
  const note = heightNoteView(objects, deviceId);
  const [noteRefusal, setNoteRefusal] = useState<MessageKey | null>(null);
  const itemId = view?.catalogItemId ?? null;
  const known = itemId === null || names.has(itemId);
  useEffect(() => {
    if (known) return;
    let live = true;
    loadCatalog().then(
      (items) => live && setNames(new Map(items.map((i) => [i.id, i.name]))),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [known, loadCatalog]);
  if (note === null) return null;
  // EZD-3008: a hosted device may not carry attributes.height (the note's Height field).
  const hosted = (deviceFieldsView(objects, deviceId)?.host ?? null) !== null;

  const applyNote = (edit: HeightNoteEdit): MessageKey | null => {
    const r = heightNoteEdit(store.getState().objects, deviceId, edit);
    if (!r.ok) return r.messageKey;
    store.applyEdit([r.change]);
    return null;
  };
  const onNoteText = (field: 'heightLabel' | 'height', text: string) => applyNote({ field, text });

  const apply = (edit: FixtureTypeEdit): MessageKey | null => {
    const r = fixtureTypeEdit(store.getState().objects, deviceId, edit);
    if (!r.ok) return r.messageKey;
    store.applyEdit([r.change]);
    return null;
  };
  const onText = (field: FixtureTypeField, text: string) => apply({ field, text });
  const pickItem = (item: CatalogItem | null) => {
    if (item !== null) setNames((m) => new Map(m).set(item.id, item.name));
    setRefusal(apply({ field: 'catalogItemId', value: item?.id ?? null }));
    setPicking(false);
  };
  const itemText =
    itemId === null ? t('office.device.type.catalog_none') : (names.get(itemId) ?? itemId);

  return (
    <div className={styles.panel} data-testid="inspector" data-inspector-kind="device">
      <div className={styles.header}>
        <div className={styles.titleBlock}>
          <span className={styles.title} data-testid="inspector-title">
            {t(`office.fixtures.detail.${note.kind}` as MessageKey)}
          </span>
        </div>
        {canEdit ? (
          <span className={styles.tag} data-testid="device-status">
            {t(`office.inspector.status.${note.status}` as MessageKey)}
          </span>
        ) : (
          <span className={styles.badge} data-testid="inspector-view-only">
            <Icon name="visibility" size={14} />
            {t('office.inspector.view_only')}
          </span>
        )}
      </div>
      <CeilingFlags objects={objects} id={deviceId} canEdit={canEdit} fanClearance={fanClearance} />
      <DeviceFieldsSection store={store} objects={objects} deviceId={deviceId} canEdit={canEdit} />
      <DisconnectSection store={store} objects={objects} deviceId={deviceId} canEdit={canEdit} />
      <EvChargerSection store={store} objects={objects} deviceId={deviceId} canEdit={canEdit} />
      {view === null ? null : (
        <div className={styles.section} data-testid="device-type">
          <span className={styles.head}>{t('office.device.type.heading')}</span>
          <div className={styles.grid2}>
            <TypeText
              field="typeTag"
              label="office.device.type.tag"
              value={view.typeTag}
              disabled={!canEdit}
              onText={onText}
            />
            <TypeText
              field="lumens"
              label="office.device.type.lumens"
              value={view.lumens}
              disabled={!canEdit}
              onText={onText}
            />
          </div>
          <div className={styles.grid2}>
            <TypeText
              field="colorTemp"
              label="office.device.type.color_temp"
              value={view.colorTemp}
              disabled={!canEdit}
              onText={onText}
            />
            <TypeText
              field="trim"
              label="office.device.type.trim"
              value={view.trim}
              disabled={!canEdit}
              onText={onText}
            />
          </div>
          {view.kind === 'ceiling_fan' ? (
            <div className={styles.grid2}>
              <TypeText
                field="bladeSpan"
                label="office.device.blade_span"
                value={view.bladeSpan}
                disabled={!canEdit}
                onText={onText}
              />
            </div>
          ) : null}
          <div className={styles.field}>
            {t('office.device.type.catalog')}
            <span data-testid="device-catalog">{itemText}</span>
            {canEdit ? (
              <span>
                <button
                  type="button"
                  className={styles.select}
                  data-testid="device-catalog-pick"
                  onClick={() => setPicking((p) => !p)}
                >
                  {t('office.device.type.catalog_pick')}
                </button>
                {itemId === null ? null : (
                  <button
                    type="button"
                    className={styles.select}
                    data-testid="device-catalog-clear"
                    onClick={() => pickItem(null)}
                  >
                    {t('office.device.type.catalog_clear')}
                  </button>
                )}
              </span>
            ) : null}
          </div>
          {picking && canEdit ? (
            <CatalogPicker initialCategory="lighting" onPick={pickItem} />
          ) : null}
          {refusal === null ? null : (
            <span className={styles.error} role="alert" data-testid="device-type-error">
              {t(refusal)}
            </span>
          )}
        </div>
      )}
      {/* EZD-603 (S06 Device height note toggle "Inspector, on a selected device ... Off by default. Edit model."). */}
      <div className={styles.section} data-testid="device-height-note">
        <span className={styles.head}>{t('office.device.height_note.heading')}</span>
        <label className={styles.field}>
          <span>
            <input
              type="checkbox"
              checked={note.on}
              disabled={!canEdit}
              data-testid="device-height-note-toggle"
              onChange={(e) =>
                setNoteRefusal(applyNote({ field: 'heightNote', value: e.target.checked }))
              }
            />{' '}
            {t('office.device.height_note.show')}
          </span>
        </label>
        <div className={styles.grid2}>
          <TypeText
            field="heightLabel"
            label="office.device.height_note.label"
            value={note.label}
            disabled={!canEdit}
            onText={onNoteText}
          />
          {/* EZD-3065: a hosted device's height is Height to center (its host's) or none, not this field. */}
          {hosted ? null : (
            <TypeText
              field="height"
              label="office.device.height_note.height"
              value={note.height}
              disabled={!canEdit}
              onText={onNoteText}
            />
          )}
        </div>
        {noteRefusal === null ? null : (
          <span className={styles.error} role="alert" data-testid="device-height-note-error">
            {t(noteRefusal)}
          </span>
        )}
      </div>
    </div>
  );
}
