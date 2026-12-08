// EZD-1613 (S19 Layout "left panel group by Room / Trade"; S19 Validation "waste factor required per material"; S19
// States "offline"; board S19; vault/build/assumptions/EZD-1613.md Settled "Source picker", "States"): the Takeoff tab's
// left panel part: the source picker (the working copy, or a sent version's snapshot), the room rows, the trade boxes
// and the "{n} materials have no waste factor." warning with its Set in Defaults link.
import Link from 'next/link';
import type { ReactElement } from 'react';
import { useT } from '../../lib/messages';
import { missingWaste, qtyText, roomRows, tradeRows } from '../../lib/takeoff/takeoff-lines';
import { roomLabel, tradeLabel, type T } from './labels';
import { useTakeoffUi, type TakeoffPartProps } from './use-takeoff-screen';
import styles from './TakeoffScreen.module.css';

const LIVE = 'live';

export function TakeoffPanel(p: TakeoffPartProps): ReactElement {
  const t = useT() as T;
  const s = useTakeoffUi(p.ui);
  const lines = s.lines ?? [];
  const rooms = roomRows(lines);
  const trades = tradeRows(lines);
  const missing = missingWaste(lines);
  const snapshots = Array.isArray(s.snapshots) ? s.snapshots : [];
  const sourceValue = s.source.kind === 'live' ? LIVE : s.source.id;

  return (
    <div className={styles.panel} data-testid="takeoff-panel">
      <div>
        <label className={styles.label} htmlFor="takeoff-source">
          {t('office.takeoff.source')}
        </label>
        <select
          id="takeoff-source"
          className={styles.select}
          data-testid="takeoff-source"
          value={sourceValue}
          onChange={(e) => {
            const v = e.target.value;
            const row = snapshots.find((r) => r.id === v);
            p.ui.update({
              source:
                row === undefined
                  ? { kind: 'live' }
                  : { kind: 'version', id: row.id, label: row.label },
              lineId: null,
            });
          }}
        >
          <option value={LIVE}>{t('office.takeoff.source_live')}</option>
          {snapshots.map((r) => (
            <option key={r.id} value={r.id}>
              {r.label}
            </option>
          ))}
        </select>
        <p className={styles.note}>
          {s.snapshots === 'failed'
            ? t('office.takeoff.snapshots_offline')
            : s.source.kind === 'version'
              ? t('office.takeoff.showing', { label: s.source.label })
              : t('office.takeoff.snapshots_note')}
        </p>
      </div>

      <div>
        <div className={styles.label}>{t('office.takeoff.rooms')}</div>
        <button
          type="button"
          className={styles.rowButton}
          aria-pressed={s.room === undefined}
          onClick={() => p.ui.update({ room: undefined })}
        >
          {t('office.takeoff.all_rooms')}
          <span className={styles.count}>{lines.length}</span>
        </button>
        {rooms.map((r) => (
          <button
            key={r.id ?? '-'}
            type="button"
            className={styles.rowButton}
            data-testid="takeoff-room"
            aria-pressed={s.room === r.id}
            onClick={() => p.ui.update({ room: r.id })}
          >
            {roomLabel(r.name, t)}
            {r.sf === null ? null : (
              <span
                className={styles.muted}
              >{`${qtyText(r.sf, 'SF')} ${t('office.takeoff.unit.sf')}`}</span>
            )}
            <span className={styles.count}>{r.count}</span>
          </button>
        ))}
      </div>

      <div>
        <div className={styles.tradeRow}>
          <span className={styles.label}>{t('office.takeoff.trades')}</span>
          <button
            type="button"
            className={`${styles.linkButton} ${styles.count}`}
            onClick={() => p.ui.update({ hiddenTrades: new Set() })}
          >
            {t('office.takeoff.all_trades')}
          </button>
        </div>
        {trades.map((tr) => (
          <label key={tr.trade} className={styles.tradeRow}>
            <input
              type="checkbox"
              data-testid="takeoff-trade"
              checked={!s.hiddenTrades.has(tr.trade)}
              onChange={(e) => {
                const next = new Set(s.hiddenTrades);
                if (e.target.checked) next.delete(tr.trade);
                else next.add(tr.trade);
                p.ui.update({ hiddenTrades: next });
              }}
            />
            {tradeLabel(tr.trade, t)}
            <span className={styles.count}>{tr.count}</span>
          </label>
        ))}
      </div>

      {missing.length > 0 ? (
        <div className={styles.warning} role="status" data-testid="takeoff-no-waste">
          {t('office.takeoff.no_waste', { count: missing.length })}{' '}
          <Link href="/settings/defaults">{t('office.takeoff.set_in_defaults')}</Link>
        </div>
      ) : null}
    </div>
  );
}
