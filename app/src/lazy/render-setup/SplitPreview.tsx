'use client';
// EZD-1107 (S08 Layout "preview area with before/after split ...; labels ('Before · site photo', 'After · style
// preview', 'For illustration; drawings govern')"; S08 Controls "Split handle | Preview | Drag left/right to compare
// Before (site photo or existing) and After (style preview). | Before side hidden when source is a model view with no
// photo.", "Align to model"; S08 Validation "A site-photo render keeps the photo's angle", "Site-photo renders hold
// exact placement only when aligned to the model; unaligned photo + text renders are approximate"; phase-11 EZD-1107
// "before Generate the After side is the shaded 3D model from the chosen angle with the preset's light color, or the
// tinted photo; no AI call and no cost"; AC-EZD-1107-1, -2; vault/build/assumptions/EZD-1107.md). The preview once an
// angle is chosen. Everything here is drawn in the browser from images already on the page: no request is made.
// EZD-1108: the After side carries Step 2's tap and paint layer (DirectLayer.tsx), and the inputs shown for the browser
// test are the whole setup's (inputs.ts).
import {
  useCallback,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactElement,
} from 'react';
import type { ValueStore } from '../../editor/shared/value-store';
import { useT } from '../../lib/messages';
import type { AlignRoom } from './align-room';
import {
  ALIGN_CORNERS,
  alignmentFor,
  alignmentOf,
  boxPxOf,
  photoPxAt,
  projectPoint,
  solveCamera,
  startHandles,
  type AlignCorner,
  type ImageSize,
  type Px,
} from './alignment';
import { shortDay, type Angle, type RenderSetupState } from './angle';
import { previewTint } from './preview-tint';
import type { SetupData } from './setup-data';
import { DirectLayer } from './DirectLayer';
import type { Frame, FramePx } from './direct';
import { setupInputs } from './inputs';
import { ndcOf, type PickModel } from './model-pick';
import type { ViewCamera } from '../scene-3d/saved-views';
import styles from './RenderSetup.module.css';

/** The split's start, and a key press's step, as a share of the width. */
export const SPLIT_START = 0.5;
export const SPLIT_STEP = 0.05;
/** The overlay's wall lines, in inches (the 3D scene's default wall height). */
const OVERLAY_WALL_IN = 96;

export const clampSplit = (v: number) => Math.min(1, Math.max(0, v));

function Tint({ style }: { style: string | null | undefined }): ReactElement {
  const tint = previewTint(style);
  return (
    <div
      className={styles.tint}
      data-testid="render-tint"
      data-preset={style ?? 'Daylight'}
      style={{ background: tint.color, opacity: tint.opacity, mixBlendMode: tint.blend }}
    />
  );
}

function AfterLabel(): ReactElement {
  const t = useT();
  return (
    <span className={styles.afterLabel} data-testid="render-after-label">
      <span className={styles.afterDot} aria-hidden="true" />
      {t('office.render_setup.preview.after')}
    </span>
  );
}

/** Model view, Current 3D camera or a saved view: no photo, so the After side alone (S08 "Before side hidden"). */
function ModelPreview({
  angle,
  setup,
  data,
  pickModel,
}: {
  angle: Exclude<Angle, { kind: 'photo' }>;
  setup: ValueStore<RenderSetupState>;
  data: SetupData;
  pickModel: PickModel | null;
}): ReactElement {
  const t = useT();
  const state = useSyncExternalStore(setup.subscribe, setup.get, setup.get);
  const d = useSyncExternalStore(data.subscribe, data.get, data.get);
  const view = angle.kind === 'view' ? d.views.list.find((v) => v.id === angle.cameraViewId) : undefined;
  const image = angle.kind === 'view' ? (view?.thumbUrl ?? null) : (angle.still ?? null);
  const [frame, setFrame] = useState<Frame | null>(null);
  // EZD-1108: Tap surface picks the model object under the tap from the angle's own camera.
  const camera: ViewCamera | null = angle.kind === 'camera' ? angle.camera : (view ?? null);
  const pickAt =
    pickModel !== null && camera !== null
      ? (at: FramePx, f: Frame) => pickModel(camera, ndcOf(at, f), f.width / f.height)
      : null;
  return (
    <div
      className={styles.preview}
      data-testid="render-preview"
      data-inputs={JSON.stringify(setupInputs(state))}
    >
      <div className={styles.after} data-testid="render-after">
        {image ? (
          <img
            src={image}
            alt=""
            className={styles.layer}
            onLoad={(e) => {
              const img = e.currentTarget;
              if (img.naturalWidth > 0) setFrame({ width: img.naturalWidth, height: img.naturalHeight });
            }}
          />
        ) : null}
        <Tint style={state.style} />
      </div>
      {image === null || frame !== null ? (
        <DirectLayer key={image ?? 'none'} setup={setup} frame={frame} pickAt={pickAt} />
      ) : null}
      <AfterLabel />
      <span className={styles.disclaimer}>{t('office.render_setup.preview.disclaimer')}</span>
    </div>
  );
}

