'use client';
// EZD-630 (vault/build/assumptions/EZD-630.md Settled "Which circuit an appliance or HVAC unit is on" and the wording row
// 'Electric point "Circuit"'): one electric utility point alone shows its Circuit and GFCI/AFCI, editable, above the
// bulk inspector it shows otherwise (status and the rest). An appliance or air handler or condenser it serves is on
// that circuit for the code rules (NE2-003). Shown by the last kind (objects.tsx), as WallFixtureSection is.
import type { ReactElement } from 'react';
import type { CircuitProtection } from '@ezdraft/geometry';
import { useT } from '../../../lib/messages';
import type { MessageKey } from '../../../server/messages/catalog';
import { ELECTRIC_POINT_PROTECTIONS, electricPointChange, electricPointView } from '../../edit/electric-point-edit';
import styles from '../InspectorPanel.module.css';
import type { InspectorKindProps } from './types';

const PROTECTION_KEY: Readonly<Record<CircuitProtection | 'none', MessageKey>> = {
  none: 'office.device.electric_point.protection_none',
  gfci: 'office.device.electric_point.protection_gfci',
  afci: 'office.device.electric_point.protection_afci',
  dual: 'office.device.electric_point.protection_dual',
};

/** The electric point section of one selected object, or nothing when it is not an electric utility point. */
export function ElectricPointSection({
  ctx,
  id,
}: {
  ctx: InspectorKindProps['ctx'];
  id: string;
}): ReactElement | null {
  const t = useT();
  const view = electricPointView(ctx.objects, id);
  if (view === null) return null;
  const apply = (patch: Parameters<typeof electricPointChange>[2]) => {
    const change = electricPointChange(ctx.store.getState().objects, id, patch);
    if (change !== null) ctx.store.applyEdit([change]);
  };
  const label = (c: (typeof view.circuits)[number]) =>
    [
      view.manyPanels ? c.panel : null,
      t('office.device.electric_point.circuit_option', { number: c.number }),
      c.name === '' ? null : c.name,
    ]
      .filter((x) => x !== null)
      .join(' · ');
  return (
    <div className={styles.section} data-testid="electric-point-section">
      <label className={styles.field}>
        {t('office.device.electric_point.circuit')}
        <select
          className={styles.select}
          data-testid="electric-point-circuit"
          disabled={!ctx.canEdit}
          value={view.circuit ?? ''}
          onChange={(e) => apply({ circuit: e.target.value === '' ? null : e.target.value })}
        >
          <option value="">{t('office.device.electric_point.no_circuit')}</option>
          {view.circuits.map((c) => (
            <option key={c.id} value={c.id}>
              {label(c)}
            </option>
          ))}
        </select>
      </label>
      <label className={styles.field}>
        {t('office.device.electric_point.protection')}
        <select
          className={styles.select}
          data-testid="electric-point-protection"
          disabled={!ctx.canEdit}
          value={view.protection ?? ''}
          onChange={(e) => {
            const v = e.target.value === '' ? null : (e.target.value as CircuitProtection);
            if (ELECTRIC_POINT_PROTECTIONS.includes(v)) apply({ protection: v });
          }}
        >
          {ELECTRIC_POINT_PROTECTIONS.map((p) => (
            <option key={p ?? 'none'} value={p ?? ''}>
              {t(PROTECTION_KEY[p ?? 'none'])}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
