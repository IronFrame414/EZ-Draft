'use client';
// EZD-1111 (S08b Layout "Standard editor shell header only ... No tool rail, no left panel, no status bar. Main area:
// large render card with overlays: view mode segment (top left), zoom and tools bar (top right), 'AI rendering · For
// illustration; drawings govern' label, caption (render code, name, pixel size). Filmstrip under the render: thumbnails
// of renders in the project plus New render. Inspector (right): title, code, version and tier, status pill; metadata;
// Selections"; S08b Controls Render / Before / Split / Model segment, Split slider handle, Zoom out / Zoom in, Zoom %,
// Scroll / pinch / drag, Full screen, Filmstrip thumbnail, New render, Status pill, Metadata rows, Selections block;
// S08b States Loading, Render running, Render failed, Offline, Permission-denied, No site photo; S08b Decisions 1-3, 5;
// phase-11 EZD-1111 "filmstrip with New render (thumbnails only, off-screen tiles loaded lazily); the 1600 px preview
// shows first and the full file loads only above 100% zoom or on Download"; AC-EZD-1111-1, -2; board S08bRenderView;
// vault/build/assumptions/EZD-1111.md). The Render view of one render at /projects/[id]/renders/[renderId].
// EZD-1112: comment pins (Add comment pin in the tools bar, the pins and popover over the image, the inspector's
// Comments block; Comments.tsx). Mark area / Fix / Regenerate (EZD-1113), Approve / Mark client-ready (EZD-1114), Download
// (EZD-1116) and Send image (EZD-1213) are their tickets' and are not drawn here.
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { Icon } from '../../../../../../components/icon/Icon';
import { EditorHeader } from '../../../../../../components/shell/EditorHeader';
import { HeaderCard } from '../../../../../../components/shell/HeaderCard';
import { Wordmark } from '../../../../../../components/shell/Wordmark';
import { EDITOR_VIEWS, type EditorView } from '../../../../../../components/shell/editor-views';
import { useT } from '../../../../../../lib/messages';
import { useOnline } from '../../../../../../lib/network/online';
import type { MessageKey } from '../../../../../../server/messages/catalog';
import type { RenderView } from '../../../../../../server/renders/view';
import type { SelectionRow } from '../../../../../../lib/renders/selections';
import { CommentsSection, PinLayer, type ImageBox } from './Comments';
import {
  formatCode,
  isFinished,
  modeEnabled,
  needsFull,
  panToPin,
  pinAt,
  VIEW_MODES,
  ZOOM_FIT,
  zoomIn,
  zoomOut,
  type ViewMode,
} from './render-view';
import styles from './RenderView.module.css';

export type RenderViewScreenProps = {
  view: RenderView;
  project: { name: string; clientName: string | null } | null;
  /** The render's tier switch: edit the code and name, Retry. */
  canEdit: boolean;
  /** Any Run <tier> renders switch: the New render tile. */
  canRender: boolean;
  /** Test seam: the browser's fetch. */
  fetchImpl?: typeof fetch;
};

const MODE_KEY: Record<ViewMode, MessageKey> = {
  render: 'office.render_view.mode.render',
  before: 'office.render_view.mode.before',
  split: 'office.render_view.mode.split',
  model: 'office.render_view.mode.model',
};

const TIER_KEY: Record<RenderView['tier'], MessageKey> = {
  fast: 'office.render_view.tier.fast',
  standard: 'office.render_view.tier.standard',
  photoreal: 'office.render_view.tier.photoreal',
};

const SELECTION_KEY: Record<SelectionRow, MessageKey> = {
  countertop_edge: 'office.render_view.selections.countertop_edge',
  cabinet_finish: 'office.render_view.selections.cabinet_finish',
  hardware: 'office.render_view.selections.hardware',
  grout: 'office.render_view.selections.grout',
};

/** The pill's look: review (amber), good (green), bad (red), muted, running (cobalt). */
function tone(status: RenderView['status']): 'review' | 'good' | 'bad' | 'muted' | 'running' {
  if (status === 'needs_review') return 'review';
  if (status === 'approved' || status === 'client_ready') return 'good';
  if (status === 'failed' || status === 'rejected') return 'bad';
  if (status === 'pending' || status === 'running') return 'running';
  return 'muted';
}