type Draft = { photo: Px[]; moved: boolean[] };

/** The outline of the room seen from the camera the handles give now; the handles' own quadrilateral until it solves. */
function overlayLines(
  room: AlignRoom,
  photo: readonly Px[],
  image: ImageSize,
  box: { width: number; height: number },
): string[] {
  const corners: AlignCorner[] = room.corners.map((model, i) => ({ model, photo: photo[i]! }));
  const camera = solveCamera(corners, image);
  const toBox = (p: Px) => boxPxOf(p, box, image);
  const path = (pts: (Px | null)[]) =>
    pts.some((p) => p === null) ? null : pts.map((p) => toBox(p!).join(',')).join(' ');
  if (camera === null) return [path([...photo, photo[0]!])!];
  const lines: (string | null)[] = [];
  const seen = room.outline.map((p) => projectPoint(camera, image, p));
  lines.push(path([...seen, seen[0]!]));
  for (const c of room.corners) {
    lines.push(
      path([projectPoint(camera, image, c), projectPoint(camera, image, [c[0], c[1], c[2] + OVERLAY_WALL_IN])]),
    );
  }
  return lines.filter((l): l is string => l !== null);
}

/** A site photo: Before (the photo) and After (the tinted photo) with the split handle, and Align to model. */
function PhotoPreview({
  angle,
  setup,
  data,
  room,
}: {
  angle: Extract<Angle, { kind: 'photo' }>;
  setup: ValueStore<RenderSetupState>;
  data: SetupData;
  room: AlignRoom | null;
}): ReactElement {
  const t = useT();
  const state = useSyncExternalStore(setup.subscribe, setup.get, setup.get);
  const aligned = alignmentFor(state);
  const [split, setSplit] = useState(SPLIT_START);
  const [image, setImage] = useState<ImageSize | null>(null);
  const [aligning, setAligning] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [box, setBox] = useState<{ width: number; height: number } | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const dragging = useRef<number | null>(null);

  const measure = useCallback(() => {
    const el = stage.current;
    if (el === null) return null;
    const r = el.getBoundingClientRect();
    setBox({ width: r.width, height: r.height });
    return r;
  }, []);

  const splitAt = (e: PointerEvent<HTMLElement>) => {
    const r = stage.current?.getBoundingClientRect();
    if (!r || r.width <= 0) return;
    setSplit(clampSplit((e.clientX - r.left) / r.width));
  };
  const onSplitKey = (e: KeyboardEvent<HTMLElement>) => {
    const step = e.key === 'ArrowLeft' ? -SPLIT_STEP : e.key === 'ArrowRight' ? SPLIT_STEP : 0;
    if (e.key === 'Home') setSplit(0);
    else if (e.key === 'End') setSplit(1);
    else if (step !== 0) setSplit((v) => clampSplit(v + step));
    else return;
    e.preventDefault();
  };

  const startAlign = () => {
    if (image === null || room === null) return;
    measure();
    setDraft(
      aligned !== null && aligned.image.width === image.width && aligned.image.height === image.height
        ? { photo: aligned.corners.map((k) => k.photo), moved: aligned.corners.map(() => true) }
        : { photo: startHandles(image), moved: new Array<boolean>(ALIGN_CORNERS).fill(false) },
    );
    setAligning(true);
  };

  // The four pairs are stored on the setup (and so on the render's inputs) once each corner has been dragged.
  const commit = (next: Draft) => {
    if (image === null || room === null || !next.moved.every(Boolean)) return;
    const corners = room.corners.map((model, i) => ({ model, photo: next.photo[i]! }));
    setup.set({ ...setup.get(), alignment: alignmentOf(angle.sitePhotoId, image, corners) });
  };

  const handleAt = (i: number, e: PointerEvent<HTMLElement>): Draft | null => {
    const r = stage.current?.getBoundingClientRect();
    if (!r || image === null || draft === null) return null;
    const photo = [...draft.photo];
    photo[i] = photoPxAt({ x: e.clientX, y: e.clientY }, r, image);
    const moved = [...draft.moved];
    moved[i] = true;
    return { photo, moved };
  };

  const shown = aligning && draft !== null && image !== null && box !== null && room !== null;
  const clip: CSSProperties = { clipPath: `inset(0 0 0 ${(split * 100).toFixed(2)}%)` };
  // The render inputs this setup gives Generate now (EZD-1109), shown for the browser test (AC-EZD-1107-2).
  return (
    <div
      className={styles.preview}
      data-testid="render-preview"
      data-inputs={JSON.stringify(setupInputs(state))}
    >
      {angle.displayUrl ? (
        <div
          ref={stage}
          className={styles.stage}
          data-testid="render-split"
          data-aligning={aligning ? true : undefined}
        >
          <img
            src={angle.displayUrl}
            alt={angle.name}
            className={styles.layer}
            data-testid="render-before"
            onLoad={(e) => {
              const img = e.currentTarget;
              setImage({ width: img.naturalWidth, height: img.naturalHeight });
              measure();
            }}
            onError={() => void data.refreshPhoto(angle.sitePhotoId)}
          />
          {aligning ? null : (
            <>
              <div className={styles.after} style={clip} data-testid="render-after">
                <img src={angle.displayUrl} alt="" className={styles.layer} />
                <Tint style={state.style} />
              </div>
              {image !== null ? <DirectLayer setup={setup} frame={image} /> : null}
              <div
                className={styles.splitLine}
                style={{ left: `${split * 100}%` }}
                role="slider"
                tabIndex={0}
                aria-label={t('office.render_setup.preview.split')}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(split * 100)}
                data-testid="render-split-handle"
                onKeyDown={onSplitKey}
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  splitAt(e);
                }}
                onPointerMove={(e) => {
                  if (e.currentTarget.hasPointerCapture(e.pointerId)) splitAt(e);
                }}
              >
                <span className={styles.splitKnob} aria-hidden="true">
                  ◀▶
                </span>
              </div>
            </>
          )}
          {shown ? (
            <>
              <svg
                className={styles.overlay}
                width={box.width}
                height={box.height}
                aria-hidden="true"
                data-testid="render-align-overlay"
              >
                {overlayLines(room, draft.photo, image, box).map((points, i) => (
                  <polyline key={i} points={points} />
                ))}
              </svg>
              {draft.photo.map((p, i) => {
                const [x, y] = boxPxOf(p, box, image);
                return (
                  <button
                    key={i}
                    type="button"
                    className={styles.alignHandle}
                    style={{ left: x, top: y }}
                    aria-label={t('office.render_setup.align.corner', { n: i + 1 })}
                    data-testid="render-align-handle"
                    data-corner={i}
                    data-moved={draft.moved[i] ? true : undefined}
                    onPointerDown={(e) => {
                      e.currentTarget.setPointerCapture(e.pointerId);
                      dragging.current = i;
                    }}
                    onPointerMove={(e) => {
                      if (dragging.current !== i) return;
                      const next = handleAt(i, e);
                      if (next) setDraft(next);
                    }}
                    onPointerUp={(e) => {
                      if (dragging.current !== i) return;
                      dragging.current = null;
                      const next = handleAt(i, e);
                      if (next === null) return;
                      setDraft(next);
                      commit(next);
                    }}
                  >
                    {i + 1}
                  </button>
                );
              })}
            </>
          ) : null}
        </div>
      ) : (
        <p className={styles.prompt}>{t('office.render_setup.preview.processing')}</p>
      )}
      <span className={styles.previewLabel} data-testid="render-before-label">
        {t('office.render_setup.preview.before_photo', { date: shortDay(angle.createdAt) })}
      </span>
      {aligning ? null : <AfterLabel />}
      <div className={styles.alignBar}>
        {room !== null && image !== null ? (
          <button
            type="button"
            className={styles.small}
            aria-pressed={aligning}
            data-testid="render-align"
            onClick={() => (aligning ? setAligning(false) : startAlign())}
          >
            {t('office.render_setup.align.button')}
          </button>
        ) : null}
        {aligning ? (
          <span className={styles.alignNote} data-testid="render-align-hint">
            {t('office.render_setup.align.hint')}
          </span>
        ) : (
          <span className={styles.alignNote} data-testid="render-align-state">
            {t(aligned === null ? 'office.render_setup.align.none' : 'office.render_setup.align.done')}
          </span>
        )}
        {aligned !== null ? (
          <button
            type="button"
            className={styles.small}
            data-testid="render-align-clear"
            onClick={() => {
              setup.set({ ...setup.get(), alignment: null });
              setDraft(null);
              setAligning(false);
            }}
          >
            {t('office.render_setup.align.clear')}
          </button>
        ) : null}
      </div>
      <span className={styles.disclaimer}>{t('office.render_setup.preview.disclaimer')}</span>
    </div>
  );
}

export function SplitPreview({
  angle,
  setup,
  data,
  room,
  pickModel = null,
}: {
  angle: Angle;
  setup: ValueStore<RenderSetupState>;
  data: SetupData;
  room: AlignRoom | null;
  /** EZD-1108: the 3D scene's pick for Tap surface on a model angle (null until the scene is in). */
  pickModel?: PickModel | null;
}): ReactElement {
  if (angle.kind === 'photo')
    return <PhotoPreview key={angle.sitePhotoId} angle={angle} setup={setup} data={data} room={room} />;
  return <ModelPreview angle={angle} setup={setup} data={data} pickModel={pickModel} />;
}
