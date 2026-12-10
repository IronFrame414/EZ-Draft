'use client';
// EZD-1204 (04 Header card "N to review" pill: client comments; S18 Data shown "Comments with pin positions and
// replies"; Q-0781 "client pins and the Client comments list in the office" built from the text in the style of the
// nearest board; vault/build/assumptions/EZD-1204.md Settled "Where the contractor reads sheet comments", "The review
// pill"): the review list's Client comments line opens this list of the project's open client pins, newest first:
// "{render code} · pin {n}" or "Sheet {number} · pin {n}", client name and time, text, Resolve. A render row opens S08b
// at that render; a sheet row shows the sheet's page from that send with the pin drawn. It loads with the review list (lazy) and reads GET /api/projects/<id>/client-comments.
import { useCallback, useEffect, useState, type ReactElement } from 'react';
import { useT } from '../../lib/messages';
import type { OpenClientComment } from '../../server/sends/client-comments';
import { PenStrokes } from '../client/PenStrokes';
import styles from './ClientCommentsList.module.css';

type Load =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'ready'; comments: OpenClientComment[]; canResolve: boolean };

function timeOf(iso: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return '';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(at);
}

// `initial` (tests): the list as already read; it is still read again on open.
export function ClientCommentsList({
  url,
  onBack,
  fetchImpl = fetch,
  initial,
}: {
  url: string;
  onBack: () => void;
  fetchImpl?: typeof fetch;
  initial?: { comments: OpenClientComment[]; canResolve: boolean };
}): ReactElement {
  const t = useT();
  const [load, setLoad] = useState<Load>(initial ? { kind: 'ready', ...initial } : { kind: 'loading' });
  const [busy, setBusy] = useState<string | null>(null);

  const read = useCallback(() => {
    void fetchImpl(url, { cache: 'no-store', credentials: 'same-origin' })
      .then(async (res) => {
        if (res.status !== 200) throw new Error('client_comments_failed');
        const body = (await res.json()) as { comments: OpenClientComment[]; canResolve?: boolean };
        setLoad({ kind: 'ready', comments: body.comments, canResolve: body.canResolve === true });
      })
      .catch(() => setLoad({ kind: 'failed' }));
  }, [fetchImpl, url]);

  useEffect(() => read(), [read]);

  const resolve = async (id: string) => {
    setBusy(id);
    try {
      const res = await fetchImpl(url, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ commentId: id }),
      });
      if (res.status !== 200) throw new Error('client_comment_resolve_failed');
      const body = (await res.json()) as { comments: OpenClientComment[] };
      setLoad({ kind: 'ready', comments: body.comments, canResolve: true });
    } catch {
      setLoad({ kind: 'failed' });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className={styles.wrap} data-testid="client-comments-list" data-state={load.kind}>
      <div className={styles.head}>
        <button type="button" className={styles.back} onClick={onBack}>
          {t('office.review_list.client_comments.back')}
        </button>
        <span className={styles.title}>{t('office.review_list.client_comments.title')}</span>
      </div>
      {load.kind === 'loading' ? (
        <p className={styles.note} role="status">
          {t('office.review_list.loading')}
        </p>
      ) : load.kind === 'failed' ? (
        <p className={styles.note} role="alert">
          {t('office.review_list.client_comments.load_failed')}{' '}
          <button
            type="button"
            className={styles.link}
            onClick={() => {
              setLoad({ kind: 'loading' });
              read();
            }}
          >
            {t('office.review_list.retry')}
          </button>
        </p>
      ) : load.comments.length === 0 ? (
        <p className={styles.note}>{t('office.review_list.client_comments.empty')}</p>
      ) : (
        <ul className={styles.rows}>
          {load.comments.map((c) => {
            const where =
              c.renderId !== null
                ? t('office.review_list.client_comments.render_pin', {
                    code: c.renderCode ?? t('office.review_list.client_comments.rendering'),
                    n: c.n,
                  })
                : t('office.review_list.client_comments.sheet_pin', { number: c.sheet ?? '', n: c.n });
            return (
              <li key={c.id} className={styles.row} data-testid="client-comments-row">
                {c.href !== null ? (
                  <a className={styles.where} href={c.href}>
                    {where}
                  </a>
                ) : (
                  <span className={styles.where}>{where}</span>
                )}
                <span className={styles.byline}>
                  {t('office.review_list.client_comments.byline', {
                    name: c.clientName,
                    time: timeOf(c.createdAt),
                  })}
                </span>
                {c.text !== '' ? <span className={styles.text}>{c.text}</span> : null}
                {c.image !== null ? (
                  // A sheet pin: the sheet's page from that send with the pin drawn (a 900 s signed link).
                  <span className={styles.sheet} data-testid="client-comments-sheet">
                    {/* eslint-disable-next-line @next/next/no-img-element -- a short-lived signed Storage link */}
                    <img
                      className={styles.sheetImage}
                      src={c.image.src}
                      alt=""
                      width={c.image.width}
                      height={c.image.height}
                      loading="lazy"
                      decoding="async"
                    />
                    {c.strokes ? (
                      // EZD-1216 (AC-EZD-1216-1): the client's pen strokes on that page, in the client colour.
                      <PenStrokes
                        strokes={c.strokes}
                        color="var(--ez-amber)"
                        label={c.clientName}
                        testId="client-comments-strokes"
                      />
                    ) : null}
                    <span
                      className={styles.pin}
                      style={{ left: `${c.x * 100}%`, top: `${c.y * 100}%` }}
                      aria-hidden="true"
                    >
                      {c.n}
                    </span>
                  </span>
                ) : null}
                {load.canResolve ? (
                  <button
                    type="button"
                    className={styles.link}
                    disabled={busy !== null}
                    onClick={() => void resolve(c.id)}
                    data-testid="client-comments-resolve"
                  >
                    {t('office.review_list.client_comments.resolve')}
                  </button>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
