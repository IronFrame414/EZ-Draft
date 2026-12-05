'use client';
// EZD-647 (Q-0789; Q-0705; phase-57 EZD-647 "ramp width, rise, run, serves the egress door, handrails, handrail height,
// landing depths"; AC-EZD-647-2; vault/build/assumptions/EZD-647.md Settled wording, Open "Ramp width and run"): the
// ramp inspector. Each change is one edit (one undo step). Width and run also reshape the ramp's outline from its
// bottom-left corner, so the plan draws what the fields say. Handrail height is a Code value (null when not given).
import type { ReactElement } from 'react';
import { HANDRAIL_SIDES, rampCorners, rampFrame, type HandrailSides } from '@ezdraft/geometry';
import { useT } from '../../../lib/messages';
import type { MessageKey } from '../../../server/messages/catalog';
import type { Objects, Change } from '../../model/patches';
import styles from '../InspectorPanel.module.css';
import {
  RailFrame,
  RailLength,
  railChange,
  railOf,
  useObjects,
  type RailData,
  type RailStore,
} from './GuardPanel';

type RampAttributes = RailData<'ramp'>['attributes'];

/** The change that sets some of the ramp's attributes; a new width or run reshapes its outline to match. */
export function rampAttributesChange(
  objects: Objects,
  id: string,
  patch: Partial<RampAttributes>,
): Change | null {
  return railChange(objects, id, 'ramp', (d) => {
    const attributes = { ...d.attributes, ...patch };
    if (attributes.width === d.attributes.width && attributes.run === d.attributes.run)
      return { ...d, attributes };
    const f = rampFrame(d.geometry.boundary);
    return {
      ...d,
      attributes,
      geometry: { boundary: rampCorners(f, attributes.width, attributes.run) },
    };
  });
}

export function RampInspector({
  store,
  rampId,
  canEdit,
}: {
  store: RailStore;
  rampId: string;
  canEdit: boolean;
}): ReactElement | null {
  const t = useT();
  const objects = useObjects(store);
  const ramp = railOf(objects, rampId, 'ramp');
  if (ramp === null) return null;
  const a = ramp.data.attributes;
  const commit = (patch: Partial<RampAttributes>) => {
    const change = rampAttributesChange(store.getState().objects, rampId, patch);
    if (change !== null) store.applyEdit([change]);
  };
  const length = (
    key: 'width' | 'rise' | 'run' | 'topLanding' | 'bottomLanding',
    testId: string,
    label: MessageKey,
  ) => (
    <RailLength
      testId={testId}
      label={t(label)}
      value={a[key]}
      kind={key === 'topLanding' || key === 'bottomLanding' ? 'other' : 'positive'}
      nullable={false}
      disabled={!canEdit}
      onInches={(v) => v !== null && commit({ [key]: v })}
    />
  );
  return (
    <RailFrame
      kind="ramp"
      title="office.inspector.ramp.title"
      status={ramp.data.status}
      canEdit={canEdit}
    >
      <div className={styles.section}>
        <div className={styles.grid2}>
          {length('width', 'ramp-width', 'office.inspector.ramp.width')}
          {length('rise', 'ramp-rise', 'office.inspector.ramp.rise')}
          {length('run', 'ramp-run', 'office.inspector.ramp.run')}
        </div>
        <label className={styles.check}>
          <input
            type="checkbox"
            data-testid="ramp-serves-egress-door"
            checked={a.servesEgressDoor}
            disabled={!canEdit}
            onChange={(e) => commit({ servesEgressDoor: e.target.checked })}
          />
          {t('office.inspector.ramp.serves_egress_door')}
        </label>
        <label className={styles.field}>
          {t('office.inspector.ramp.handrails')}
          <select
            className={styles.select}
            data-testid="ramp-handrails"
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
          {length('topLanding', 'ramp-top-landing', 'office.inspector.ramp.top_landing')}
          {length('bottomLanding', 'ramp-bottom-landing', 'office.inspector.ramp.bottom_landing')}
        </div>
      </div>
      <div className={styles.section} data-testid="ramp-code">
        <span className={styles.head}>{t('office.code.section')}</span>
        <RailLength
          testId="ramp-handrail-height"
          label={t('office.inspector.ramp.handrail_height')}
          value={a.handrailHeight}
          kind="positive"
          nullable
          disabled={!canEdit}
          onInches={(v) => commit({ handrailHeight: v })}
        />
      </div>
    </RailFrame>
  );
}
