'use client';
// EZD-1211 (S18 States "Approved: read-only; shows signer, date, approved options and still-open items; Approve
// hidden"; AC-EZD-1211-1; vault/build/assumptions/EZD-1211.md Settled "Approved state and confirmation"): the card an
// approved send shows in place of the Signature card, and the confirmation right after Approve (the same card with a
// thank-you line). The date is the approval's own, in the time zone the client approved in, so it reads the same on
// the server and on any device. Download selections PDF is EZD-1212.
import { Icon } from '../icon/Icon';
import { useT } from '../../lib/messages';
import { approvalLists, longDate, type ClientApproval } from './client-page-model';
import styles from './SignatureCard.module.css';

export function ApprovedCard({ approval, confirmation = false }: { approval: ClientApproval; confirmation?: boolean }) {
  const t = useT();
  const { chosen, open } = approvalLists(approval);
  return (
    <section className={styles.card} aria-labelledby="client-approved-title" data-testid="client-approved">
      <div className={styles.head}>
        <h2 className={styles.title} id="client-approved-title">
          {t('client.approved_title')}
        </h2>
        <p className={styles.verified}>
          <Icon name="check_circle" size={14} />
          {t('client.approved_by', {
            name: approval.printedName,
            date: longDate(approval.approvedAt, approval.timeZone),
          })}
        </p>
      </div>
      {confirmation ? (
        <p role="status" className={styles.thanks} data-testid="client-approved-thanks">
          {t('client.approved_thanks')}
        </p>
      ) : null}
      {chosen.length > 0 ? (
        <ul className={styles.approvedItems} aria-label={t('client.approved_items')}>
          {chosen.map((i) => (
            <li key={i.label} className={styles.approvedItem} data-testid="client-approved-item">
              <span className={styles.approvedLabel}>{i.label}</span>
              <span className={styles.approvedChoice}>{i.choice}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {open.length > 0 ? (
        <div className={styles.open} data-testid="client-approved-open">
          <p className={styles.openLine}>{t('client.still_open', { items: open.join(', ') })}</p>
        </div>
      ) : null}
    </section>
  );
}
