'use client';
// EZD-1712 (AC-EZD-1712-1; Q-0237, Q-0790: built from the written spec in the style of the Settings boards;
// vault/build/assumptions/EZD-1712.md Settled "Over the plan", "Where it shows", wording rows): the seats meter on
// Settings > Billing and the Users + permissions header. "{used} of 5" office users, amber at 5 and over, the extra
// office users past the 5 included, with the dollar amount only for See company costs (13b R2), and the free field
// and crew users. The counts come from public.billing_seats on the server.
import { useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useT } from '../../../lib/messages';
import { PLAN, extraOfficeSeats, type SeatCounts } from '../../../lib/billing/plan';
import styles from './SeatsMeter.module.css';

export type SeatsMeterProps = {
  counts: SeatCounts;
  showCost: boolean;
};

export function SeatsMeter({ counts, showCost }: SeatsMeterProps) {
  const t = useT();
  const included = PLAN.includedOfficeUsers;
  const extra = extraOfficeSeats(counts.office);
  const full = counts.office >= included;
  const fill = Math.min(100, Math.round((counts.office / included) * 100));
  const label = t('office.billing.seats.title');
  return (
    <section
      className={styles.meter}
      data-testid="seats-meter"
      data-seats-full={full ? 'true' : 'false'}
      aria-label={label}
    >
      <div className={styles.head}>
        <span className={styles.label}>{label}</span>
        <span className={styles.value} data-testid="seats-meter-used">
          {t('office.billing.seats.used', { used: counts.office, included })}
        </span>
      </div>
      <div
        className={full ? `${styles.track} ${styles.full}` : styles.track}
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={included}
        aria-valuenow={Math.min(counts.office, included)}
      >
        <div className={styles.bar} style={{ width: `${fill}%` }} />
      </div>
      {extra > 0 ? (
        <p className={styles.extra} data-testid="seats-meter-extra">
          {showCost
            ? t('office.billing.seats.extra_cost', { n: extra, dollars: PLAN.extraOfficeUserDollars })
            : t('office.billing.seats.extra', { n: extra })}
        </p>
      ) : null}
      <p className={styles.field} data-testid="seats-meter-field">
        {t('office.billing.seats.field', { n: counts.field })}
      </p>
    </section>
  );
}

/**
 * On the Users page: after a member write (the panel's reload count changes) the server page is read again, so the
 * meter shows the new count without a page load. Rendered only beside a meter.
 */
export function SeatsRefresh({ reload }: { reload: number }) {
  const router = useRouter();
  const seen = useRef(reload);
  useEffect(() => {
    if (reload === seen.current) return;
    seen.current = reload;
    router.refresh();
  }, [reload, router]);
  return null;
}
