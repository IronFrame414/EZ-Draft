'use client';
// EZD-1203 (AC-EZD-1203-1; S18 Layout "Render card: image with before/after slider"; S18 Render gallery swipe / dots
// "Switches between client-ready renders (one per room or angle)"; board S18Client; vault/build/assumptions/
// EZD-1203.md Settled rows "Which renders the gallery shows", "Image sizes and links", "Before/after slider", "Order,
// swipe and dots", "The AI label on client images"): the Design tab's render card. It reads GET /api/c/<token>/renders
// when the tab opens (the links live 900 s, so they are never baked into the page) and shows the send's client-ready
// renders in code order, one slide at a time: a swipe or a dot moves one slide; one slide has no dots; no render, no
// card. Each dot is the render's 400 px thumb. A slide from a site photo has the before/after slider; a slide from a camera view shows the render alone. Each
// slide carries the S08b label over the clean preview. The first slide loads at once and the others lazily. A link
// that has run out is fetched again when an image fails (only when the list is over 10 minutes old). Compare is
// EZD-1207's (below). No library: the client entry stays within its budget.
// EZD-1207 (S18 Option card "Render switches to that option's client-ready render; if none, shows the option thumbnail
// with 'No rendering for this option'"; S18 Compare; AC-EZD-1207-1; vault/build/assumptions/EZD-1207.md Settled rows
// "Swaps to that option's render", "Compare"): the option renders of a sent group stand as one slide per angle showing
// the chosen option's render (before a choice option A's, or the first option with one); a saved choice moves the
// card to its group's first slide. Compare opens the side-by-side sheet (CompareSheet.tsx).
// EZD-1204 (S18 Layout "Render card: image with before/after slider and comment pins; ... comment list below"): each
// slide carries its comment pins, and the current slide's comment list sits under the image (ClientComments.tsx).
// EZD-3146 (2.5D build spec "Image rules"): a slide whose render is out of date (the model was edited after it was
// requested) shows "Out of date" over the image.
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { Icon } from '../icon/Icon';
import { useT } from '../../lib/messages';
import { BeforeAfter } from './BeforeAfter';
import { ClientImage } from './ClientImage';
import { CommentList, CommentPins, usePenOn } from './ClientComments';
import { CompareSheet } from './CompareSheet';
import type { OptionFocus } from './OptionCards';
import {
  compareGroup,
  firstSlideOf,
  gallerySlides,
  renderCodeLabel,
  slideAfterSwipe,
  type ClientOption,
  type ClientOptionGroup,
  type ClientRenderView,
  type GallerySlide,
  type OptionChoices,
} from './client-page-model';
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

/** A dot's 400 px picture: the slide's render thumb, else the option's snapshot thumb. */
function dotThumb(sl: GallerySlide): string | undefined {
  if (sl.render !== null) return sl.render.thumb;
  return sl.kind === 'option' ? (sl.option.thumb ?? undefined) : undefined;
}

/** Settled "Swaps to that option's render": no render for the option here, so its 400 px snapshot and the line. */
function OptionSnapshot({ option }: { option: ClientOption | null }) {
  const t = useT();
  return (
    <div className={styles.snapshot} data-testid="client-option-snapshot">
      {option?.thumb ? (
        // eslint-disable-next-line @next/next/no-img-element -- a short-lived signed link to the 400 px snapshot
        <img
          className={styles.snapshotImg}
          src={option.thumb}
          alt={t('client.option_picture', { label: option.label, name: option.name })}
          width={400}
          height={300}
          decoding="async"
        />
      ) : null}
      <p className={styles.snapshotNote}>{t('client.option_no_render')}</p>
    </div>
  );
}

/** The slide's alt text: its name, else its code ("K-01"), else the plain word for the card. */
function altOf(r: ClientRenderView, fallback: string): string {
  return r.name?.trim() || renderCodeLabel(r.code) || fallback;
}

