'use client';
// EZD-813 (S10 Extrude to 3D "a simple 3D piece the crew can rotate"; Q-0771 "extrude box and small 3D viewer";
// vault/build/assumptions/EZD-813.md Settled "The 3D viewer": "a small card under the inspector actions, a scene in the
// editor's shared renderer (no new WebGL context) ... Drag to orbit; drawn only on change"): the detail's 3D pieces.
// The scene (detail-solid.ts, three) loads with import() when the card first shows; each frame is drawn by the detail
// canvas's renderer into its offscreen target (detail-offscreen.ts) and put on this card's 2D canvas. A frame is drawn
// when the pieces change, the card resizes, the renderer arrives, or a drag turns the view; never on a timer.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { DetailData } from '@ezdraft/geometry';
import { useT } from '../../lib/messages';
import { detailOffscreen, subscribeDetailOffscreen, toImageRows } from './detail-offscreen';
import type { SolidView } from './detail-solid';
import styles from './DetailEditor.module.css';

export function DetailSolidView({ detail }: { detail: DetailData }) {
  const t = useT();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const viewRef = useRef<SolidView | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let gone = false;
    void import('./detail-solid')
      .then((m) => {
        if (gone) return;
        viewRef.current = m.createSolidView();
        setReady(true);
      })
      .catch(() => {
        /* the card stays blank */
      });
    return () => {
      gone = true;
      viewRef.current?.dispose();
      viewRef.current = null;
    };
  }, []);

  const paint = useCallback(() => {
    const view = viewRef.current;
    const canvas = canvasRef.current;
    const draw = detailOffscreen();
    if (view === null || canvas === null || draw === null) return;
    const ratio = Math.min(Math.max(1, window.devicePixelRatio || 1), 2);
    const width = Math.round(canvas.clientWidth * ratio);
    const height = Math.round(canvas.clientHeight * ratio);
    if (width === 0 || height === 0) return;
    view.camera.aspect = width / height;
    view.camera.updateProjectionMatrix();
    const read = draw(view.scene, view.camera, width, height);
    const ctx = canvas.getContext('2d');
    if (read === null || ctx === null) return;
    if (canvas.width !== read.width) canvas.width = read.width;
    if (canvas.height !== read.height) canvas.height = read.height;
    ctx.putImageData(new ImageData(toImageRows(read), read.width, read.height), 0, 0);
  }, []);

  useEffect(() => {
    if (!ready) return;
    viewRef.current?.show(detail);
    paint();
  }, [ready, detail, paint]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!ready || canvas === null || viewRef.current === null) return;
    const stop = viewRef.current.orbit(canvas, paint);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(paint);
    observer?.observe(canvas);
    const unsubscribe = subscribeDetailOffscreen(paint);
    return () => {
      stop();
      observer?.disconnect();
      unsubscribe();
    };
  }, [ready, paint]);

  return (
    <section className={styles.solidCard} aria-label={t('office.detail.solid_title')} data-testid="detail-solid">
      <span className={styles.sectionLabel}>{t('office.detail.solid_title')}</span>
      <canvas ref={canvasRef} className={styles.solidCanvas} data-testid="detail-solid-canvas" />
      <span className={styles.solidHint}>{t('office.detail.solid_hint')}</span>
    </section>
  );
}
