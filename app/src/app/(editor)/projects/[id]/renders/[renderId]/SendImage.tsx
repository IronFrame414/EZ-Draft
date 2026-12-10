'use client';
// EZD-1213 (S08b Controls "Send image (not in mockup) | Inspector | Emails the image to the client. | Send to client.
// Only for client-ready renders.", "Copy link (not in mockup) | Inspector, next to Send image | Copies a link to the
// image."; S08b Decision 7; AC-EZD-1213-1, -4; vault/build/assumptions/EZD-1213.md Settled "Recipient, permission,
// states", "Wording for Josh to confirm"). Shown only on a client-ready render and only with Send to client; both
// buttons are disabled offline and while one runs. Send image makes a link and emails it to the project's client (the
// sender gets a copy); Copy link makes a link and copies it, with no email. Each press is a new link. When the copy is
// refused the link is shown to select by hand.
import { useState, type ReactElement } from 'react';
import { Icon } from '../../../../../../components/icon/Icon';
import { useT } from '../../../../../../lib/messages';
import type { MessageKey } from '../../../../../../server/messages/catalog';
import { sendHref, sendImageShown } from './render-view';
import type { RenderView } from '../../../../../../server/renders/view';
import styles from './RenderView.module.css';

/** Writes text that is still being fetched. A ClipboardItem with a promise keeps the press's user activation across
 * the request (Safari refuses a write made after an await); without one, the text is written once it arrives. */
export type CopyText = (text: Promise<string>) => Promise<void>;

export const browserCopy: CopyText = async (text) => {
  if (typeof ClipboardItem !== 'undefined' && typeof navigator.clipboard?.write === 'function') {
    const blob = text.then((s) => new Blob([s], { type: 'text/plain' }));
    await navigator.clipboard.write([new ClipboardItem({ 'text/plain': blob })]);
    return;
  }
  await navigator.clipboard.writeText(await text);
};

type Made =
  | { ok: true; link: string; emailSent: boolean; recipientName: string | null }
  | { ok: false; key: MessageKey };

type Notice =
  | { kind: 'sent'; client: string }
  | { kind: 'message'; key: MessageKey; alert: boolean; link?: string };

export type SendImageProps = {
  projectId: string;
  renderId: string;
  /** The render's status as the screen holds it (Hide from client removes the buttons at once). */
  status: RenderView['status'];
  canSend: boolean;
  online: boolean;
  fetchImpl: typeof fetch;
  copy?: CopyText;
};

const FAIL_KEY: Record<string, MessageKey> = {
  no_client: 'office.render_view.send.no_client',
  render_not_client_ready: 'office.render_view.send.not_ready',
};

export function SendImage({
  projectId,
  renderId,
  status,
  canSend,
  online,
  fetchImpl,
  copy = browserCopy,
}: SendImageProps): ReactElement | null {
  const t = useT();
  const [busy, setBusy] = useState<'send' | 'copy' | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  if (!sendImageShown({ status, canSend })) return null;

  const make = async (email: boolean): Promise<Made> => {
    try {
      const res = await fetchImpl(sendHref(projectId, renderId), {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      if (res.status === 201) {
        const body = (await res.json()) as {
          link: string;
          emailSent: boolean;
          recipientName: string | null;
        };
        return {
          ok: true,
          link: body.link,
          emailSent: body.emailSent,
          recipientName: body.recipientName,
        };
      }
      const body = (await res.json().catch(() => null)) as { error?: { code?: string } } | null;
      return {
        ok: false,
        key: FAIL_KEY[body?.error?.code ?? ''] ?? 'office.render_view.send.failed',
      };
    } catch {
      return { ok: false, key: 'office.render_view.send.failed' };
    }
  };

  const sendImage = async () => {
    setBusy('send');
    setNotice(null);
    const r = await make(true);
    if (!r.ok) setNotice({ kind: 'message', key: r.key, alert: true });
    else if (r.emailSent && r.recipientName !== null)
      setNotice({ kind: 'sent', client: r.recipientName });
    else setNotice({ kind: 'message', key: 'office.render_view.send.email_failed', alert: true });
    setBusy(null);
  };

  const copyLink = async () => {
    setBusy('copy');
    setNotice(null);
    const made = make(false);
    const text = made.then((r) => {
      if (!r.ok) throw new Error('render_link_failed');
      return r.link;
    });
    const copied = copy(text).then(
      () => true,
      () => false,
    );
    const r = await made;
    if (!r.ok) setNotice({ kind: 'message', key: r.key, alert: true });
    else if (await copied)
      setNotice({ kind: 'message', key: 'office.render_view.send.copied', alert: false });
    else
      setNotice({
        kind: 'message',
        key: 'office.render_view.send.copy_failed',
        alert: true,
        link: r.link,
      });
    setBusy(null);
  };

  const locked = !online || busy !== null;
  return (
    <section className={styles.actions} data-testid="render-send">
      <div className={styles.actionRow}>
        <button
          type="button"
          className={styles.button}
          disabled={locked}
          onClick={() => void sendImage()}
          data-testid="render-send-image"
        >
          <Icon name="mail" size={16} />
          {busy === 'send'
            ? t('office.render_view.send.sending')
            : t('office.render_view.send.send_image')}
        </button>
        <button
          type="button"
          className={styles.button}
          disabled={locked}
          onClick={() => void copyLink()}
          data-testid="render-copy-link"
        >
          <Icon name="content_copy" size={16} />
          {t('office.render_view.send.copy_link')}
        </button>
      </div>
      {notice === null ? null : notice.kind === 'sent' ? (
        <p className={styles.sectionNote} role="status" data-testid="render-send-notice">
          {t('office.render_view.send.sent_to', { client: notice.client })}
        </p>
      ) : (
        <p
          className={notice.alert ? styles.error : styles.sectionNote}
          role={notice.alert ? 'alert' : 'status'}
          data-testid="render-send-notice"
        >
          {t(notice.key)}
        </p>
      )}
      {notice?.kind === 'message' && notice.link !== undefined ? (
        <input
          className={styles.sendLink}
          readOnly
          value={notice.link}
          aria-label={t('office.render_view.send.copy_link')}
          onFocus={(e) => e.currentTarget.select()}
          data-testid="render-send-link"
        />
      ) : null}
    </section>
  );
}
