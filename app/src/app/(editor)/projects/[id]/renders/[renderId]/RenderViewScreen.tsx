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
// Comments block; Comments.tsx). Send image (EZD-1213) is its ticket's and is not drawn here.
// EZD-1116 (S08b Controls Download "Downloads the full-resolution image with the label burned in", "Export; hidden
// without it"; board S08bRenderView: the download tool between Mark area and Full screen): a link to the download route.
// EZD-1114 (S08b Controls Approve, Mark client-ready, Reject, Hide from client, Client visibility note; S08b Decision 9;
// board S08bRenderView; vault/build/assumptions/EZD-1114.md): the client visibility note and the two-step pair "1 Approve"
// and "2 Mark client-ready" at the foot of the inspector, with Reject and Hide from client under them; each press posts
// to ./approval and the pill and the pair follow the answer.
// EZD-1113 (S08b Controls Mark area to fix, Fix marked area, Regenerate, Compare to previous; S08 Controls Rerun with
// tweak; S08b Validation "Fix marked area requires a mask"; AC-EZD-1113-1, -2; vault/build/assumptions/EZD-1113.md):
// Mark area in the tools bar paints a mask over the image; Fix marked area (enabled only once a mask exists, with an
// optional instruction and the tier's price with See company costs) and Regenerate make a new version and open it;
// Change settings opens the Render setup with this render's settings copied; Compare sets the previous render beside
// this one. The presses' code (fix.ts) is loaded on the press.
// EZD-3143 (2.5D build spec "Flow of one render" steps 3 to 6): a bundle render's status reads Queued, Rendering, Done
// or Failed, and a failed one shows the message for its error code (lib/renders/bundle-status.ts).
import { bundleShown, failureMessage } from '../../../../../../lib/renders/bundle-status';
import type { RenderQuality } from '../../../../../../lib/renders/quality';
import { appNavigate } from '../../../../../../lib/nav/app-navigate';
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
import type { ApprovalAction, RenderApproval } from '../../../../../../server/renders/approval';
import type { RenderView } from '../../../../../../server/renders/view';
import { selectionKey, type SelectionRow } from '../../../../../../lib/renders/selections';
import { CommentsSection, PinLayer, type ImageBox } from './Comments';
import type { MaskImager } from './fix';
import {
  approvalControls,
  brushFraction,
  canFix,
  downloadHref,
  actionErrorKey,
  formatCode,
  isFinished,
  maskExists,
  modelChangeChoice,
  type ModelChangeChoice,
  rerunHref,
  renderHref,
  type MaskStroke,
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
import { SendImage } from './SendImage';

export type RenderViewScreenProps = {
  view: RenderView;
  project: { name: string; clientName: string | null } | null;
  /** The render's tier switch: edit the code and name, Retry. */
  canEdit: boolean;
  /** Any Run <tier> renders switch: the New render tile. */
  canRender: boolean;
  /** EZD-1114: Approve renders (Approve, Reject) and Mark client-ready (Mark client-ready, Hide from client). */
  canApprove?: boolean;
  canMarkReady?: boolean;
  /** EZD-1116: Export (Download). */
  canDownload?: boolean;
  /** EZD-1213: Send to client (Send image, Copy link). */
  canSend?: boolean;
  /** EZD-1113: the render tier's price per render, only with See company costs (Fix marked area's estimate). */
  fixCostUsd?: number;
  /** EZD-1117: the company's render allowance left, only with See company costs and an allowance set. */
  allowanceLeftUsd?: number;
  /** Test seam: the browser's fetch. */
  fetchImpl?: typeof fetch;
  /** Test seams (EZD-1113): the mask image, and opening a page. */
  maskImage?: MaskImager;
  navigate?: (href: string) => void;
};

/** The card's modes: the four of the segment, and Compare to previous (EZD-1113). */
type CardMode = ViewMode | 'compare';

const MODE_KEY: Record<ViewMode, MessageKey> = {
  render: 'office.render_view.mode.render',
  before: 'office.render_view.mode.before',
  split: 'office.render_view.mode.split',
  model: 'office.render_view.mode.model',
};

// EZD-3145 (AC-EZD-3145-2): a bundle render shows its quality level in place of the tier, and no dollar amount.
const QUALITY_KEY: Record<RenderQuality, MessageKey> = {
  preview: 'office.render_setup.quality.name.preview',
  final: 'office.render_setup.quality.name.final',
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

// EZD-3068: and Elevation and Takeoff, which the editor opens from `?view=` too.
const editorHref = (projectId: string, v: EditorView): string => {
  const base = `/projects/${encodeURIComponent(projectId)}`;
  return v === 'sheets' || v === 'render' || v === 'elevation' || v === 'takeoff'
    ? `${base}?view=${v}`
    : base;
};

export function RenderViewScreen({
  view,
  project,
  canEdit,
  canRender,
  canApprove = false,
  canMarkReady = false,
  canDownload = false,
  canSend = false,
  fixCostUsd,
  allowanceLeftUsd,
  fetchImpl = (...a) => fetch(...a),
  maskImage,
  navigate = appNavigate,
}: RenderViewScreenProps): ReactElement {
  const t = useT();
  const online = useOnline();
  const [mode, setMode] = useState<CardMode>('render');
  const [zoom, setZoom] = useState(ZOOM_FIT);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [full, setFull] = useState<
    { state: 'idle' } | { state: 'loading' } | { state: 'ready'; url: string } | { state: 'failed' }
  >({ state: 'idle' });
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [split, setSplit] = useState(50);
  const [label, setLabel] = useState({ code: view.code, name: view.name });
  const [editing, setEditing] = useState(false);
  // EZD-1714: 'trial' and 'extra' are Retry's credit refusals (a trialing company; the render would be an extra).
  const [retry, setRetry] = useState<'idle' | 'busy' | 'failed' | 'trial' | 'extra'>('idle');
  const [comments, setComments] = useState(view.comments);
  const [activePin, setActivePin] = useState<string | null>(null);
  const [pinning, setPinning] = useState(false);
  const [draft, setDraft] = useState<{ x: number; y: number } | null>(null);
  const [box, setBox] = useState<ImageBox | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const areaRef = useRef<HTMLDivElement>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const drag = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
  // EZD-1113: Mark area (painting on), the painted strokes, Fix's instruction, and the press under way.
  const [masking, setMasking] = useState(false);
  const [strokes, setStrokes] = useState<MaskStroke[]>([]);
  const [fixText, setFixText] = useState('');
  const [action, setAction] = useState<'idle' | 'fix' | 'regenerate'>('idle');
  const [actionFailed, setActionFailed] = useState(false);
  const [actionError, setActionError] = useState<MessageKey>('office.render_view.action_failed');
  // EZD-1114: the render's status as the approval presses leave it.
  const [status, setStatus] = useState(view.status);
  const [people, setPeople] = useState<RenderApproval | null>(view.approval ?? null);
  const [approving, setApproving] = useState<ApprovalAction | null>(null);
  const [approvalError, setApprovalError] = useState<MessageKey | null>(null);
  // EZD-1115: the Model changed badge and its choice.
  const [modelChanged, setModelChanged] = useState(view.modelChanged);
  const [choosing, setChoosing] = useState<ModelChangeChoice | null>(null);
  const [choiceError, setChoiceError] = useState<MessageKey | null>(null);
  const painting = useRef(false);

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

  // Esc leaves Add comment pin and drops an unsaved pin; EZD-1113: and leaves Mark area (the mask stays for Fix).
  useEffect(() => {
    if (!pinning && draft === null && !masking) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setPinning(false);
      setDraft(null);
      setMasking(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pinning, draft, masking]);

  // EZD-1113: a point under the pointer on the image as drawn now (fractions 0-1), or null off the image.
  const imageAt = (e: { clientX: number; clientY: number }) => {
    const img = imageRef.current;
    if (img === null) return null;
    const rect = img.getBoundingClientRect();
    const at = pinAt(rect, e.clientX, e.clientY);
    return at === null ? null : { at, width: rect.width };
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (masking && mode === 'render') {
      const hit = imageAt(e);
      if (hit === null) return;
      painting.current = true;
      setStrokes((ks) => [...ks, { size: brushFraction(hit.width), points: [[hit.at.x, hit.at.y]] }]);
      e.currentTarget.setPointerCapture?.(e.pointerId);
      return;
    }
    if (zoom <= ZOOM_FIT || mode === 'split' || mode === 'compare' || pinning) return;
    drag.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (painting.current) {
      const hit = imageAt(e);
      if (hit === null) return;
      setStrokes((ks) => {
        const last = ks[ks.length - 1];
        if (last === undefined) return ks;
        return [...ks.slice(0, -1), { ...last, points: [...last.points, [hit.at.x, hit.at.y]] }];
      });
      return;
    }
    const d = drag.current;
    if (d === null) return;
    setPan({ x: d.px + e.clientX - d.x, y: d.py + e.clientY - d.y });
  };
  const onPointerUp = () => {
    drag.current = null;
    painting.current = false;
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

  // EZD-1113: Fix marked area and Regenerate make a new version and open it.
  const busy = action !== 'idle';
  const fixReady = canFix({ finished, online, busy, strokes });
  const runAction = async (kind: 'fix' | 'regenerate') => {
    setAction(kind);
    setActionFailed(false);
    try {
      const fix = await import('./fix');
      const id =
        kind === 'fix'
          ? await fix.runFix({ base, strokes, instructions: fixText, fetchImpl, maskImage })
          : await fix.runRegenerate({ base, fetchImpl });
      navigate(renderHref(projectId, id));
    } catch (e) {
      setActionError(actionErrorKey(e));
      setActionFailed(true);
      setAction('idle');
    }
  };

  const retryRender = async () => {
    setRetry('busy');
    try {
      const res = await fetchImpl(`${base}/retry`, { method: 'POST', credentials: 'same-origin' });
      if (res.status !== 202) {
        const code = await res
          .json()
          .then((b: { error?: { code?: unknown } }) => b?.error?.code)
          .catch(() => undefined);
        setRetry(
          code === 'render_trial' ? 'trial' : code === 'render_extra_confirm' ? 'extra' : 'failed',
        );
        return;
      }
      window.location.reload();
    } catch {
      setRetry('failed');
    }
  };

  // EZD-1114: Approve, Reject, Mark client-ready, Hide from client.
  const approval = approvalControls({ status, modelChanged, canApprove, canMarkReady });
  const showPair = approval.approve !== 'hidden' || approval.markReady !== 'hidden';
  const approvalLocked = !online || approving !== null;
  const runApproval = async (kind: ApprovalAction) => {
    setApproving(kind);
    setApprovalError(null);
    try {
      const res = await fetchImpl(`${base}/approval`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: kind }),
      });
      if (res.status === 200) {
        const body = (await res.json()) as { status: RenderView['status'] } & RenderApproval;
        setStatus(body.status);
        setPeople({
          approvedAt: body.approvedAt,
          approvedBy: body.approvedBy,
          clientReadyAt: body.clientReadyAt,
          clientReadyBy: body.clientReadyBy,
        });
      } else if (res.status === 409) {
        setApprovalError('office.render_view.approval_stale');
      } else {
        setApprovalError('office.render_view.approval_failed');
      }
    } catch {
      setApprovalError('office.render_view.approval_failed');
    } finally {
      setApproving(null);
    }
  };

  // EZD-1115: Keep as-is / Mark outdated / Hide from client until re-rendered, for this render.
  const showChoice = finished && modelChangeChoice({ status, modelChanged, canMarkReady });
  const choiceLocked = !online || choosing !== null || approving !== null;
  const runChoice = async (choice: ModelChangeChoice) => {
    setChoosing(choice);
    setChoiceError(null);
    try {
      const res = await fetchImpl(`${base}/model-change`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ choice }),
      });
      if (res.status === 200) {
        const body = (await res.json()) as { status: RenderView['status']; modelChanged: boolean };
        setStatus(body.status);
        setModelChanged(body.modelChanged);
      } else if (res.status === 409) {
        setChoiceError('office.render_view.approval_stale');
      } else {
        setChoiceError('office.render_view.approval_failed');
      }
    } catch {
      setChoiceError('office.render_view.approval_failed');
    } finally {
      setChoosing(null);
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
        onViewChange={(v) => appNavigate(editorHref(projectId, v))}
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
              data-masking={masking ? '' : undefined}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
            >
              {!finished ? (
                <div className={styles.placeholder} role="status" data-testid="render-view-state">
                  {view.status === 'failed' ? (
                    <>
                      <span data-testid="render-view-failed">
                        {view.bundle
                          ? t(`office.render_view.error.${failureMessage(view.errorText)}`)
                          : t('office.render_view.failed')}
                      </span>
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
                      {retry === 'trial' || retry === 'extra' ? (
                        <span role="alert">
                          {t(
                            retry === 'trial'
                              ? 'office.render_setup.trial'
                              : 'office.render_setup.extra.refused',
                          )}
                        </span>
                      ) : null}
                    </>
                  ) : view.bundle ? (
                    <span>{t(`office.render_view.bundle.${view.status === 'pending' ? 'pending' : 'running'}`)}</span>
                  ) : (
                    <span>{t('office.render_view.running')}</span>
                  )}
                </div>
              ) : mode === 'compare' && view.previous != null ? (
                <div className={styles.compare} data-testid="render-compare">
                  <figure className={styles.compareSide}>
                    <img className={styles.image} src={view.previous.previewUrl} alt="" draggable={false} />
                    <figcaption className={styles.compareLabel}>{t('office.render_view.compare.previous')}</figcaption>
                  </figure>
                  <figure className={styles.compareSide}>
                    <img className={styles.image} src={renderSrc ?? undefined} alt="" draggable={false} />
                    <figcaption className={styles.compareLabel}>{t('office.render_view.compare.this')}</figcaption>
                  </figure>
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
              {finished && mode === 'render' && box !== null && maskExists(strokes) ? (
                <MaskLayer box={box} transform={transform} strokes={strokes} />
              ) : null}
              {masking ? (
                <span className={styles.pinHint} role="status" data-testid="render-mask-hint">
                  {t('office.render_view.mask_hint')}
                </span>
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
              {view.previous != null && finished ? (
                <button
                  type="button"
                  role="radio"
                  aria-checked={mode === 'compare'}
                  className={styles.segmentButton}
                  onClick={() => {
                    setMasking(false);
                    setPinning(false);
                    setMode('compare');
                  }}
                  data-testid="render-mode-compare"
                >
                  {t('office.render_view.mode.compare')}
                </button>
              ) : null}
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
                  setMasking(false);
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
              {canEdit ? (
                <button
                  type="button"
                  className={styles.tool}
                  onClick={() => {
                    setMode('render');
                    setPinning(false);
                    setDraft(null);
                    setMasking((on) => !on);
                  }}
                  disabled={!canPin}
                  aria-pressed={masking}
                  aria-label={t('office.render_view.mark_area')}
                  title={t('office.render_view.mark_area')}
                  data-testid="render-mark-area"
                >
                  <Icon name="edit" size={18} />
                </button>
              ) : null}
              {canDownload ? (
                finished && view.hasFull && online ? (
                  <a
                    className={styles.tool}
                    href={downloadHref(view.projectId, view.id)}
                    download
                    aria-label={t('office.render_view.download')}
                    title={t('office.render_view.download')}
                    data-testid="render-download"
                  >
                    <Icon name="download" size={18} />
                  </a>
                ) : (
                  <button
                    type="button"
                    className={styles.tool}
                    disabled
                    aria-label={t('office.render_view.download')}
                    title={t('office.render_view.download')}
                    data-testid="render-download"
                  >
                    <Icon name="download" size={18} />
                  </button>
                )
              ) : null}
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
              <span className={styles.pill} data-tone={tone(status)} data-testid="render-status">
                {view.bundle && bundleShown(status) !== null
                  ? t(`office.render_view.bundle.${bundleShown(status)!}`)
                  : t(`office.render_view.status.${status}` as MessageKey)}
              </span>
            </div>
            {modelChanged ? (
              <span className={styles.pill} data-tone="review" data-testid="render-model-changed">
                {t('office.render_view.model_changed')}
              </span>
            ) : null}
            {view.outOfDate ? (
              <span className={styles.pill} data-tone="review" data-testid="render-out-of-date">
                {t('office.render_view.out_of_date')}
              </span>
            ) : null}
            {showChoice ? (
              <div className={styles.actions} role="status" data-testid="render-model-change">
                <p className={styles.sectionNote}>{t('office.render_view.model_change.note')}</p>
                <div className={styles.actionRow}>
                  {(
                    [
                      ['keep', 'office.render_view.model_change.keep'],
                      ['outdated', 'office.render_view.model_change.outdated'],
                      ['hide', 'office.render_view.model_change.hide'],
                    ] as const
                  ).map(([choice, key]) => (
                    <button
                      key={choice}
                      type="button"
                      className={styles.button}
                      disabled={choiceLocked}
                      onClick={() => void runChoice(choice)}
                      data-testid={`render-model-change-${choice}`}
                    >
                      {choosing === choice ? t('office.render_view.saving') : t(key)}
                    </button>
                  ))}
                </div>
                {choiceError === null ? null : (
                  <p className={styles.error} role="alert" data-testid="render-model-change-error">
                    {t(choiceError)}
                  </p>
                )}
              </div>
            ) : null}
            <p className={styles.subtitle} data-testid="render-subtitle">
              {t('office.render_view.subtitle', {
                code: code ?? '—',
                version: view.version,
                count: view.versionCount,
                tier: t(view.quality !== undefined ? QUALITY_KEY[view.quality] : TIER_KEY[view.tier]),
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
              {/* EZD-1114 (S08b Data shown "Approval status (approved by, client-ready by)"). */}
              {people?.approvedAt == null ? null : (
                <Row label={t('office.render_view.status.approved')} testId="render-meta-approved">
                  {t(people.approvedBy === null ? 'office.render_view.generated_plain' : 'office.render_view.generated', {
                    when: whenOf(people.approvedAt),
                    who: people.approvedBy ?? '',
                  })}
                </Row>
              )}
              {people?.clientReadyAt == null ? null : (
                <Row label={t('office.render_view.status.client_ready')} testId="render-meta-client-ready">
                  {t(
                    people.clientReadyBy === null
                      ? 'office.render_view.generated_plain'
                      : 'office.render_view.generated',
                    { when: whenOf(people.clientReadyAt), who: people.clientReadyBy ?? '' },
                  )}
                </Row>
              )}
              {view.costUsd === undefined || view.bundle === true ? null : (
                <Row label={t('office.render_view.row.cost')} testId="render-meta-cost" mono>
                  {view.costUsd === null ? '—' : dollars(view.costUsd)}
                </Row>
              )}
              {allowanceLeftUsd === undefined || view.bundle === true ? null : (
                <Row label={t('office.render_view.row.allowance_left')} testId="render-meta-allowance" mono>
                  {t('office.render_view.allowance_value', { amount: dollars(allowanceLeftUsd) })}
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
                <Row
                  key={selectionKey(s)}
                  label={s.row === 'offer' ? (s.label ?? '') : t(SELECTION_KEY[s.row])}
                  testId="render-selection"
                >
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

          <div className={styles.footer}>
          {finished ? (
            <p className={styles.visibility} data-testid="render-visibility">
              <Icon name={approval.visibleToClient ? 'visibility' : 'visibility_off'} size={16} />
              {t(
                approval.visibleToClient
                  ? 'office.render_view.visibility.visible'
                  : 'office.render_view.visibility.hidden',
              )}
            </p>
          ) : null}
          {finished && (showPair || approval.reject || approval.hide) ? (
            <section className={styles.actions} data-testid="render-approval">
              {showPair ? (
                <div className={styles.actionRow}>
                  {approval.approve === 'hidden' ? null : (
                    <button
                      type="button"
                      className={`${styles.button} ${styles.step} ${approval.approve === 'enabled' ? styles.primary : ''}`}
                      disabled={approval.approve !== 'enabled' || approvalLocked}
                      onClick={() => void runApproval('approve')}
                      data-testid="render-approve"
                      data-step={approval.approve}
                    >
                      <span className={styles.stepNo}>1</span>
                      <Icon name={approval.approve === 'done' ? 'check' : 'check_circle'} size={16} />
                      {approval.approve === 'done'
                        ? t('office.render_view.approved')
                        : approving === 'approve'
                          ? t('office.render_view.saving')
                          : t('office.render_view.approve')}
                    </button>
                  )}
                  {approval.markReady === 'hidden' ? null : (
                    <button
                      type="button"
                      className={`${styles.button} ${styles.step} ${approval.markReady === 'enabled' ? styles.primary : ''}`}
                      disabled={approval.markReady !== 'enabled' || approvalLocked}
                      title={
                        approval.markReady === 'waiting'
                          ? t('office.render_view.ready_after_approve')
                          : approval.markReady === 'blocked'
                            ? t('office.render_view.ready_model_changed')
                            : undefined
                      }
                      onClick={() => void runApproval('client_ready')}
                      data-testid="render-mark-ready"
                      data-step={approval.markReady}
                    >
                      <span className={styles.stepNo}>2</span>
                      {approval.markReady === 'done'
                        ? t('office.render_view.status.client_ready')
                        : approving === 'client_ready'
                          ? t('office.render_view.saving')
                          : t('office.render_view.mark_ready')}
                    </button>
                  )}
                </div>
              ) : null}
              {approval.reject ? (
                <button
                  type="button"
                  className={styles.linkButton}
                  disabled={approvalLocked}
                  onClick={() => void runApproval('reject')}
                  data-testid="render-reject"
                >
                  <Icon name="close" size={14} />
                  {approving === 'reject' ? t('office.render_view.saving') : t('office.render_view.reject')}
                </button>
              ) : null}
              {approval.hide ? (
                <button
                  type="button"
                  className={styles.linkButton}
                  disabled={approvalLocked}
                  onClick={() => void runApproval('hide')}
                  data-testid="render-hide"
                >
                  <Icon name="visibility_off" size={14} />
                  {approving === 'hide' ? t('office.render_view.saving') : t('office.render_view.hide')}
                </button>
              ) : null}
              {approvalError === null ? null : (
                <p className={styles.error} role="alert" data-testid="render-approval-error">
                  {t(approvalError)}
                </p>
              )}
            </section>
          ) : null}
          {canEdit ? (
            <section className={styles.actions} data-testid="render-actions">
              {maskExists(strokes) ? (
                <div className={styles.fixBox}>
                  <label className={styles.field}>
                    <span>{t('office.render_view.fix_instruction')}</span>
                    <input
                      value={fixText}
                      maxLength={2000}
                      placeholder={t('office.render_view.fix_instruction_placeholder')}
                      onChange={(e) => setFixText(e.target.value)}
                      data-testid="render-fix-instruction"
                    />
                  </label>
                  <div className={styles.fixRow}>
                    {fixCostUsd === undefined || view.bundle === true ? null : (
                      <span className={styles.mono} data-testid="render-fix-cost">
                        {t('office.render_view.fix_cost', { cost: dollars(fixCostUsd) })}
                      </span>
                    )}
                    <button
                      type="button"
                      className={styles.linkButton}
                      onClick={() => setStrokes([])}
                      disabled={busy}
                      data-testid="render-mask-clear"
                    >
                      {t('office.render_view.mask_clear')}
                    </button>
                  </div>
                </div>
              ) : null}
              <div className={styles.actionRow}>
                <button
                  type="button"
                  className={styles.button}
                  disabled={!fixReady}
                  title={maskExists(strokes) ? undefined : t('office.render_view.fix_needs_mask')}
                  onClick={() => void runAction('fix')}
                  data-testid="render-fix"
                >
                  {action === 'fix' ? t('office.render_view.working') : t('office.render_view.fix')}
                </button>
                <button
                  type="button"
                  className={styles.button}
                  disabled={!finished || !online || busy}
                  onClick={() => void runAction('regenerate')}
                  data-testid="render-regenerate"
                >
                  {action === 'regenerate'
                    ? t('office.render_view.working')
                    : t('office.render_view.regenerate')}
                </button>
              </div>
              {finished && online ? (
                <a className={styles.linkButton} href={rerunHref(projectId, view.id)} data-testid="render-rerun">
                  <Icon name="tune" size={14} />
                  {t('office.render_view.rerun')}
                </a>
              ) : null}
              {actionFailed ? (
                <p className={styles.error} role="alert" data-testid="render-action-error">
                  {t(actionError)}
                </p>
              ) : null}
            </section>
          ) : null}
          {/* EZD-1213: Send image with Copy link, last in the inspector (S08b Layout), for a client-ready render only. */}
          {finished ? (
            <SendImage
              projectId={projectId}
              renderId={view.id}
              status={status}
              canSend={canSend}
              online={online}
              fetchImpl={fetchImpl}
            />
          ) : null}
          </div>
        </aside>
      </main>
    </div>
  );
}

// EZD-1113: the painted mask over the image, where the image is drawn (zoom and pan included).
function MaskLayer({
  box,
  transform,
  strokes,
}: {
  box: ImageBox;
  transform: string;
  strokes: readonly MaskStroke[];
}): ReactElement {
  const w = 1000;
  const h = box.width > 0 ? (1000 * box.height) / box.width : 1000;
  return (
    <svg
      className={styles.maskLayer}
      style={{ left: box.left, top: box.top, width: box.width, height: box.height, transform }}
      viewBox={`0 0 ${w} ${h}`}
      preserveAspectRatio="none"
      aria-hidden="true"
      data-testid="render-mask"
    >
      {strokes.map((k, i) =>
        k.points.length === 1 ? (
          <circle key={i} cx={k.points[0]![0] * w} cy={k.points[0]![1] * h} r={(k.size * w) / 2} />
        ) : (
          <polyline
            key={i}
            points={k.points.map((p) => `${p[0] * w},${p[1] * h}`).join(' ')}
            strokeWidth={k.size * w}
          />
        ),
      )}
    </svg>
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
