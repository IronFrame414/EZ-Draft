'use client';

// EZD-3152 (decision "Spec Q3. Layout import": "a review step where the user confirms or corrects before it becomes
// the model"; 2.5D build spec "Starting a model" item 2: walls are "detected automatically and then confirmed";
// AC-EZD-3152-1..3): the review of a layout read from a plan image. The layout solved from the written dimensions
// (EZD-3151) is drawn over the image; each wall shows its length in feet and inches and whether it is written,
// computed or estimated; a list shows every unresolved item (a missing dimension or a conflict). The user can type a
// wall's length (it becomes written and the layout is solved again; a value that is not feet and inches is refused
// with the length message and nothing changes), delete or restore a wall or opening, and change an opening's kind.
// Each correction is saved per item through the review's save queue (review-saver.ts), so a reload shows the same
// corrections. Confirm (the header's button) is enabled only when nothing is unresolved. Loaded on demand by
// ImportReview.tsx, so its code is not in any first load.
// EZD-3154 (spec "Starting a model" item 2; AC-EZD-3154-1, -2): a layout read as drawn to scale is solved with its
// scale: a wall with no written dimension shows Measured, and a written length that differs from its measured one by
// more than the company's tolerance is listed under "Differs from the scale" with both values. The written one is
// used until the user picks Use measured (saved as the wall's fix { use: 'measured' }); the list does not block
// Confirm. The status bar's Source reads Drawn to scale.
import { formatLength, type SolvedSketchWall } from '@ezdraft/geometry';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { useT } from '../../lib/messages';
import {
  layoutConfirmBlocked,
  layoutSolveInput,
  readTypedLength,
  solveLayoutReview,
  type LayoutCorrection,
  type LayoutItem,
  type LayoutOpeningItem,
  type LayoutReviewData,
  type LayoutScale,
  type LayoutWallItem,
} from '../../lib/imports/layout-review';
import { SKETCH_OPENING_KINDS, type SketchOpeningKind } from '../../lib/sketch/sketch-read';
import type { MessageKey } from '../../server/messages/catalog';
import { StatusBar, StatusItem } from '../../components/shell/StatusBar';
import { createReviewSaver, patchSender, type ReviewSaver, type SavedChange } from './review-saver';
import type { ReviewControl } from './ImportReview';
import styles from './ImportReview.module.css';
import own from './LayoutReview.module.css';

const SOURCE_LABEL: Record<SolvedSketchWall['source'], MessageKey> = {
  written: 'office.review.layout_source_written',
  computed: 'office.review.layout_source_computed',
  estimated: 'office.review.layout_source_estimated',
  measured: 'office.review.layout_source_measured',
};

const KIND_LABEL: Record<SketchOpeningKind, MessageKey> = {
  door: 'office.review.layout_kind_door',
  window: 'office.review.layout_kind_window',
  cased_opening: 'office.review.layout_kind_cased_opening',
};

const SAVE_REFUSED: Record<number, MessageKey> = {
  403: 'error.not_authorized',
  404: 'error.import_not_found',
  409: 'error.import_closed',
};

/** A length as the review shows it: feet and inches to 1/16 in. */
export const layoutLengthText = (inches: number): string => formatLength(inches, 16);

type Corrections = Record<string, LayoutCorrection>;
type Pt = { x: number; y: number };