const editorHref = (projectId: string, v: EditorView): string => {
  const base = `/projects/${encodeURIComponent(projectId)}`;
  return v === 'sheets' || v === 'render' ? `${base}?view=${v}` : base;
};

export function RenderViewScreen({
  view,
  project,
  canEdit,
  canRender,
  fetchImpl = (...a) => fetch(...a),
}: RenderViewScreenProps): ReactElement {
  const t = useT();
  const online = useOnline();
  const [mode, setMode] = useState<ViewMode>('render');
  const [zoom, setZoom] = useState(ZOOM_FIT);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [full, setFull] = useState<
    { state: 'idle' } | { state: 'loading' } | { state: 'ready'; url: string } | { state: 'failed' }
  >({ state: 'idle' });
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [split, setSplit] = useState(50);
  const [label, setLabel] = useState({ code: view.code, name: view.name });
  const [editing, setEditing] = useState(false);
  const [retry, setRetry] = useState<'idle' | 'busy' | 'failed'>('idle');
  const [comments, setComments] = useState(view.comments);
  const [activePin, setActivePin] = useState<string | null>(null);
  const [pinning, setPinning] = useState(false);
  const [draft, setDraft] = useState<{ x: number; y: number } | null>(null);
  const [box, setBox] = useState<ImageBox | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const areaRef = useRef<HTMLDivElement>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const drag = useRef<{ x: number; y: number; px: number; py: number } | null>(null);

  const projectId = view.projectId;
  const base = `/api/projects/${encodeURIComponent(projectId)}/renders/${encodeURIComponent(view.id)}`;

  // The full file, only once the zoom goes above 100% (phase-11 EZD-1111; AC-EZD-1111-2).
  // Asked once per page; a failed ask is not repeated on every zoom step.
  const wantFull = needsFull(zoom) && view.hasFull && online;
  const askedFull = useRef(false);
  useEffect(() => {
    if (!wantFull || askedFull.current) return;
    askedFull.current = true;
    setFull({ state: 'loading' });
    fetchImpl(`${base}?file=full`, { cache: 'no-store', credentials: 'same-origin' })
      .then(async (res) => {
        if (res.status !== 200) throw new Error('render_full_failed');
        const { url } = (await res.json()) as { url: string };
        setFull({ state: 'ready', url });
      })
      .catch(() => setFull({ state: 'failed' }));
  }, [wantFull, base, fetchImpl]);

  // Back to the fitted image: the pan resets.
  const zoomTo = useCallback((z: number) => {
    setZoom(z);
    if (z <= ZOOM_FIT) setPan({ x: 0, y: 0 });
  }, []);

  // Scroll zooms by a step (a passive listener could not keep the page from scrolling).
  useEffect(() => {
    const area = areaRef.current;
    if (area === null) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      setZoom((z) => {
        const next = e.deltaY < 0 ? zoomIn(z) : zoomOut(z);
        if (next <= ZOOM_FIT) setPan({ x: 0, y: 0 });
        return next;
      });
    };
    area.addEventListener('wheel', onWheel, { passive: false });
    return () => area.removeEventListener('wheel', onWheel);
  }, []);

  // EZD-1112: the image's layout box, for the pin layer (kept as the card or the image resizes).
  const measure = useCallback(() => {
    const img = imageRef.current;
    setBox(
      img === null || img.offsetWidth === 0
        ? null
        : { left: img.offsetLeft, top: img.offsetTop, width: img.offsetWidth, height: img.offsetHeight },
    );
  }, []);
  useLayoutEffect(() => {
    measure();
    const area = areaRef.current;
    if (area === null || typeof ResizeObserver === 'undefined') return;
    const o = new ResizeObserver(measure);
    o.observe(area);
    return () => o.disconnect();
  }, [measure, mode]);

  // Esc leaves Add comment pin and drops an unsaved pin.
  useEffect(() => {
    if (!pinning && draft === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setPinning(false);
      setDraft(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pinning, draft]);

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (zoom <= ZOOM_FIT || mode === 'split' || pinning) return;
    drag.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (d === null) return;
    setPan({ x: d.px + e.clientX - d.x, y: d.py + e.clientY - d.y });
  };
  const onPointerUp = () => {
    drag.current = null;
  };

  const fullScreen = () => {
    const card = cardRef.current;
    if (card === null) return;
    if (document.fullscreenElement) void document.exitFullscreen?.();
    else void card.requestFullscreen?.();
  };

  const finished = isFinished(view.status);
  const renderSrc = full.state === 'ready' ? full.url : view.previewUrl;
  const shown =
    mode === 'before' ? view.beforeUrl : mode === 'model' ? view.modelUrl : renderSrc;
  const code = formatCode(label.code);
  const transform = `translate(${pan.x}px, ${pan.y}px) scale(${zoom / 100})`;
  const commentsUrl = `${base}/comments`;
  const canPin = finished && online && renderSrc !== null;
  const showPins = finished && mode === 'render' && renderSrc !== null && box !== null;

  // Add comment pin: the next click on the image drops the pin (S08b Controls).
  const onImageClick = (e: ReactMouseEvent<HTMLImageElement>) => {
    if (!pinning || mode !== 'render') {
      setActivePin(null);
      return;
    }
    const at = pinAt(e.currentTarget.getBoundingClientRect(), e.clientX, e.clientY);
    if (at === null) return;
    setPinning(false);
    setActivePin(null);
    setDraft(at);
  };

  // A comment list item: highlight its pin and bring it into view.
  const goToPin = (c: { id: string; x: number; y: number }) => {
    setMode('render');
    setActivePin(c.id);
    if (box !== null) setPan(panToPin(box, zoom, c));
    cardRef.current?.scrollIntoView?.({ block: 'nearest' });
  };

  const retryRender = async () => {
    setRetry('busy');
    try {
      const res = await fetchImpl(`${base}/retry`, { method: 'POST', credentials: 'same-origin' });
      if (res.status !== 202) throw new Error('render_retry_failed');
      window.location.reload();
    } catch {
      setRetry('failed');
    }
  };

  const header =
    project === null ? (
      <HeaderCard>
        <Wordmark href="/" />
      </HeaderCard>
    ) : (
      <EditorHeader
        projectsHref="/"
        projectName={project.name}
        subtitle={[project.clientName]}
        activeView="render"
        views={EDITOR_VIEWS}
        activeHref={editorHref(projectId, 'render')}
        onViewChange={(v) => window.location.assign(editorHref(projectId, v))}
      />
    );

  return (
    <div className={styles.screen} data-testid="render-view">
      <div className={styles.header}>{header}</div>
      <main className={styles.main}>
        <div className={styles.left}>
          <div className={styles.card} ref={cardRef} data-testid="render-card">
            <div
              className={styles.area}
              ref={areaRef}
              data-zoomed={zoom > ZOOM_FIT ? '' : undefined}
              data-pinning={pinning ? '' : undefined}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
            >
              {!finished ? (
                <div className={styles.placeholder} role="status" data-testid="render-view-state">
                  {view.status === 'failed' ? (
                    <>
                      <span>{t('office.render_view.failed')}</span>
                      {canEdit ? (
                        <button
                          type="button"
                          className={styles.button}
                          disabled={!online || retry === 'busy'}
                          onClick={() => void retryRender()}
                          data-testid="render-view-retry"
                        >
                          {t('office.render_view.retry')}
                        </button>
                      ) : null}
                      {retry === 'failed' ? (
                        <span role="alert">{t('office.render_view.retry_failed')}</span>
                      ) : null}
                    </>
                  ) : (
                    <span>{t('office.render_view.running')}</span>
                  )}
                </div>
              ) : mode === 'split' && view.beforeUrl !== null ? (
                <div className={styles.split} data-testid="render-split">
                  <img className={styles.image} src={renderSrc ?? undefined} alt="" draggable={false} />
                  <img
                    className={styles.image}
                    src={view.beforeUrl}
                    alt=""
                    draggable={false}
                    style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }}
                    data-testid="render-split-before"
                  />
                  <span className={styles.splitLine} style={{ left: `${split}%` }} aria-hidden="true" />
                  <input
                    className={styles.splitRange}
                    type="range"
                    min={0}
                    max={100}
                    value={split}
                    onChange={(e) => setSplit(Number(e.target.value))}
                    aria-label={t('office.render_view.split_handle')}
                    data-testid="render-split-handle"
                  />
                </div>
              ) : shown === null ? (
                <div className={styles.placeholder} role="status">
                  <span>{t('office.render_view.no_image')}</span>
                </div>
              ) : (
                <img
                  ref={imageRef}
                  className={styles.image}
                  src={shown}
                  alt={view.name ?? ''}
                  draggable={false}
                  style={{ transform }}
                  data-testid="render-image"
                  data-mode={mode}
                  onClick={onImageClick}
                  onLoad={(e) => {
                    measure();
                    if (mode === 'render' && full.state === 'ready') {
                      const img = e.currentTarget;
                      setSize({ w: img.naturalWidth, h: img.naturalHeight });
                    }
                  }}
                />
              )}
              {showPins ? (
                <PinLayer
                  box={box}
                  transform={transform}
                  zoom={zoom}
                  comments={comments}
                  activeId={activePin}
                  onSelect={setActivePin}
                  draft={draft}
                  draftN={comments.length + 1}
                  online={online}
                  commentsUrl={commentsUrl}
                  fetchImpl={fetchImpl}
                  onSaved={(next, id) => {
                    setComments(next);
                    setDraft(null);
                    setActivePin(id);
                  }}
                  onCancel={() => setDraft(null)}
                />
              ) : null}
              {pinning ? (
                <span className={styles.pinHint} role="status" data-testid="render-pin-hint">
                  {t('office.render_view.pin_hint')}
                </span>
              ) : null}
              {full.state === 'loading' ? (
                <span className={styles.loadingFull} role="status" data-testid="render-loading-full">
                  {t('office.render_view.loading_full')}
                </span>
              ) : full.state === 'failed' && needsFull(zoom) ? (
                <span className={styles.loadingFull} role="alert">
                  {t('office.render_view.full_failed')}
                </span>
              ) : null}
            </div>

            <div
              className={styles.segment}
              role="radiogroup"
              aria-label={t('office.render_view.mode.label')}
              data-testid="render-modes"
            >
              {VIEW_MODES.map((m) => {
                const enabled = finished && modeEnabled(m, view);
                return (
                  <button
                    key={m}
                    type="button"
                    role="radio"
                    aria-checked={mode === m}
                    className={styles.segmentButton}
                    disabled={!enabled}
                    title={
                      enabled
                        ? undefined
                        : (m === 'before' || m === 'split') && !view.hasSitePhoto
                          ? t('office.render_view.no_photo')
                          : undefined
                    }
                    onClick={() => setMode(m)}
                    data-testid={`render-mode-${m}`}
                  >
                    {t(MODE_KEY[m])}
                  </button>
                );
              })}
            </div>

            <div className={styles.tools} data-testid="render-tools">
              <button
                type="button"
                className={styles.tool}
                onClick={() => zoomTo(zoomOut(zoom))}
                disabled={!finished}
                aria-label={t('office.render_view.zoom_out')}
                data-testid="render-zoom-out"
              >
                <Icon name="remove" size={18} />
              </button>
              <button
                type="button"
                className={styles.zoomValue}
                onClick={() => zoomTo(ZOOM_FIT)}
                disabled={!finished}
                title={t('office.render_view.zoom_reset')}
                data-testid="render-zoom-value"
              >
                {t('office.render_view.zoom_value', { n: zoom })}
              </button>
              <button
                type="button"
                className={styles.tool}
                onClick={() => zoomTo(zoomIn(zoom))}
                disabled={!finished}
                aria-label={t('office.render_view.zoom_in')}
                data-testid="render-zoom-in"
              >
                <Icon name="add" size={18} />
              </button>
              <span className={styles.toolDivider} aria-hidden="true" />
              <button
                type="button"
                className={styles.tool}
                onClick={() => {
                  setMode('render');
                  setDraft(null);
                  setActivePin(null);
                  setPinning((on) => !on);
                }}
                disabled={!canPin}
                aria-pressed={pinning}
                aria-label={t('office.render_view.add_pin')}
                title={t('office.render_view.add_pin')}
                data-testid="render-add-pin"
              >
                <Icon name="chat_bubble" size={18} />
              </button>
              <button
                type="button"
                className={styles.tool}
                onClick={fullScreen}
                aria-label={t('office.render_view.full_screen')}
                data-testid="render-full-screen"
              >
                <Icon name="open_in_full" size={18} />
              </button>
            </div>

            {/* S08b Validation: the label is always on the image (Settled: an overlay; the stored file stays clean). */}
            <span className={styles.label} data-testid="render-label">
              <Icon name="auto_awesome" size={14} />
              {t('office.render_view.label')}
            </span>
            <span className={styles.caption} data-testid="render-caption">
              {code === null ? null : <span className={styles.mono}>{code}</span>}
              {label.name === null ? null : <span>{label.name}</span>}
              {size === null ? null : (
                <span className={styles.mono}>{t('office.render_view.size', { w: size.w, h: size.h })}</span>
              )}
            </span>
          </div>

          <nav className={styles.filmstrip} aria-label={t('office.render_view.filmstrip')} data-testid="render-filmstrip">
            {view.filmstrip.map((tile) => {
              const current = tile.id === view.id;
              const tileCode = formatCode(tile.id === view.id ? label.code : tile.code);
              return (
                <a
                  key={tile.id}
                  className={styles.tile}
                  href={`/projects/${encodeURIComponent(projectId)}/renders/${encodeURIComponent(tile.id)}`}
                  aria-current={current ? 'page' : undefined}
                  data-testid="render-tile"
                >
                  <span className={styles.thumb}>
                    {tile.thumbUrl === null ? null : (
                      <img src={tile.thumbUrl} alt="" loading="lazy" decoding="async" width={120} height={80} />
                    )}
                  </span>
                  <span className={styles.tileLabel}>
                    {tileCode === null
                      ? t('office.render_view.tile_plain', { version: tile.version })
                      : t('office.render_view.tile', { code: tileCode, version: tile.version })}
                  </span>
                </a>
              );
            })}
            {canRender ? (
              <a
                className={styles.newTile}
                href={editorHref(projectId, 'render')}
                data-testid="render-new"
              >
                <Icon name="add" size={16} />
                {t('office.render_view.new_render')}
              </a>
            ) : null}
          </nav>
        </div>

        <aside className={styles.inspector} aria-label={t('office.render_view.inspector')} data-testid="render-inspector">
          <section className={styles.section}>
            <div className={styles.titleRow}>
              <h1 className={styles.title} data-testid="render-title">
                {label.name ?? t('office.render_view.untitled', { n: view.renderNo })}
              </h1>
              <span className={styles.pill} data-tone={tone(view.status)} data-testid="render-status">
                {t(`office.render_view.status.${view.status}` as MessageKey)}
              </span>
            </div>
            {view.modelChanged ? (
              <span className={styles.pill} data-tone="review" data-testid="render-model-changed">
                {t('office.render_view.model_changed')}
              </span>
            ) : null}
            <p className={styles.subtitle} data-testid="render-subtitle">
              {t('office.render_view.subtitle', {
                code: code ?? '—',
                version: view.version,
                count: view.versionCount,
                tier: t(TIER_KEY[view.tier]),
              })}
            </p>
            {canEdit && !editing ? (
              <button
                type="button"
                className={styles.linkButton}
                disabled={!online}
                onClick={() => setEditing(true)}
                data-testid="render-edit-label"
              >
                <Icon name="edit" size={14} />
                {t('office.render_view.edit')}
              </button>
            ) : null}
            {canEdit && editing ? (
              <LabelForm
                base={base}
                code={code ?? ''}
                name={label.name ?? ''}
                online={online}
                fetchImpl={fetchImpl}
                onDone={(next) => {
                  if (next !== null) setLabel(next);
                  setEditing(false);
                }}
              />
            ) : null}
          </section>

          <section className={styles.section}>
            <dl className={styles.rows} data-testid="render-meta">
              <Row label={t('office.render_view.row.model')} testId="render-meta-model">
                {view.modelLabel ?? t('office.render_view.model.working')}
              </Row>
              <Row label={t('office.render_view.row.option')} testId="render-meta-option">
                {view.option === null
                  ? t('office.render_view.option.base')
                  : t('office.render_view.option.value', view.option)}
              </Row>
              <Row label={t('office.render_view.row.style')} testId="render-meta-style">
                {view.style ?? '—'}
              </Row>
              <Row label={t('office.render_view.row.instruction')} testId="render-meta-instruction">
                {view.instructions ?? '—'}
              </Row>
              <Row label={t('office.render_view.row.generated')} testId="render-meta-generated">
                {t(
                  view.createdBy === null
                    ? 'office.render_view.generated_plain'
                    : 'office.render_view.generated',
                  { when: whenOf(view.createdAt), who: view.createdBy ?? '' },
                )}
              </Row>
              {view.costUsd === undefined ? null : (
                <Row label={t('office.render_view.row.cost')} testId="render-meta-cost" mono>
                  {view.costUsd === null ? '—' : dollars(view.costUsd)}
                </Row>
              )}
            </dl>
          </section>

          <section className={styles.section} aria-labelledby="render-view-selections" data-testid="render-selections">
            <div className={styles.sectionHead}>
              <h2 id="render-view-selections" className={styles.sectionTitle}>
                {t('office.render_view.selections.title')}
              </h2>
              <span className={styles.sectionNote}>{t('office.render_view.selections.note')}</span>
            </div>
            <dl className={styles.rows}>
              {view.selections.map((s) => (
                <Row key={s.row} label={t(SELECTION_KEY[s.row])} testId="render-selection">
                  {s.value ?? (s.pending ? '…' : t('office.render_view.selections.none'))}
                </Row>
              ))}
            </dl>
          </section>

          <CommentsSection
            comments={comments}
            activeId={activePin}
            online={online}
            commentsUrl={commentsUrl}
            fetchImpl={fetchImpl}
            onSelect={goToPin}
            onChanged={(next) => {
              setComments(next);
              if (activePin !== null && !next.some((c) => c.id === activePin)) setActivePin(null);
            }}
          />
        </aside>
      </main>
    </div>
  );
}

