'use client';
// EZD-1108 (S08 Controls "Direct: Tap surface | Inspector, Step 2; tap in preview | Tap a surface in the preview, pick
// a catalog finish.", "Direct: Paint mask | Inspector, Step 2; paint in preview | Paint the area to change; brush size
// and erase."; AC-EZD-1108-1; vault/build/assumptions/EZD-1108.md Settled "Tap surface + catalog finish"): the layer
// over the preview's After image while Tap a surface or Paint a mask is the tool. Points are kept in the image's own
// pixels (`frame`: a site photo's size, a model image's size, or the preview's when there is no image), so they stay
// on the same spot whatever size the preview is drawn. A tap opens the catalog picker (EZD-401) for its finish;
// closing it with no finish removes the tap. The taps and the mask stay drawn under the other tools.
// EZD-2133 (a11y audit 2026-12-11 A16): the finish picker is the shared inline dialog: focus moves into it, Escape is
// its Cancel, and on close focus goes back to the layer that was tapped.
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent,
  type ReactElement,
} from 'react';
import { InlineDialog } from '../../a11y/InlineDialog';
import { CatalogPicker } from '../../components/catalog/CatalogPicker';
import type { ValueStore } from '../../editor/shared/value-store';
import { useT } from '../../lib/messages';
import { boxPxOf, photoPxAt } from './alignment';
import type { RenderSetupState } from './angle';
import {
  addStroke,
  addTap,
  directOf,
  removeTap,
  setTapFinish,
  type Frame,
  type FramePx,
  type MaskStroke,
} from './direct';
import type { ModelPick } from './model-pick';
import { useSetup } from './StepBar';
import styles from './RenderSetup.module.css';

/** A press that moves less than this (screen px) is a tap. */
const TAP_SLOP_PX = 8;
/** A stroke's next point is kept once the pointer has moved this far (frame px). */
const STROKE_STEP = 1;

let maskIds = 0;

