'use client';
// EZD-1203 (S18 Before/after slider "Drag left/right to reveal before (site photo) vs after (render). Labels "Before"
// and "After"."; board S18Client; 05-screens.md#Q-0630; vault/build/assumptions/EZD-1203.md Settled "Before/after
// slider"): a render from a site photo, with the photo on the left of the handle and the render on the right. The
// handle starts at the middle; dragging it (mouse, pen or touch) moves it, and the arrow keys move it 5% when it has
// focus. Only the handle drags, so a swipe on the picture still moves between renderings. No library (client entry).
import { useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { Icon } from '../icon/Icon';
import { useT } from '../../lib/messages';
import { SLIDER_START, sliderAt, sliderKey } from './client-page-model';
import { ClientImage } from './ClientImage';
import styles from './RenderGallery.module.css';

export type BeforeAfterProps = {
  /** Signed link of the site photo's display copy. */
  before: string;
  /** Signed link of the render's 1600 px preview. */
  after: string;
  alt: string;
  aboveFold?: boolean;
  onImageError?: () => void;
};

export function BeforeAfter({ before, after, alt, aboveFold = false, onImageError }: BeforeAfterProps) {
  const t = useT();
  const [pos, setPos] = useState(SLIDER_START);
  const box = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);

  const moveTo = (clientX: number) => {
    const r = box.current?.getBoundingClientRect();
    if (r) setPos(sliderAt(clientX, r.left, r.width));
  };
  const onDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    dragging.current = true;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    moveTo(e.clientX);
  };
  const onMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragging.current) return;
    e.stopPropagation();
    moveTo(e.clientX);
  };
  const onUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    dragging.current = false;
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const next = sliderKey(pos, e.key);
    if (next === null) return;
    e.preventDefault();
    e.stopPropagation();
    setPos(next);
  };

  return (
    <div ref={box} className={styles.compare} data-testid="client-before-after">
      <ClientImage
        previewSrc={after}
        alt={alt}
        width={1600}
        height={1200}
        aboveFold={aboveFold}
        onError={onImageError}
      />
      <div className={styles.beforeLayer} style={{ clipPath: `inset(0 ${100 - pos}% 0 0)` }} aria-hidden="true">
        {/* eslint-disable-next-line @next/next/no-img-element -- a 900 s signed Storage link to the photo's display copy */}
        <img
          className={styles.beforeImage}
          src={before}
          alt=""
          loading={aboveFold ? 'eager' : 'lazy'}
          decoding="async"
          onError={onImageError}
        />
      </div>
      <span className={`${styles.tag} ${styles.tagBefore}`}>{t('client.before')}</span>
      <span className={`${styles.tag} ${styles.tagAfter}`}>{t('client.after')}</span>
      <div className={styles.divider} style={{ left: `${pos}%` }} aria-hidden="true" />
      <div
        role="slider"
        tabIndex={0}
        aria-label={t('client.before_after')}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(pos)}
        aria-orientation="horizontal"
        className={styles.handle}
        style={{ left: `${pos}%` }}
        data-testid="client-slider"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onKeyDown={onKey}
      >
        <span className={styles.handleKnob} aria-hidden="true">
          <Icon name="compare_arrows" size={16} />
        </span>
      </div>
    </div>
  );
}