function Row({
  label,
  children,
  testId,
  mono,
}: {
  label: string;
  children: ReactNode;
  testId: string;
  mono?: boolean;
}): ReactElement {
  return (
    <div className={styles.row} data-testid={testId}>
      <dt className={styles.rowName}>{label}</dt>
      <dd className={mono ? `${styles.rowValue} ${styles.mono}` : styles.rowValue}>{children}</dd>
    </div>
  );
}

const dollars = (n: number): string =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2 }).format(n);

function whenOf(iso: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return '';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(at);
}

function LabelForm({
  base,
  code,
  name,
  online,
  fetchImpl,
  onDone,
}: {
  base: string;
  code: string;
  name: string;
  online: boolean;
  fetchImpl: typeof fetch;
  onDone: (next: { code: string | null; name: string | null } | null) => void;
}): ReactElement {
  const t = useT();
  const [c, setC] = useState(code);
  const [n, setN] = useState(name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);

  const save = async () => {
    const body: { code?: string; name?: string } = {};
    if (c.trim() !== code) body.code = c.trim();
    if (n.trim() !== name) body.name = n.trim();
    if (body.code === undefined && body.name === undefined) return onDone(null);
    if (body.code !== undefined && !/^[A-Za-z]-?[0-9]{2}$/.test(body.code)) {
      setError('office.render_view.code_invalid');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetchImpl(base, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(body),
      });
      if (res.status === 409) setError('office.render_view.code_taken');
      else if (res.status === 400) setError('office.render_view.code_invalid');
      else if (res.status !== 200) setError('office.render_view.save_failed');
      else onDone((await res.json()) as { code: string | null; name: string | null });
    } catch {
      setError('office.render_view.save_failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className={styles.form}
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
      data-testid="render-label-form"
    >
      <label className={styles.field}>
        <span>{t('office.render_view.code_label')}</span>
        <input
          value={c}
          maxLength={4}
          onChange={(e) => setC(e.target.value)}
          data-testid="render-code-input"
        />
      </label>
      <label className={styles.field}>
        <span>{t('office.render_view.name_label')}</span>
        <input
          value={n}
          maxLength={80}
          onChange={(e) => setN(e.target.value)}
          data-testid="render-name-input"
        />
      </label>
      {error === null ? null : (
        <p className={styles.error} role="alert" data-testid="render-label-error">
          {t(error)}
        </p>
      )}
      <div className={styles.formActions}>
        <button type="button" className={styles.button} onClick={() => onDone(null)}>
          {t('office.render_view.cancel')}
        </button>
        <button
          type="submit"
          className={`${styles.button} ${styles.primary}`}
          disabled={busy || !online}
          data-testid="render-label-save"
        >
          {t('office.render_view.save')}
        </button>
      </div>
    </form>
  );
}