export function DirectLayer({
  setup,
  frame,
  pickAt,
}: {
  setup: ValueStore<RenderSetupState>;
  /** The image's own size, or null to use the layer's own size (a model angle with no image). */
  frame: Frame | null;
  /** Model angles: what the 3D scene has under a tap (null for a photo, or before the scene is in). */
  pickAt?: ((at: FramePx, frame: Frame) => ModelPick | null) | null;
}): ReactElement | null {
  const t = useT();
  const state = useSetup(setup);
  const d = directOf(state);
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<Frame | null>(null);
  // With no image, the frame is the layer's size when first measured, kept so a later resize keeps earlier strokes.
  const [first, setFirst] = useState<Frame | null>(null);
  const [live, setLive] = useState<MaskStroke | null>(null);
  const press = useRef<{ x: number; y: number } | null>(null);
  const [maskId] = useState(() => `render-mask-${++maskIds}`);

  const measure = useCallback(() => {
    const el = box.current;
    if (el === null) return;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return;
    const next = { width: Math.round(r.width), height: Math.round(r.height) };
    setSize(next);
    setFirst((was) => was ?? next);
  }, []);
  const ref = useCallback(
    (el: HTMLDivElement | null) => {
      box.current = el;
      measure();
    },
    [measure],
  );
  useEffect(() => {
    const el = box.current;
    if (el === null || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [measure]);

  const f: Frame | null = frame ?? first;
  const active = d.tool === 'tap' || d.tool === 'mask';
  const picking = d.taps.findIndex((k) => k.finish === null);

  const where = (e: PointerEvent<HTMLElement>): { at: FramePx; scale: number } | null => {
    const el = box.current;
    if (el === null || f === null) return null;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return null;
    const scale = Math.min(r.width / f.width, r.height / f.height);
    const p = photoPxAt({ x: e.clientX, y: e.clientY }, r, f);
    return { at: [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10], scale };
  };

  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    if (!active || picking !== -1) return;
    const w = where(e);
    if (w === null) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    press.current = { x: e.clientX, y: e.clientY };
    if (d.tool === 'mask') {
      setLive({
        mode: d.brushMode,
        size: Math.round((d.brush / w.scale) * 10) / 10,
        points: [w.at],
      });
    }
  };
  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    if (live === null || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const w = where(e);
    if (w === null) return;
    const last = live.points[live.points.length - 1]!;
    if (Math.hypot(w.at[0] - last[0], w.at[1] - last[1]) < STROKE_STEP) return;
    setLive({ ...live, points: [...live.points, w.at] });
  };
  const onUp = (e: PointerEvent<HTMLDivElement>) => {
    const start = press.current;
    press.current = null;
    if (start === null || f === null) return;
    if (d.tool === 'mask') {
      const stroke = live;
      setLive(null);
      if (stroke !== null) setup.set(addStroke(setup.get(), f, stroke));
      return;
    }
    if (d.tool !== 'tap') return;
    if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > TAP_SLOP_PX) return;
    const w = where(e);
    if (w === null) return;
    const hit = pickAt?.(w.at, f) ?? null;
    setup.set(
      addTap(setup.get(), {
        at: w.at,
        frame: { width: f.width, height: f.height },
        objectId: hit?.objectId ?? null,
        surface: hit?.surface ?? null,
        point: hit?.point ?? null,
      }),
    );
  };

  const mask =
    d.mask !== null &&
    f !== null &&
    d.mask.frame.width === f.width &&
    d.mask.frame.height === f.height
      ? d.mask
      : null;
  const strokes: readonly MaskStroke[] = [
    ...(mask?.strokes ?? []),
    ...(live !== null ? [live] : []),
  ];
  const pickTap = picking === -1 ? null : d.taps[picking]!;
  const pickPos =
    pickTap !== null && size !== null ? boxPxOf(pickTap.at, size, pickTap.frame) : null;

  return (
    <div
      ref={ref}
      className={styles.directLayer}
      data-testid="render-direct-layer"
      data-tool={active ? d.tool : undefined}
      tabIndex={-1}
      aria-label={
        active
          ? t(
              d.tool === 'tap'
                ? 'office.render_setup.direct.tool.tap'
                : 'office.render_setup.direct.tool.mask',
            )
          : undefined
      }
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={() => {
        press.current = null;
        setLive(null);
      }}
    >
      {f !== null && strokes.length > 0 ? (
        <svg
          className={styles.maskSvg}
          viewBox={`0 0 ${f.width} ${f.height}`}
          preserveAspectRatio="xMidYMid meet"
          aria-hidden="true"
          data-testid="render-mask"
          data-strokes={strokes.length}
        >
          <defs>
            <mask
              id={maskId}
              maskUnits="userSpaceOnUse"
              x={0}
              y={0}
              width={f.width}
              height={f.height}
            >
              <rect x={0} y={0} width={f.width} height={f.height} fill="black" />
              {strokes.map((k, i) => (
                <polyline
                  key={i}
                  points={(k.points.length === 1 ? [k.points[0]!, k.points[0]!] : k.points)
                    .map((p) => p.join(','))
                    .join(' ')}
                  fill="none"
                  stroke={k.mode === 'paint' ? 'white' : 'black'}
                  strokeWidth={k.size}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ))}
            </mask>
          </defs>
          <rect
            x={0}
            y={0}
            width={f.width}
            height={f.height}
            className={styles.maskFill}
            mask={`url(#${maskId})`}
          />
        </svg>
      ) : null}
      {size !== null
        ? d.taps.map((k, i) => {
            const [x, y] = boxPxOf(k.at, size, k.frame);
            return (
              <span
                key={i}
                className={styles.tapMark}
                style={{ left: x, top: y }}
                data-testid="render-tap-mark"
                data-finished={k.finish !== null ? true : undefined}
                aria-hidden="true"
              >
                {i + 1}
              </span>
            );
          })
        : null}
      {pickTap !== null ? (
        <InlineDialog
          onClose={() => setup.set(removeTap(setup.get(), picking))}
          modal={false}
          returnTo={() => box.current}
          className={styles.finishPop}
          aria-label={t('office.render_setup.direct.pick_title', { n: picking + 1 })}
          data-testid="render-finish-picker"
          style={
            pickPos !== null && size !== null
              ? { top: Math.min(Math.max(8, pickPos[1] + 16), Math.max(8, size.height - 320)) }
              : undefined
          }
          onPointerDown={(e) => e.stopPropagation()}
          onPointerUp={(e) => e.stopPropagation()}
        >
          <div className={styles.finishPopHead}>
            <span>{t('office.render_setup.direct.pick_title', { n: picking + 1 })}</span>
            <button
              type="button"
              className={styles.small}
              data-testid="render-finish-cancel"
              onClick={() => setup.set(removeTap(setup.get(), picking))}
            >
              {t('common.cancel')}
            </button>
          </div>
          <div className={styles.finishPopBody}>
            <CatalogPicker
              onPick={(item) =>
                setup.set(
                  setTapFinish(setup.get(), picking, { catalogItemId: item.id, name: item.name }),
                )
              }
            />
          </div>
        </InlineDialog>
      ) : null}
    </div>
  );
}
