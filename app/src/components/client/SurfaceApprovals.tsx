'use client';
// EZD-3135b (2.5D build spec "Selections and materials": the client's selection fills the slot, and "what the client
// approves matches what was modeled"; AC-EZD-3135b-1; vault/build/assumptions/EZD-3135b.md): the Design tab's Surfaces
// card. It reads its own list (GET /api/c/[token]/surfaces) after the page opens, so the page's first answer is
// unchanged. The send's frozen surfaces by room (surfacesByRoom), each with its part, the selection's name, the color
// swatch or the image, and Approve; an approved one shows "Approved {date}" in place of its button, the others stay
// open. Approve is disabled offline. Absent when the send froze no surface. No price reaches this card.
import { useCallback, useEffect, useState } from 'react';
import { useT } from '../../lib/messages';
import {
  longDate,
  surfacesByRoom,
  toClientSurfaces,
  type ClientSurface,
} from './client-page-model';
import styles from './SurfaceApprovals.module.css';

type Load = { kind: 'loading' } | { kind: 'failed' } | { kind: 'done'; surfaces: ClientSurface[] };

const keyOf = (s: Pick<ClientSurface, 'objectId' | 'slotKey'>) => `${s.objectId.toLowerCase()}|${s.slotKey}`;

export async function fetchClientSurfaces(token: string): Promise<ClientSurface[] | null> {
  try {
    const res = await fetch(`/api/c/${encodeURIComponent(token)}/surfaces`, {
      cache: 'no-store',
      credentials: 'omit',
    });
    if (res.status !== 200) return null;
    const body = (await res.json()) as { surfaces?: unknown } | null;
    return Array.isArray(body?.surfaces) ? toClientSurfaces(body.surfaces) : null;
  } catch {
    return null;
  }
}

/** POST /api/c/[token]/surfaces: the approval time, or null when it failed. */
export async function postSurfaceApproval(
  token: string,
  surface: Pick<ClientSurface, 'objectId' | 'slotKey'>,
): Promise<string | null> {
  try {
    const res = await fetch(`/api/c/${encodeURIComponent(token)}/surfaces`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ objectId: surface.objectId, slotKey: surface.slotKey }),
      cache: 'no-store',
      credentials: 'omit',
    });
    if (res.status !== 200) return null;
    const body = (await res.json()) as { approval?: { approvedAt?: unknown } } | null;
    return typeof body?.approval?.approvedAt === 'string' ? body.approval.approvedAt : null;
  } catch {
    return null;
  }
}

// `initial` (tests): the card as already read; it is still read again on open.
export function SurfaceApprovals({
  token,
  online = true,
  initial,
}: {
  token: string;
  online?: boolean;
  initial?: ClientSurface[];
}) {
  const t = useT();
  const [load, setLoad] = useState<Load>(initial ? { kind: 'done', surfaces: initial } : { kind: 'loading' });
  const [sending, setSending] = useState<string | null>(null);
  const [failedKey, setFailedKey] = useState<string | null>(null);

  const reload = useCallback(() => {
    void fetchClientSurfaces(token).then((surfaces) =>
      setLoad(surfaces === null ? { kind: 'failed' } : { kind: 'done', surfaces }),
    );
  }, [token]);
  useEffect(() => {
    reload();
  }, [reload]);

  const approve = async (surface: ClientSurface) => {
    const key = keyOf(surface);
    if (sending !== null) return;
    setSending(key);
    setFailedKey(null);
    const at = await postSurfaceApproval(token, surface);
    setSending(null);
    if (at === null) {
      setFailedKey(key);
      return;
    }
    setLoad((l) =>
      l.kind === 'done'
        ? { kind: 'done', surfaces: l.surfaces.map((s) => (keyOf(s) === key ? { ...s, approvedAt: at } : s)) }
        : l,
    );
  };

  if (load.kind === 'loading') return null;
  if (load.kind === 'failed') {
    return (
      <section className={styles.card} aria-label={t('client.surfaces')} data-testid="client-surfaces">
        <div role="alert" className={styles.failed}>
          <p className={styles.failedText}>{t('client.surfaces_failed')}</p>
          <button type="button" className={styles.retry} onClick={reload}>
            {t('client.try_again')}
          </button>
        </div>
      </section>
    );
  }
  if (load.surfaces.length === 0) return null;
  return (
    <section className={styles.card} aria-labelledby="client-surfaces-title" data-testid="client-surfaces">
      <div className={styles.cardHead}>
        <h2 className={styles.cardTitle} id="client-surfaces-title">
          {t('client.surfaces')}
        </h2>
        <p className={styles.cardNote}>{t('client.surfaces_note')}</p>
      </div>
      {surfacesByRoom(load.surfaces).map((group) => (
        <div key={group.room ?? ''} className={styles.room} data-testid="client-surface-room">
          <h3 className={styles.roomName}>{group.room ?? t('client.surfaces_no_room')}</h3>
          <ul className={styles.rows}>
            {group.surfaces.map((s) => {
              const key = keyOf(s);
              return (
                <li
                  key={key}
                  className={styles.row}
                  data-testid="client-surface"
                  data-object-id={s.objectId}
                  data-slot={s.slotKey}
                >
                  {s.swatch !== null ? (
                    <span className={styles.swatch} style={{ background: s.swatch }} aria-hidden="true" />
                  ) : s.thumb !== null ? (
                    // eslint-disable-next-line @next/next/no-img-element -- a short-lived signed link to the image
                    <img className={styles.thumb} src={s.thumb} alt={s.name} width={40} height={40} decoding="async" />
                  ) : (
                    <span className={styles.swatch} aria-hidden="true" />
                  )}
                  <span className={styles.text}>
                    <span className={styles.label}>{s.label}</span>
                    <span className={styles.name} data-testid="client-surface-name">
                      {s.name}
                    </span>
                  </span>
                  {s.approvedAt !== null ? (
                    <span className={styles.approved} data-testid="client-surface-approved">
                      {t('client.surface_approved', { date: longDate(s.approvedAt) })}
                    </span>
                  ) : (
                    <button
                      type="button"
                      className={styles.approve}
                      data-testid="client-surface-approve"
                      aria-label={t('client.surface_approve_label', { label: s.label, name: s.name })}
                      disabled={!online || sending !== null}
                      onClick={() => void approve(s)}
                    >
                      {t(sending === key ? 'client.surface_approving' : 'client.surface_approve')}
                    </button>
                  )}
                  {failedKey === key ? (
                    <p role="alert" className={styles.error} data-testid="client-surface-error">
                      {t('client.surface_approve_failed')}
                    </p>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </section>
  );
}
