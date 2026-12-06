'use client';
// EZD-652 (Q-0789; Q-0705 "built in the S03d inspector style ... no new boards"; phase-57 EZD-652 "Glass block as a
// wall layer material in the wall inspector's layers ... and as a window infill ...; under Code: unit type ... and
// unit thickness, and design wind pressure for an exterior infill"; vault/build/assumptions/EZD-652.md Settled wording
// rows): the glass block Code fields, shown under the wall and opening inspector (kinds/objects.tsx).
// - One wall with a Glass block layer: Code, Unit type and Unit thickness.
// - One window: Infill (None, Glass block); with Glass block, Code, Unit type, Unit thickness and Design wind pressure.
// Each change is one edit (one undo step): a list on change, a box on Enter or on leaving it. The unit is stored whole
// (schema/wall.ts `glassBlockUnit`: type and thickness together), so a type chosen before its thickness (or the other
// way round) is held here until both are given. An empty box or Not set stores null. Without Edit model and the lock
// the fields are disabled.
import { useState, useSyncExternalStore, type ReactElement } from 'react';
import {
  CURRENT_SCHEMA_VERSION,
  DETAIL_DISPLAY_DENOMINATOR,
  GLASS_BLOCK_UNIT_TYPES,
  formatLength,
  parseLength,
  parseStoredObject,
  type GlassBlockUnit,
  type GlassBlockUnitType,
  type ModelObject,
} from '@ezdraft/geometry';
import { LengthInput } from '../../../components/panel/LengthInput';
import { useT } from '../../../lib/messages';
import type { MessageKey } from '../../../server/messages/catalog';
import type { ModelStore } from '../../model/model-store';
import type { Change, Objects } from '../../model/patches';
import { idKey } from '../../shared/ids';
import styles from '../InspectorPanel.module.css';
import { designPressurePatch } from './GarageDoorPanel';
import type { InspectorKindContext } from './types';

type Wall = Extract<ModelObject, { type: 'wall' }>;
type Opening = Extract<ModelObject, { type: 'opening' }>;
type Entry = Wall | Opening;
type Patch = {
  infill?: 'glass_block' | null;
  glassBlockUnit?: GlassBlockUnit | null;
  designPressure?: number | null;
};

const isGlassWall = (o: Entry) => o.type === 'wall' && o.data.attributes.layers.some((l) => l.material === 'glass_block');
const isWindow = (o: Entry) => o.type === 'opening' && o.data.attributes.kind === 'window';

/** The wall or window `id` names when it takes glass block fields (a wall with a Glass block layer, any window). */
export function glassBlockHostOf(objects: Objects, id: string): Entry | null {
  const key = idKey(id);
  for (const [k, v] of objects) {
    if (idKey(k) !== key) continue;
    if (v.type !== 'wall' && v.type !== 'opening') return null;
    const r = parseStoredObject({ id: k, type: v.type, schema_version: v.schemaVersion, data: v.data });
    if (!r.ok || (r.object.type !== 'wall' && r.object.type !== 'opening')) return null;
    const o = r.object as Entry;
    return isGlassWall(o) || isWindow(o) ? o : null;
  }
  return null;
}

/** The change that sets some of the object's glass block values, or null when nothing changes or it is not valid. */
export function glassBlockChange(objects: Objects, id: string, patch: Patch): Change | null {
  const o = glassBlockHostOf(objects, id);
  if (o === null) return null;
  if (o.type === 'wall' && (patch.infill !== undefined || patch.designPressure !== undefined)) return null;
  const before = o.data.attributes as Record<string, unknown>;
  const next: Record<string, unknown> = { ...before, ...patch };
  // Infill None clears the window's glass block values with it, in the same edit.
  if (patch.infill === null) Object.assign(next, { glassBlockUnit: null, designPressure: null });
  const keys = Object.keys(next);
  if (keys.every((k) => JSON.stringify(before[k] ?? null) === JSON.stringify(next[k] ?? null))) return null;
  // The rest of the stored data (its Code fields in `code`) is kept as it is.
  const stored = objects.get(o.id)!;
  const data = { ...stored.data, attributes: next };
  const r = parseStoredObject({ id: o.id, type: o.type, schema_version: CURRENT_SCHEMA_VERSION, data });
  if (!r.ok) return null;
  return { id: o.id, value: { ...stored, schemaVersion: CURRENT_SCHEMA_VERSION, data } };
}

/** The unit thickness typed, as a length above 0; empty is Not set. */
export function unitThicknessOf(text: string): { ok: true; inches: number | null } | { ok: false; messageKey: MessageKey } {
  if (text.trim() === '') return { ok: true, inches: null };
  const r = parseLength(text, 'other');
  if (!r.ok) return { ok: false, messageKey: r.messageKey as MessageKey };
  if (r.inches <= 0) return { ok: false, messageKey: 'office.code.invalid' };
  return { ok: true, inches: r.inches };
}

