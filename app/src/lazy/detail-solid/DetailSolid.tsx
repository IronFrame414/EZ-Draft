'use client';
// EZD-1405 (vault/build/assumptions/EZD-1405.md Settled "Detail bubbles": "A detail with an EZD-813 extrusion also
// shows its small orbit viewer read-only"; S10 Extrude to 3D "a simple 3D piece the crew can rotate"): the detail's 3D
// pieces in the field pack's read-only detail view. The scene is EZD-813's (editor/details/detail-solid.ts: the
// pieces, their edges, the three-quarter view, drag to orbit, drawn only on change); the field pack has no editor
// renderer to share, so the card draws on its own canvas. Loaded with three only when an opened detail has a piece
// (field-pack/plan/PlanViews.tsx), never with the page.
import { useEffect, useRef, useState, type ReactElement } from 'react';
import { WebGLRenderer } from 'three';
import { createSolidView, type SolidPiece } from '../../editor/details/detail-solid';
import { useT } from '../../lib/messages';
import styles from './DetailSolid.module.css';

/** What the card needs of a renderer. */
export type SolidRenderer = {
  setPixelRatio(ratio: number): void;
  setSize(width: number, height: number, updateStyle?: boolean): void;
  render(scene: object, camera: object): void;
  dispose(): void;
};

const webglRenderer = (canvas: HTMLCanvasElement): SolidRenderer => {
  const r = new WebGLRenderer({ canvas, antialias: true, alpha: true });
  return {
    setPixelRatio: (ratio) => r.setPixelRatio(ratio),
    setSize: (w, h, style) => r.setSize(w, h, style),
    render: (scene, camera) => r.render(scene as never, camera as never),
    dispose: () => r.dispose(),
  };
};

export function DetailSolid({
  pieces,
  // Tests give a renderer stand-in (jsdom has no WebGL); the app makes a WebGLRenderer on the canvas.
  createRenderer = webglRenderer,
}: {
  pieces: readonly SolidPiece[];
  createRenderer?: (canvas: HTMLCanvasElement) => SolidRenderer;
}): ReactElement | null {
  const t = useT();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  // The phone could not start a 3D drawing (no WebGL): the card is left out, the printed drawing stays.
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null) return;
    let renderer: SolidRenderer;
    try {
      renderer = createRenderer(canvas);
    } catch {
      queueMicrotask(() => setFailed(true));
      return;
    }
    const view = createSolidView();
    view.showPieces(pieces);
    let frame: number | null = null;
    const draw = () => {
      frame = null;
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (width === 0 || height === 0) return;
      renderer.setPixelRatio(Math.min(Math.max(1, window.devicePixelRatio || 1), 2));
      renderer.setSize(width, height, false);
      view.camera.aspect = width / height;
      view.camera.updateProjectionMatrix();
      renderer.render(view.scene, view.camera);
    };
    // Drawn only on change: one frame per orbit move or resize.
    const ask = () => {
      if (frame === null) frame = requestAnimationFrame(draw);
    };
    const stop = view.orbit(canvas, ask);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(ask);
    observer?.observe(canvas);
    ask();
    return () => {
      if (frame !== null) cancelAnimationFrame(frame);
      observer?.disconnect();
      stop();
      view.dispose();
      renderer.dispose();
    };
  }, [pieces, createRenderer]);

  if (failed) return null;
  return (
    <section className={styles.solid} aria-label={t('field.plan.solid_title')} data-testid="detail-solid">
      <h3 className={styles.solidTitle}>{t('field.plan.solid_title')}</h3>
      <canvas ref={canvasRef} className={styles.solidCanvas} data-testid="detail-solid-canvas" />
      <p className={styles.solidHint}>{t('field.plan.solid_hint')}</p>
    </section>
  );
}
