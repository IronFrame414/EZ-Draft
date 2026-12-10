'use client';
// EZD-1410 (S17 Photo pin "Plan canvas: Tap opens photo + note"; States "Error: ... sync failure with Retry";
// vault/build/assumptions/EZD-1410.md Settled "Photo pins layer", "Wording for Josh" "Photo not uploaded yet" with
// Retry): the sheet a tap on a photo pin opens, loaded on the first tap (LazyPart.tsx). A synced pin's photo is read
// through GET /api/projects/<id>/field-pins/<pin>/photo; a pin still queued on this phone shows its own photo and says
// it is not uploaded yet, with Retry (send now; a pin the office refused is put back in the queue first).
import { useEffect, useRef, useState, type ReactElement } from 'react';
import { Icon } from '../components/icon/Icon';
import { useT } from '../lib/messages';
import touch from '../styles/touch.module.css';
import type { PlanPin } from './photo-pins';
import styles from './PhotoPanel.module.css';

export function PhotoPinSheet({
  pin,
  projectId,
  onClose,
  onRetry,
}: {
  pin: PlanPin;
  projectId: string;
  onClose: () => void;
  // Sends this phone's queued pin now; null when there is no sender.
  onRetry: ((pin: PlanPin) => void) | null;
}): ReactElement {
  const t = useT();
  const src = pin.source;
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // This phone's photo is set on the image here, and its link let go when the sheet closes.
  const img = useRef<HTMLImageElement | null>(null);
  const blob = src.kind === 'local' ? src.photo : null;
  useEffect(() => {
    const el = img.current;
    if (blob === null || el === null || typeof URL.createObjectURL !== 'function') return;
    const local = URL.createObjectURL(blob);
    el.src = local;
    return () => URL.revokeObjectURL(local);
  }, [blob]);

  const url =
    src.kind === 'local'
      ? null
      : src.photo
        ? `/api/projects/${projectId}/field-pins/${src.pinId}/photo${attempt === 0 ? '' : `?try=${attempt}`}`
        : null;

  return (
    <div className={styles.sheet} role="dialog" aria-label={t('field.pack.photo.pin')} data-testid="photo-pin-sheet">
      <header className={styles.sheetHeader}>
        <h2 className={styles.sheetTitle}>{t('field.pack.photo.pin')}</h2>
        <button
          type="button"
          className={`${styles.sheetClose} ${touch.target}`}
          aria-label={t('common.close')}
          data-testid="photo-pin-close"
          onClick={onClose}
        >
          <Icon name="close" size={20} />
        </button>
      </header>
      {(url !== null || blob !== null) && !failed ? (
        // eslint-disable-next-line @next/next/no-img-element -- a short-lived signed Storage link, or this phone's photo
        <img
          ref={img}
          key={url ?? 'local'}
          className={styles.photo}
          {...(url === null ? {} : { src: url })}
          alt={t('field.pack.photo.photo_alt')}
          data-testid="photo-pin-photo"
          onError={() => setFailed(true)}
        />
      ) : null}
      {failed ? (
        <p className={styles.error} role="alert" data-testid="photo-pin-load-failed">
          {t('field.pack.photo.load_failed')}{' '}
          <button
            type="button"
            className={styles.retry}
            onClick={() => {
              setFailed(false);
              setAttempt((n) => n + 1);
            }}
          >
            {t('common.retry')}
          </button>
        </p>
      ) : null}
      {pin.note !== null ? (
        <p className={styles.noteText} data-testid="photo-pin-note">
          {pin.note}
        </p>
      ) : null}
      {src.kind === 'local' ? (
        <p className={styles.status} role="status" data-testid="photo-pin-not-uploaded">
          {t('field.pack.photo.not_uploaded')}
          {onRetry !== null ? (
            <>
              {' '}
              <button type="button" className={styles.retry} onClick={() => onRetry(pin)}>
                {t('common.retry')}
              </button>
            </>
          ) : null}
        </p>
      ) : null}
    </div>
  );
}