export function LayoutReview({
  projectId,
  jobId,
  layout,
  fetchImpl,
  onBlocked,
  onControl,
  readOnly = false,
}: {
  projectId: string;
  jobId: string;
  layout: LayoutReviewData;
  fetchImpl?: typeof fetch;
  /** Whether Confirm is blocked, each time it changes. */
  onBlocked?: (blocked: boolean) => void;
  /** The save queue's flush and dispose, for Confirm and Cancel (null when it goes). */
  onControl?: (control: ReviewControl | null) => void;
  readOnly?: boolean;
}): ReactElement {
  const t = useT();
  const items = layout.items;
  const [corrections, setCorrections] = useState<Corrections>(() => ({ ...layout.corrections }));
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [refused, setRefused] = useState<Record<string, MessageKey>>({});
  const [saveError, setSaveError] = useState<MessageKey | null>(null);

  const ref = useRef(corrections);
  useEffect(() => {
    ref.current = corrections;
  }, [corrections]);
  const saver = useRef<ReviewSaver | null>(null);
  useEffect(() => {
    const s = createReviewSaver({
      build: (ids) => ({
        mode: null,
        changes: ids.map(
          (id): SavedChange => ({
            item_id: id,
            decision: ref.current[id]?.deleted ? 'rejected' : null,
            fix: ref.current[id]?.fix ?? null,
          }),
        ),
      }),
      send: patchSender(projectId, jobId, fetchImpl ?? fetch),
      onSaved: () => setSaveError(null),
      onRetry: () => setSaveError('office.review.save_failed'),
      onRefused: (status) => setSaveError(SAVE_REFUSED[status] ?? 'error.invalid_input'),
    });
    saver.current = s;
    onControl?.({ flush: () => s.flush(), dispose: () => s.dispose() });
    const hide = () => s.flushNow();
    window.addEventListener('pagehide', hide);
    return () => {
      window.removeEventListener('pagehide', hide);
      s.flushNow();
      s.dispose();
      saver.current = null;
      onControl?.(null);
    };
  }, [projectId, jobId, fetchImpl, onControl]);

  const change = useCallback(
    (id: string, next: LayoutCorrection) => {
      if (readOnly) return;
      const c = { ...ref.current };
      if (!next.deleted && next.fix === null) delete c[id];
      else c[id] = next;
      ref.current = c;
      setCorrections(c);
      saver.current?.mark([id]);
    },
    [readOnly],
  );

  const scale = layout.scale ?? null;
  const result = useMemo(
    () => solveLayoutReview(items, corrections, scale),
    [items, corrections, scale],
  );
  const blocked = layoutConfirmBlocked(result);
  useEffect(() => {
    onBlocked?.(blocked);
  }, [blocked, onBlocked]);

  const walls = items.filter((i): i is LayoutWallItem => i.type === 'layout_wall');
  const openings = items.filter((i): i is LayoutOpeningItem => i.type === 'layout_opening');
  const wallNumber = new Map(walls.map((w) => [w.id, w.number] as const));
  const solvedWall = new Map(result.solved.walls.map((w) => [w.id, w] as const));
  const gone = (id: string) => corrections[id]?.deleted === true;
  const conflictWalls = new Set(
    result.unresolved.flatMap((u) => (u.kind === 'conflict' ? u.walls : [])),
  );

  const setLength = (wall: LayoutWallItem) => {
    if (readOnly) return;
    const typed = readTypedLength(drafts[wall.id] ?? '');
    if (!typed.ok) {
      setRefused((r) => ({ ...r, [wall.id]: typed.messageKey }));
      return;
    }
    setRefused((r) => {
      const next = { ...r };
      delete next[wall.id];
      return next;
    });
    setDrafts((d) => ({ ...d, [wall.id]: '' }));
    change(wall.id, { deleted: false, fix: typed.fix });
  };
  const setDeleted = (id: string, deleted: boolean) =>
    change(id, { deleted, fix: corrections[id]?.fix ?? null });
  const setKind = (o: LayoutOpeningItem, kind: SketchOpeningKind) =>
    change(o.id, { deleted: gone(o.id), fix: kind === o.kind ? null : { kind } });

  const wallName = (id: string) => t('office.review.layout_wall', { n: wallNumber.get(id) ?? 0 });
  const unresolvedText = (u: (typeof result.unresolved)[number]): string =>
    u.kind === 'missing_dimension'
      ? t('office.review.layout_missing', { wall: wallName(u.wall) })
      : t('office.review.layout_conflict', {
          walls: u.walls
            .map((w, i) =>
              t('office.review.layout_wall_written', { wall: wallName(w), text: u.dimensions[i] ?? '' }),
            )
            .join(', '),
        });

  // EZD-3155 (ticket state (2) "Missing dimensions"; AC-EZD-3155-3): the review opens with the count of walls that
  // need a length, each listed.
  const missingWalls = result.unresolved.flatMap((u) => (u.kind === 'missing_dimension' ? [u.wall] : []));

  return (
    <>
      <div className={styles.body} data-testid="layout-review" data-blocked={blocked ? 'true' : 'false'}>
        <aside className={styles.left} aria-label={t('office.review.left_panel')}>
          <div className={styles.leftHead}>
            <h1 className={styles.title}>{t('office.review.layout_title')}</h1>
            <p className={styles.summary}>
              {t(scale ? 'office.review.layout_summary_to_scale' : 'office.review.layout_summary')}
            </p>
            {missingWalls.length > 0 ? (
              <p
                className={own.missingLine}
                role="status"
                data-testid="layout-missing-line"
                data-count={missingWalls.length}
              >
                {t('office.review.layout_missing_count', {
                  count: missingWalls.length,
                  walls: missingWalls.map(wallName).join(', '),
                })}
              </p>
            ) : null}
          </div>
          <div className={styles.section} data-testid="layout-unresolved">
            <h2 className={styles.sectionTitle}>{t('office.review.layout_unresolved')}</h2>
            {result.unresolved.length === 0 ? (
              <p className={own.note} data-testid="layout-unresolved-none">
                {t('office.review.layout_unresolved_none')}
              </p>
            ) : (
              <ul className={own.unresolved}>
                {result.unresolved.map((u, i) => (
                  <li key={i} data-testid="layout-unresolved-item" data-kind={u.kind}>
                    {unresolvedText(u)}
                  </li>
                ))}
              </ul>
            )}
            {result.unplaced.map((text, i) => (
              <p key={i} className={own.note} data-testid="layout-unplaced">
                {t('office.review.layout_unplaced', { text })}
              </p>
            ))}
          </div>
          {result.mismatches.length > 0 ? (
            <div className={styles.section} data-testid="layout-mismatches">
              <h2 className={styles.sectionTitle}>{t('office.review.layout_mismatches')}</h2>
              <ul className={own.unresolved}>
                {result.mismatches.map((m) => (
                  <li key={m.wall} data-testid="layout-mismatch" data-wall={m.wall} data-use={m.use}>
                    <span data-testid="layout-mismatch-text">
                      {t('office.review.layout_mismatch', {
                        wall: wallName(m.wall),
                        written: m.text,
                        measured: layoutLengthText(m.measuredIn),
                      })}
                    </span>{' '}
                    <button
                      type="button"
                      className={own.button}
                      data-testid="layout-use-written"
                      aria-pressed={m.use === 'written'}
                      disabled={readOnly}
                      onClick={() => change(m.wall, { deleted: false, fix: null })}
                    >
                      {t('office.review.layout_use_written')}
                    </button>
                    <button
                      type="button"
                      className={own.button}
                      data-testid="layout-use-measured"
                      aria-pressed={m.use === 'measured'}
                      disabled={readOnly}
                      onClick={() => change(m.wall, { deleted: false, fix: { use: 'measured' } })}
                    >
                      {t('office.review.layout_use_measured')}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          <div className={styles.section}>
            <h2 className={styles.sectionTitle}>{t('office.review.layout_walls')}</h2>
            <ul className={styles.list}>
              {walls.map((w) => {
                const solved = solvedWall.get(w.id);
                const deleted = gone(w.id);
                const name = t('office.review.layout_wall', { n: w.number });
                return (
                  <li
                    key={w.id}
                    className={own.wallRow}
                    data-testid="layout-wall"
                    data-wall={w.id}
                    data-source={deleted ? 'deleted' : (solved?.source ?? '')}
                  >
                    <span className={own.wallName}>
                      <span className={deleted ? own.deleted : undefined}>{name}</span>
                      {solved && !deleted ? (
                        <>
                          <span className={own.length} data-testid="layout-wall-length">
                            {layoutLengthText(solved.lengthIn)}
                          </span>
                          <span
                            className={
                              solved.source === 'estimated'
                                ? `${own.source} ${own.sourceEstimated}`
                                : own.source
                            }
                            data-testid="layout-wall-source"
                          >
                            {t(SOURCE_LABEL[solved.source])}
                          </span>
                        </>
                      ) : null}
                    </span>
                    {deleted ? (
                      <button
                        type="button"
                        className={own.button}
                        data-testid="layout-wall-restore"
                        disabled={readOnly}
                        onClick={() => setDeleted(w.id, false)}
                      >
                        {t('office.review.layout_restore')}
                      </button>
                    ) : (
                      <>
                        <input
                          className={own.input}
                          data-testid="layout-length-input"
                          aria-label={t('office.review.layout_length_label', { wall: name })}
                          placeholder={t('office.review.layout_length_placeholder')}
                          value={drafts[w.id] ?? ''}
                          disabled={readOnly}
                          onChange={(e) => {
                            const v = e.target.value;
                            setDrafts((d) => ({ ...d, [w.id]: v }));
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              setLength(w);
                            }
                          }}
                        />
                        <button
                          type="button"
                          className={own.button}
                          data-testid="layout-set-length"
                          disabled={readOnly}
                          onClick={() => setLength(w)}
                        >
                          {t('office.review.layout_set_length')}
                        </button>
                        <button
                          type="button"
                          className={own.button}
                          data-testid="layout-wall-delete"
                          disabled={readOnly}
                          onClick={() => setDeleted(w.id, true)}
                        >
                          {t('office.review.layout_delete')}
                        </button>
                      </>
                    )}
                    {refused[w.id] ? (
                      <p className={own.refused} role="alert" data-testid="layout-refused">
                        {t(refused[w.id]!)}
                      </p>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </div>
          {openings.length > 0 ? (
            <div className={styles.section}>
              <h2 className={styles.sectionTitle}>{t('office.review.layout_openings')}</h2>
              <ul className={styles.list}>
                {openings.map((o) => {
                  const fix = corrections[o.id]?.fix;
                  const kind = fix && 'kind' in fix ? fix.kind : o.kind;
                  const wallGone = gone(o.wall) || !wallNumber.has(o.wall);
                  const deleted = gone(o.id) || wallGone;
                  const name = t('office.review.layout_opening', {
                    kind: t(KIND_LABEL[kind]),
                    n: o.number,
                    wall: wallName(o.wall),
                  });
                  return (
                    <li
                      key={o.id}
                      className={own.openingRow}
                      data-testid="layout-opening"
                      data-opening={o.id}
                      data-kind={kind}
                      data-deleted={deleted ? 'true' : 'false'}
                    >
                      <span className={`${own.wallName} ${deleted ? own.deleted : ''}`}>{name}</span>
                      {deleted ? (
                        gone(o.id) && !wallGone ? (
                          <button
                            type="button"
                            className={own.button}
                            data-testid="layout-opening-restore"
                            disabled={readOnly}
                            onClick={() => setDeleted(o.id, false)}
                          >
                            {t('office.review.layout_restore')}
                          </button>
                        ) : null
                      ) : (
                        <>
                          <select
                            className={own.select}
                            data-testid="layout-opening-kind"
                            aria-label={t('office.review.layout_kind_label', { opening: name })}
                            value={kind}
                            disabled={readOnly}
                            onChange={(e) => setKind(o, e.target.value as SketchOpeningKind)}
                          >
                            {SKETCH_OPENING_KINDS.map((k) => (
                              <option key={k} value={k}>
                                {t(KIND_LABEL[k])}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            className={own.button}
                            data-testid="layout-opening-delete"
                            disabled={readOnly}
                            onClick={() => setDeleted(o.id, true)}
                          >
                            {t('office.review.layout_delete')}
                          </button>
                        </>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}
          {saveError ? (
            <p className={styles.saveError} role="alert" data-testid="import-review-save-error">
              {t(saveError)}
            </p>
          ) : null}
        </aside>
        <section className={styles.canvasCard} aria-label={t('office.review.layout_canvas')}>
          <LayoutDrawing
            items={items}
            corrections={corrections}
            result={result}
            conflictWalls={conflictWalls}
            imageUrl={layout.imageUrl}
            scale={scale}
          />
        </section>
      </div>
      <StatusBar
        start={
          <>
            <StatusItem label="office.review.status_source">
              {t(scale ? 'office.review.layout_status_to_scale' : 'office.review.layout_status_source')}
            </StatusItem>
            <StatusItem label="office.review.layout_status_walls">
              {String(result.solved.walls.length)}
            </StatusItem>
            <StatusItem label="office.review.layout_status_unresolved">
              {String(result.unresolved.length)}
            </StatusItem>
          </>
        }
      />
    </>
  );
}

/** The solved layout drawn over the plan image, in the image's pixels. */
function LayoutDrawing({
  items,
  corrections,
  result,
  conflictWalls,
  imageUrl,
  scale,
}: {
  items: readonly LayoutItem[];
  corrections: Corrections;
  scale: LayoutScale | null;
  result: ReturnType<typeof solveLayoutReview>;
  conflictWalls: ReadonlySet<string>;
  imageUrl: string | null;
}): ReactElement {
  const t = useT();
  const [image, setImage] = useState<{ w: number; h: number } | null>(null);
  const [imageFailed, setImageFailed] = useState(false);
  useEffect(() => {
    if (imageUrl === null) return;
    let live = true;
    const img = new Image();
    img.onload = () => {
      if (live) setImage({ w: img.naturalWidth, h: img.naturalHeight });
    };
    img.onerror = () => {
      if (live) setImageFailed(true);
    };
    img.src = imageUrl;
    return () => {
      live = false;
    };
  }, [imageUrl]);

  // The solver puts the first wall's first corner at the origin and scales by inches-per-pixel with y up, so a solved
  // point goes back to the image by the same scale from that corner's pixel.
  const input = layoutSolveInput(items, corrections, scale);
  const first = input.walls[0];
  const origin: Pt =
    (first && input.corners.find((c) => c.id === first.from)) || ({ x: 0, y: 0 } as Pt);
  const ipp = result.solved.inchesPerPixel ?? 1;
  const toPx = (p: Pt): Pt => ({ x: origin.x + p.x / ipp, y: origin.y - p.y / ipp });

  const lines = result.solved.walls.map((w) => ({ w, a: toPx(w.from), b: toPx(w.to) }));
  const xs = lines.flatMap((l) => [l.a.x, l.b.x]);
  const ys = lines.flatMap((l) => [l.a.y, l.b.y]);
  if (image) xs.push(0, image.w);
  if (image) ys.push(0, image.h);
  const minX = xs.length ? Math.min(...xs) : 0;
  const maxX = xs.length ? Math.max(...xs) : 100;
  const minY = ys.length ? Math.min(...ys) : 0;
  const maxY = ys.length ? Math.max(...ys) : 100;
  const span = Math.max(maxX - minX, maxY - minY, 1);
  const pad = span * 0.06;
  const font = span / 36;
  const wallById = new Map(result.solved.walls.map((w) => [w.id, w] as const));

  return (
    <>
      <svg
        className={own.drawing}
        data-testid="layout-canvas"
        viewBox={`${minX - pad} ${minY - pad} ${maxX - minX + 2 * pad} ${maxY - minY + 2 * pad}`}
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label={t('office.review.layout_canvas')}
      >
        {image && imageUrl ? (
          <image href={imageUrl} x={0} y={0} width={image.w} height={image.h} opacity={0.55} />
        ) : null}
        {lines.map(({ w, a, b }) => {
          const cls = [
            own.wallLine,
            w.source === 'computed' ? own.wallComputed : '',
            w.source === 'estimated' ? own.wallEstimated : '',
            conflictWalls.has(w.id) ? own.wallConflict : '',
          ]
            .filter(Boolean)
            .join(' ');
          return (
            <g key={w.id} data-testid="layout-canvas-wall" data-wall={w.id} data-source={w.source}>
              <line className={cls} x1={a.x} y1={a.y} x2={b.x} y2={b.y} />
              <text
                className={own.wallLabel}
                x={(a.x + b.x) / 2}
                y={(a.y + b.y) / 2}
                fontSize={font}
                textAnchor="middle"
                dominantBaseline="middle"
              >
                {layoutLengthText(w.lengthIn)}
              </text>
            </g>
          );
        })}
        {result.solved.openings.map((o, i) => {
          const w = wallById.get(o.wall);
          if (!w || w.lengthIn <= 0) return null;
          const f = o.centerIn / w.lengthIn;
          const p = toPx({ x: w.from.x + (w.to.x - w.from.x) * f, y: w.from.y + (w.to.y - w.from.y) * f });
          const s = font * 0.7;
          return (
            <rect
              key={i}
              className={own.openingMark}
              data-testid="layout-canvas-opening"
              data-kind={o.kind}
              x={p.x - s / 2}
              y={p.y - s / 2}
              width={s}
              height={s}
            />
          );
        })}
      </svg>
      {imageUrl === null || imageFailed ? (
        <p className={own.noImage} data-testid="layout-no-image">
          {t('office.review.layout_no_image')}
        </p>
      ) : null}
    </>
  );
}

export default LayoutReview;
