'use client';
// EZD-647 (Q-0789; Q-0705; phase-57 EZD-647 "loft room below, clear height above and below, access (stair, ladder,
// alternating tread)"; AC-EZD-647-3; vault/build/assumptions/EZD-647.md Settled wording "Loft: Room below, Clear
// height above, Clear height below, Access (Stair, Ladder, Alternating tread), Sleeping loft"): the loft inspector.
// Each change is one edit (one undo step). Room below lists the rooms of the loft's floor by name; a loft whose room was
// deleted shows Not set until one is chosen.
import type { ReactElement } from 'react';
import { LOFT_ACCESSES, parseStoredObject, type LoftAccess } from '@ezdraft/geometry';
import { useT } from '../../../lib/messages';
import type { Objects } from '../../model/patches';
import { idKey } from '../../shared/ids';
import styles from '../InspectorPanel.module.css';
import {
  RailFrame,
  RailLength,
  railAttributesChange,
  railOf,
  useObjects,
  type RailData,
  type RailStore,
} from './GuardPanel';

type LoftAttributes = RailData<'loft'>['attributes'];

/** The rooms of floor `level`, by name then id, for the Room below list. */
export function roomsOnLevel(objects: Objects, level: string): { id: string; name: string }[] {
  const out: { id: string; name: string }[] = [];
  for (const [id, v] of objects) {
    if (v.type !== 'room') continue;
    const r = parseStoredObject({
      id,
      type: 'room',
      schema_version: v.schemaVersion,
      data: v.data,
    });
    if (!r.ok || r.object.type !== 'room' || idKey(r.object.data.level) !== idKey(level)) continue;
    out.push({ id, name: r.object.data.attributes.name });
  }
  return out.sort((x, y) => x.name.localeCompare(y.name) || (x.id < y.id ? -1 : 1));
}

export function LoftInspector({
  store,
  loftId,
  canEdit,
}: {
  store: RailStore;
  loftId: string;
  canEdit: boolean;
}): ReactElement | null {
  const t = useT();
  const objects = useObjects(store);
  const loft = railOf(objects, loftId, 'loft');
  if (loft === null) return null;
  const a = loft.data.attributes;
  const rooms = roomsOnLevel(objects, loft.data.level);
  const roomValue =
    rooms.find((r) => a.roomId !== null && idKey(r.id) === idKey(a.roomId))?.id ?? '';
  const commit = (patch: Partial<LoftAttributes>) => {
    const change = railAttributesChange(store.getState().objects, loftId, 'loft', patch);
    if (change !== null) store.applyEdit([change]);
  };
  return (
    <RailFrame
      kind="loft"
      title="office.inspector.loft.title"
      status={loft.data.status}
      canEdit={canEdit}
    >
      <div className={styles.section}>
        <label className={styles.field}>
          {t('office.inspector.loft.room_below')}
          <select
            className={styles.select}
            data-testid="loft-room-below"
            value={roomValue}
            disabled={!canEdit}
            onChange={(e) => {
              if (e.target.value !== '') commit({ roomId: e.target.value });
            }}
          >
            {roomValue === '' ? <option value="">{t('office.code.not_set')}</option> : null}
            {rooms.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </label>
        <div className={styles.grid2}>
          <RailLength
            testId="loft-clear-above"
            label={t('office.inspector.loft.clear_height_above')}
            value={a.clearHeightAbove}
            kind="positive"
            nullable={false}
            disabled={!canEdit}
            onInches={(v) => v !== null && commit({ clearHeightAbove: v })}
          />
          <RailLength
            testId="loft-clear-below"
            label={t('office.inspector.loft.clear_height_below')}
            value={a.clearHeightBelow}
            kind="positive"
            nullable={false}
            disabled={!canEdit}
            onInches={(v) => v !== null && commit({ clearHeightBelow: v })}
          />
        </div>
        <label className={styles.field}>
          {t('office.inspector.loft.access')}
          <select
            className={styles.select}
            data-testid="loft-access"
            value={a.access}
            disabled={!canEdit}
            onChange={(e) => {
              const v = e.target.value as LoftAccess;
              if (LOFT_ACCESSES.includes(v)) commit({ access: v });
            }}
          >
            {LOFT_ACCESSES.map((k) => (
              <option key={k} value={k}>
                {t(`office.inspector.loft.access.${k}`)}
              </option>
            ))}
          </select>
        </label>
        <label className={styles.check}>
          <input
            type="checkbox"
            data-testid="loft-sleeping"
            checked={a.sleepingLoft}
            disabled={!canEdit}
            onChange={(e) => commit({ sleepingLoft: e.target.checked })}
          />
          {t('office.inspector.loft.sleeping_loft')}
        </label>
      </div>
    </RailFrame>
  );
}