const NO_GROUPS: readonly ClientOptionGroup[] = [];
const NO_CHOICES: OptionChoices = {};

// `initial` (tests): the card as already read; it is still read again on open.
export function RenderGallery({
  token,
  initial,
  groups = NO_GROUPS,
  choices = NO_CHOICES,
  focus = null,
  locked = false,
  onChoose,
}: {
  token: string;
  initial?: ClientRenderView[];
  groups?: readonly ClientOptionGroup[];
  choices?: OptionChoices;
  focus?: OptionFocus;
  locked?: boolean;
  onChoose?: (group: ClientOptionGroup, option: ClientOption) => void;
}) {
  const t = useT();
  const [load, setLoad] = useState<Load>(
    initial ? { kind: 'done', renders: initial } : { kind: 'loading' },
  );
  const [index, setIndex] = useState(0);
  const [seenFocus, setSeenFocus] = useState<OptionFocus>(focus);
  const [comparing, setComparing] = useState(false);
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
  const slides = gallerySlides(renders, groups, choices);
  // A saved choice moves the card to its group's first slide (adjusted while rendering, not in an effect).
  if (focus !== seenFocus) {
    setSeenFocus(focus);
    const at = focus === null ? -1 : firstSlideOf(slides, focus.groupId);
    if (at >= 0) setIndex(at);
  }
  if (slides.length === 0) return null;
  const count = slides.length;
  const current = Math.min(index, count - 1);
  const shown = slides[current]!;
  const toCompare = compareGroup(groups, shown);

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
          {slides.map((sl, i) => {
            const r = sl.render;
            return (
            <div
              key={sl.key}
              className={styles.slide}
              role="group"
              aria-label={t('client.render_of', { n: i + 1, m: count })}
              aria-hidden={i !== current}
              inert={i !== current}
              data-testid="client-render-slide"
              data-render-id={r?.id}
              data-option={sl.kind === 'option' ? sl.option.label : undefined}
            >
              {r === null ? (
                <OptionSnapshot option={sl.kind === 'option' ? sl.option : null} />
              ) : r.before !== null ? (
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
              {r === null ? null : (
                <span className={styles.aiLabel} data-testid="client-render-label">
                  {t('client.render_label')}
                </span>
              )}
              {r?.outOfDate ? (
                <span className={styles.outOfDate} data-testid="client-render-out-of-date">
                  {t('client.render_out_of_date')}
                </span>
              ) : null}
              {r === null ? null : <CommentPins target={{ renderId: r.id }} />}
            </div>
            );
          })}
        </div>
      </div>
      {shown.render === null ? null : (
        <CommentList key={shown.render.id} target={{ renderId: shown.render.id }} />
      )}
      {toCompare === null ? null : (
        <div className={styles.compareRow}>
          <button
            type="button"
            className={styles.compareButton}
            onClick={() => setComparing(true)}
            data-testid="client-compare"
          >
            <Icon name="compare_arrows" size={18} />
            {t('client.compare')}
          </button>
        </div>
      )}
      {comparing && toCompare !== null ? (
        <CompareSheet
          renders={renders}
          group={toCompare}
          current={shown}
          chosen={choices[toCompare.groupId] ?? toCompare.chosen}
          locked={locked}
          onClose={() => setComparing(false)}
          onChoose={(o) => {
            setComparing(false);
            onChoose?.(toCompare, o);
          }}
        />
      ) : null}
      {count > 1 ? (
        <div className={styles.dots} data-testid="client-render-dots">
          {slides.map((sl, i) => (
            <button
              key={sl.key}
              type="button"
              className={styles.dot}
              aria-label={t('client.render_show', { n: i + 1 })}
              aria-current={i === current ? 'true' : undefined}
              onClick={() => setIndex(i)}
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- a 900 s signed Storage link to the 400 px thumb */}
              <img
                className={styles.dotThumb}
                src={dotThumb(sl)}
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
