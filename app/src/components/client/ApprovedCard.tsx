'use client';
// EZD-1211 (S18 States "Approved: read-only; shows signer, date, approved options and still-open items; Approve
// hidden"; AC-EZD-1211-1; vault/build/assumptions/EZD-1211.md Settled "Approved state and confirmation"): the card an
// approved send shows in place of the Signature card, and the confirmation right after Approve (the same card with a
// thank-you line). The date is the approval's own, in the time zone the client approved in, so it reads the same on
// the server and on any device.
// EZD-1212 (S18 States "Approved: selections PDF available"; assumptions EZD-1212 Settled "Who downloads"): the card
// ends with Download selections PDF (also in the page menu). A press asks GET /api/c/[token]/selections-pdf for a
// signed link and opens it; while the job is still making the file it says so, and a failure says to try again.
import { useState } from 'react';
import { Icon } from '../icon/Icon';
import { useT } from '../../lib/messages';
import { approvalLists, longDate, type ClientApproval } from './client-page-model';
import pageStyles from './ClientPage.module.css';
import styles from './SignatureCard.module.css';

export type SelectionsPdfAnswer = 'opened' | 'preparing' | 'failed';

/** Asks for the approved send's PDF link and opens it. */
export async function openSelectionsPdf(
  token: string,
  deps: { fetch?: typeof fetch; open?: (url: string) => void } = {},
): Promise<SelectionsPdfAnswer> {
  try {
    const res = await (deps.fetch ?? fetch)(`/api/c/${encodeURIComponent(token)}/selections-pdf`, {
      cache: 'no-store',
    });
    if (!res.ok) return 'failed';
    const body = (await res.json()) as { status?: unknown; url?: unknown };
    if (body.status === 'preparing') return 'preparing';
    if (body.status !== 'ready' || typeof body.url !== 'string') return 'failed';
    (deps.open ?? ((url: string) => window.location.assign(url)))(body.url);
    return 'opened';
  } catch {
    return 'failed';
  }
}

/** Download selections PDF and the line it leaves when the file is not there. */
export function SelectionsPdfButton({
  token,
  className,
  role,
  deps,
}: {
  token: string;
  className?: string;
  /** EZD-2126: "menuitem" where the button sits in the page menu. */
  role?: 'menuitem';
  deps?: Parameters<typeof openSelectionsPdf>[1];
}) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<SelectionsPdfAnswer | null>(null);
  return (
    <>
      <button
        type="button"
        className={className ?? pageStyles.button}
        role={role}
        data-testid="client-selections-pdf"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          setNote(null);
          void openSelectionsPdf(token, deps).then((answer) => {
            setBusy(false);
            setNote(answer === 'opened' ? null : answer);
          });
        }}
      >
        <Icon name="download" size={16} />
        {t('client.download_pdf')}
      </button>
      {note !== null ? (
        <p role="status" className={styles.thanks} data-testid="client-selections-pdf-note">
          {t(note === 'preparing' ? 'client.pdf_preparing' : 'client.pdf_failed')}
        </p>
      ) : null}
    </>
  );
}

export function ApprovedCard({
  approval,
  confirmation = false,
  token,
}: {
  approval: ClientApproval;
  confirmation?: boolean;
  /** EZD-1212: the link's token, for Download selections PDF; absent: no button. */
  token?: string;
}) {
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
      {token !== undefined ? (
        <div className={pageStyles.pdfRow}>
          <SelectionsPdfButton token={token} />
        </div>
      ) : null}
    </section>
  );
}