/** The unit to store from a type and a thickness, either one possibly not set: whole, or null. */
export function unitOf(type: GlassBlockUnitType | null, thickness: number | null): GlassBlockUnit | null {
  return type === null || thickness === null ? null : { unitType: type, thickness };
}

const NOT_SET = 'not_set';
const NONE = 'none';
type Store = Pick<ModelStore, 'getState' | 'subscribe' | 'applyEdit'>;

export function GlassBlockCode({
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
  // A type or a thickness given before the other (the unit is stored whole).
  const [held, setHeld] = useState<{ type: GlassBlockUnitType | null; thickness: number | null }>({
    type: null,
    thickness: null,
  });
  const o = glassBlockHostOf(objects, id);
  if (o === null) return null;
  const a = o.data.attributes;
  const unit = a.glassBlockUnit ?? null;
  const type = unit?.unitType ?? held.type;
  const thickness = unit?.thickness ?? held.thickness;
  const off = !canEdit;
  const commit = (patch: Patch) => {
    const change = glassBlockChange(store.getState().objects, id, patch);
    if (change !== null) store.applyEdit([change]);
  };
  const setUnit = (nextType: GlassBlockUnitType | null, nextThickness: number | null) => {
    const whole = unitOf(nextType, nextThickness);
    setHeld(whole === null ? { type: nextType, thickness: nextThickness } : { type: null, thickness: null });
    if (whole !== null || unit !== null) commit({ glassBlockUnit: whole });
  };
  const opening = o.type === 'opening' ? o : null;
  const glass = opening === null || opening.data.attributes.infill === 'glass_block';

  const box = (
    testId: string,
    label: MessageKey,
    value: string,
    onText: (text: string) => MessageKey | null,
  ) => (
    <label className={styles.field}>
      {t(label)}
      <LengthInput
        className={styles.lengthBox}
        type="text"
        autoComplete="off"
        spellCheck={false}
        maxLength={32}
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
    <div className={styles.section} data-testid="glass-block-code">
      {opening !== null ? (
        <label className={styles.field}>
          {t('office.inspector.glass_block.infill')}
          <select
            className={styles.select}
            data-testid="glass-block-infill"
            value={opening.data.attributes.infill ?? NONE}
            disabled={off}
            onChange={(e) => {
              setHeld({ type: null, thickness: null });
              commit({ infill: e.target.value === NONE ? null : 'glass_block' });
            }}
          >
            <option value={NONE}>{t('office.inspector.glass_block.none')}</option>
            <option value="glass_block">{t('office.inspector.material.glass_block')}</option>
          </select>
        </label>
      ) : null}
      {glass ? (
        <>
          <span className={styles.head}>{t('office.code.section')}</span>
          <label className={styles.field}>
            {t('office.inspector.glass_block.unit_type')}
            <select
              className={styles.select}
              data-testid="glass-block-unit-type"
              value={type ?? NOT_SET}
              disabled={off}
              onChange={(e) =>
                setUnit(e.target.value === NOT_SET ? null : (e.target.value as GlassBlockUnitType), thickness)
              }
            >
              <option value={NOT_SET}>{t('office.code.not_set')}</option>
              {GLASS_BLOCK_UNIT_TYPES.map((u) => (
                <option key={u} value={u}>
                  {t(`office.inspector.glass_block.unit.${u}`)}
                </option>
              ))}
            </select>
          </label>
          {box(
            'glass-block-unit-thickness',
            'office.inspector.glass_block.unit_thickness',
            thickness === null ? '' : formatLength(thickness, DETAIL_DISPLAY_DENOMINATOR),
            (text) => {
              const r = unitThicknessOf(text);
              if (!r.ok) return r.messageKey;
              setUnit(type, r.inches);
              return null;
            },
          )}
          {opening !== null
            ? box(
                'glass-block-design-pressure',
                'office.inspector.glass_block.design_pressure',
                opening.data.attributes.designPressure == null ? '' : String(opening.data.attributes.designPressure),
                (text) => {
                  const r = designPressurePatch(text);
                  if (!r.ok) return r.messageKey;
                  commit({ designPressure: r.patch.designPressure ?? null });
                  return null;
                },
              )
            : null}
        </>
      ) : null}
    </div>
  );
}

/** The section for the one selected object (rooms left out), shown under its inspector; nothing for any other. */
export function GlassBlockSection({ ctx, id }: { ctx: InspectorKindContext; id: string }): ReactElement | null {
  if (glassBlockHostOf(ctx.objects, id) === null) return null;
  return <GlassBlockCode key={`glass-${id}`} store={ctx.store} id={id} canEdit={ctx.canEdit} />;
}
