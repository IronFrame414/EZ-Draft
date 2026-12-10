'use client';
// EZD-1203 (AC-EZD-1203-1; S18 Layout "Render card: image with before/after slider"; S18 Render gallery swipe / dots
// "Switches between client-ready renders (one per room or angle)"; board S18Client; vault/build/assumptions/
// EZD-1203.md Settled rows "Which renders the gallery shows", "Image sizes and links", "Before/after slider", "Order,
// swipe and dots", "The AI label on client images"): the Design tab's render card. It reads GET /api/c/<token>/renders
// when the tab opens (the links live 900 s, so they are never baked into the page) and shows the send's client-ready
// renders in code order, one slide at a time: a swipe or a dot moves one slide; one slide has no dots; no render, no
// card. Each dot is the render's 400 px thumb. A slide from a site photo has the before/after slider; a slide from a camera view shows the render alone. Each
// slide carries the S08b label over the clean preview. The first slide loads at once and the others lazily. A link
// that has run out is fetched again when an image fails (only when the list is over 10 minutes old). Compare
// (EZD-1207) comes later. No library: the client entry stays within its budget.
// EZD-1204 (S18 Layout "Render card: image with before/after slider and comment pins; ... comment list below"): each
// slide carries its comment pins, and the current slide's comment list sits under the image (ClientComments.tsx).
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { useT } from '../../lib/messages';
import { BeforeAfter } from './BeforeAfter';
import { ClientImage } from './ClientImage';
import { CommentList, CommentPins, usePenOn } from './ClientComments';
import { renderCodeLabel, slideAfterSwipe, type ClientRenderView } from './client-page-model';
import styles from './RenderGallery.module.css';

const LINK_STALE_MS = 10 * 60_000;

type Load =
  { kind: 'loading' } | { kind: 'failed' } | { kind: 'done'; renders: ClientRenderView[] };

export async function fetchClientRenders(token: string): Promise<ClientRenderView[] | null> {
  try {
    const res = await fetch(`/api/c/${encodeURIComponent(token)}/renders`, {
      cache: 'no-store',
      credentials: 'omit',
    });
    if (res.status !== 200) return null;
    const body = (await res.json()) as { renders?: ClientRenderView[] } | null;
    return Array.isArray(body?.renders) ? body.renders : null;
  } catch {
    return null;
  }
}

/** The slide's alt text: its name, else its code ("K-01"), else the plain word for the card. */
function altOf(r: ClientRenderView, fallback: string): string {
  return r.name?.trim() || renderCodeLabel(r.code) || fallback;
}

// `initial` (tests): the card as already read; it is still read again on open.
export function RenderGallery({ token, initial }: { token: string; initial?: ClientRenderView[] }) {
  const t = useT();
  const [load, setLoad] = useState<Load>(
    initial ? { kind: 'done', renders: initial } : { kind: 'loading' },
  );
  const [index, setIndex] = useState(0);
  const readAt = useRef(0);
  const swipeFrom = useRef<number | null>(null);
  // EZD-1216: while the pen is on, a finger draws instead of swiping.
  const penOn = usePenOn();

  const reload = useCallback(() => {
    void fetchClientRenders(token).then((renders) => {
      readAt.current = Date.now();
      setLoad(renders === null ? { kind: 'failed' } : { kind: 'done', renders });
    });
  }, [token]);
  const onImageError = useCallback(() => {
    if (Date.now() - readAt.current > LINK_STALE_MS) reload();
  }, [reload]);

  useEffect(() => {
    reload();
  }, [reload]);

  // Before the first read there is nothing to show; a failed read shows its line with Try again, never a blank card.
  if (load.kind === 'loading') return null;
  if (load.kind === 'failed') {
    return (
      <section
        className={styles.card}
        aria-label={t('client.renders')}
        data-testid="client-renders"
      >
        <div role="alert" className={styles.failed}>
          <p className={styles.failedText}>{t('client.renders_failed')}</p>
          <button type="button" className={styles.retry} onClick={reload}>
            {t('client.try_again')}
          </button>
        </div>
      </section>
    );
  }
  const renders = load.renders;
  if (renders.length === 0) return null;
  const count = renders.length;
  const current = Math.min(index, count - 1);

  const onDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    swipeFrom.current = penOn ? null : e.clientX;
  };
  const onUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (swipeFrom.current === null) return;
    const dx = e.clientX - swipeFrom.current;
    swipeFrom.current = null;
    setIndex(slideAfterSwipe(current, dx, count));
  };

  return (
    <section className={styles.card} aria-label={t('client.renders')} data-testid="client-renders">
      <div
        className={styles.viewport}
        onPointerDown={onDown}
        onPointerUp={onUp}
        onPointerCancel={() => {
          swipeFrom.current = null;
        }}
      >
        <div className={styles.track} style={{ transform: `translateX(-${current * 100}%)` }}>
          {renders.map((r, i) => (
            <div
              key={r.id}
              className={styles.slide}
              role="group"
              aria-label={t('client.render_of', { n: i + 1, m: count })}
              aria-hidden={i !== current}
              inert={i !== current}
              data-testid="client-render-slide"
              data-render-id={r.id}
            >
              {r.before !== null ? (
                <BeforeAfter
                  before={r.before}
                  after={r.src}
                  alt={altOf(r, t('client.renders'))}
                  aboveFold={i === 0}
                  onImageError={onImageError}
                />
              ) : (
                <div className={styles.single}>
                  <ClientImage
                    previewSrc={r.src}
                    alt={altOf(r, t('client.renders'))}
                    width={1600}
                    height={1200}
                    aboveFold={i === 0}
                    onError={onImageError}
                  />
                </div>
              )}
              <span className={styles.aiLabel} data-testid="client-render-label">
                {t('client.render_label')}
              </span>
              <CommentPins target={{ renderId: r.id }} />
            </div>
          ))}
        </div>
      </div>
      <CommentList key={renders[current]!.id} target={{ renderId: renders[current]!.id }} />
      {count > 1 ? (
        <div className={styles.dots} data-testid="client-render-dots">
          {renders.map((r, i) => (
            <button
              key={r.id}
              type="button"
              className={styles.dot}
              aria-label={t('client.render_show', { n: i + 1 })}
              aria-current={i === current ? 'true' : undefined}
              onClick={() => setIndex(i)}
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- a 900 s signed Storage link to the 400 px thumb */}
              <img
                className={styles.dotThumb}
                src={r.thumb}
                alt=""
                width={40}
                height={30}
                loading="lazy"
                decoding="async"
                onError={onImageError}
              />
            </button>
          ))}
        </div>
      ) : null}
    </section>
  );
}
