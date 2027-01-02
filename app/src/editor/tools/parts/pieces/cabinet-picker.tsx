// EZD-3057 (2.5D build spec "Input and editing > Placement behavior" Cabinet "pick from the catalog, then click near a
// wall"; AC-EZD-3057-4; vault/build/assumptions/EZD-3057.md): the Cabinet tool's picker over the plan. It reads the
// standard configurations (GET /api/catalog?view=cabinets, EZD-3031's seeded codes) and hands the one pressed to the
// drawing controller; the next click near a wall places it. Loaded by parts/cabinet.tsx through a lazy module.
import { useCallback, useEffect, useState } from 'react';
import { cabinetFromCatalog, type CabinetCatalogItem } from '@ezdraft/geometry/cabinets';
import { useT } from '../../../../lib/messages';
import touch from '../../../../styles/touch.module.css';
import { spaceAppliancesOf } from '../../../cabinets/appliance-space';
import type { CabinetChoice } from '../../../cabinets/cabinet-tool';
import type { LayerPartProps } from '../types';
import styles from './cabinet-picker.module.css';

type Load = { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; cabinets: readonly CabinetChoice[] };

type Row = CabinetCatalogItem & { id: string; name: string; appliances?: unknown };

// Each row the read gives as the box it places (EZD-3031 cabinetFromCatalog); a row that makes no box is left out.
// EZD-2241: an appliance space keeps the appliances the read links to it.
export function cabinetChoices(rows: readonly Row[]): CabinetChoice[] {
  return rows.flatMap((r) => {
    const attributes = cabinetFromCatalog(r);
    if (attributes === null) return [];
    const appliances = spaceAppliancesOf(r.appliances);
    return [{ id: r.id, code: attributes.code, name: r.name, attributes, ...(appliances === undefined ? {} : { appliances }) }];
  });
}

async function loadCabinets(): Promise<readonly CabinetChoice[]> {
  const res = await fetch('/api/catalog?view=cabinets', { cache: 'no-store', credentials: 'same-origin' });
  if (!res.ok) throw new Error(`catalog_${res.status}`);
  const body = (await res.json()) as { cabinets?: Row[] };
  return cabinetChoices(body.cabinets ?? []);
}

export function CabinetPicker({ ui, controller }: LayerPartProps) {
  const t = useT();
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [seq, setSeq] = useState(0);
  const on = ui.tool === 'cabinet';
  useEffect(() => {
    if (!on) return;
    let live = true;
    loadCabinets().then(
      (cabinets) => live && setLoad({ kind: 'ready', cabinets }),
      () => live && setLoad({ kind: 'failed' }),
    );
    return () => {
      live = false;
    };
  }, [on, seq]);
  // Try again shows the loading line until the read answers.
  const retry = useCallback(() => {
    setLoad({ kind: 'loading' });
    setSeq((n) => n + 1);
  }, []);
  if (!on) return null;
  const chosen = ui.cabinetChoice ?? null;
  return (
    <section className={styles.picker} aria-label={t('office.cabinet_tool.title')} data-testid="cabinet-picker">
      <h2 className={styles.title}>{t('office.cabinet_tool.title')}</h2>
      <p className={styles.hint}>{t('office.cabinet_tool.hint')}</p>
      {load.kind === 'loading' ? (
        <p className={styles.hint} role="status">
          {t('office.cabinet_tool.loading')}
        </p>
      ) : load.kind === 'failed' ? (
        <p className={styles.hint} role="alert">
          {t('office.cabinet_tool.failed')}{' '}
          <button type="button" className={`${styles.row} ${touch.hitArea}`} onClick={retry}>
            {t('office.cabinet_tool.retry')}
          </button>
        </p>
      ) : load.cabinets.length === 0 ? (
        <p className={styles.hint}>{t('office.cabinet_tool.empty')}</p>
      ) : (
        <ul className={styles.list}>
          {load.cabinets.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                className={`${styles.row} ${touch.hitArea}`}
                aria-pressed={chosen === c.id}
                data-testid="cabinet-picker-row"
                data-code={c.code}
                onClick={() => controller.setCabinetChoice(c)}
              >
                <span className={styles.code}>{c.code}</span>
                <span className={styles.name}>{c.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
