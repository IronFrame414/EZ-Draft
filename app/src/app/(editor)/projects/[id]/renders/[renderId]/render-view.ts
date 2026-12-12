// EZD-1111 (S08b Controls "Render / Before / Split / Model segment ... Before and Split disabled if no site photo",
// "Zoom out / Zoom in | Zoom by step; percentage shown", "Zoom % | Click resets to 100%"; S08b Data shown "Render code:
// room letter plus a two-digit sequence per room (K-01, F-01, B-01)"; phase-11 EZD-1111 "the 1600 px preview shows
// first and the full file loads only above 100% zoom or on Download"; AC-EZD-1111-1, -2). The Render view's rules, pure.
import type { RenderView } from '../../../../../../server/renders/view';

export type ViewMode = 'render' | 'before' | 'split' | 'model';
export const VIEW_MODES: readonly ViewMode[] = ['render', 'before', 'split', 'model'];

/** The zoom steps, in percent; 100 is the image fitted to the card. */
export const ZOOM_STEPS: readonly number[] = [50, 75, 100, 125, 150, 200, 300, 400];
export const ZOOM_FIT = 100;

export function zoomIn(zoom: number): number {
  return ZOOM_STEPS.find((z) => z > zoom) ?? ZOOM_STEPS[ZOOM_STEPS.length - 1]!;
}

export function zoomOut(zoom: number): number {
  return [...ZOOM_STEPS].reverse().find((z) => z < zoom) ?? ZOOM_STEPS[0]!;
}

/** The full file is asked for only above 100% (the 1600 px preview covers the card up to there). */
export function needsFull(zoom: number): boolean {
  return zoom > ZOOM_FIT;
}

/** EZD-1116 (S08b Controls Download): the labeled full file, as an attachment (api/.../renders/[renderId]/download). */
export function downloadHref(projectId: string, renderId: string): string {
  return `/api/projects/${encodeURIComponent(projectId)}/renders/${encodeURIComponent(renderId)}/download`;
}

/** K01 → K-01 (stored without the hyphen, 20261208190000_render_code.sql). */
export function formatCode(code: string | null): string | null {
  if (code === null) return null;
  return /^[A-Z][0-9]{2}$/.test(code) ? `${code[0]}-${code.slice(1)}` : code;
}

type ModeView = Pick<RenderView, 'hasSitePhoto' | 'beforeUrl' | 'modelUrl' | 'previewUrl'>;

/** Before and Split need the render's site photo; Model needs the model image from the same camera. */
export function modeEnabled(mode: ViewMode, v: ModeView): boolean {
  if (mode === 'before' || mode === 'split') return v.hasSitePhoto && v.beforeUrl !== null;
  if (mode === 'model') return v.modelUrl !== null;
  return true;
}

/** Whether the render has an image to show yet (finished renders only). */
export function isFinished(status: RenderView['status']): boolean {
  return status !== 'pending' && status !== 'running' && status !== 'failed';
}

// EZD-1112 (S08b Add comment pin "Next click on the image drops a numbered pin"; Comment list item "Click highlights and
// scrolls to the pin"; vault/build/assumptions/EZD-1112.md Settled "Pins": "pin_xy as fractions 0-1 of the image").

/** Where a click lands on the image as it is drawn now (zoom and pan included): fractions 0-1 from its left and top
 * edges, or null for a click outside the image. */
export function pinAt(
  rect: { left: number; top: number; width: number; height: number },
  clientX: number,
  clientY: number,
): { x: number; y: number } | null {
  if (rect.width <= 0 || rect.height <= 0) return null;
  const x = (clientX - rect.left) / rect.width;
  const y = (clientY - rect.top) / rect.height;
  if (x < 0 || x > 1 || y < 0 || y > 1) return null;
  return { x, y };
}

/** The pan that brings the pin at (x, y) to the middle of the image's box at this zoom (the transform scales about the
 * box centre); 0, 0 at 100% and below, where the whole image shows. */
export function panToPin(
  box: { width: number; height: number },
  zoom: number,
  pin: { x: number; y: number },
): { x: number; y: number } {
  if (zoom <= ZOOM_FIT) return { x: 0, y: 0 };
  const s = zoom / 100;
  return { x: -(pin.x - 0.5) * box.width * s || 0, y: -(pin.y - 0.5) * box.height * s || 0 };
}

// EZD-1113 (S08b Controls "Mark area to fix | Paint a mask on the image for a targeted fix. | Render permission.",
// "Fix marked area | ... Enabled only when a mask exists.", "Regenerate | Reruns with the same settings, or opens
// settings to tweak.", "Compare to previous | Render card segment | Side-by-side with the previous version";
// S08b Validation "Fix marked area requires a mask"; AC-EZD-1113-1).

/** The Mark area brush: its diameter in screen pixels at the zoom it is painted (the Render setup's Paint mask starting size, BRUSH_START). */
export const MASK_BRUSH_PX = 32;

/** One painted stroke: its points as fractions 0-1 of the image (as comment pins), its brush as a fraction of the
 * image's width, so the mask holds whether the preview or the full file is shown. */
export type MaskStroke = { readonly size: number; readonly points: readonly (readonly [number, number])[] };

/** A mask exists once anything is painted. */
export function maskExists(strokes: readonly MaskStroke[]): boolean {
  return strokes.some((k) => k.points.length > 0);
}

/** Fix marked area is enabled only when a mask exists (AC-EZD-1113-1), on a finished render, online, not busy. */
export function canFix(o: {
  finished: boolean;
  online: boolean;
  busy: boolean;
  strokes: readonly MaskStroke[];
}): boolean {
  return o.finished && o.online && !o.busy && maskExists(o.strokes);
}

/** The brush as a fraction of the image's width, for an image drawn `shownWidth` screen pixels wide. */
export function brushFraction(shownWidth: number): number {
  return shownWidth <= 0 ? 0 : MASK_BRUSH_PX / shownWidth;
}

/** Rerun with tweak: the Render setup (08) with this render's settings copied (S08 Controls "Rerun with tweak"). */
export function rerunHref(projectId: string, renderId: string): string {
  return `/projects/${encodeURIComponent(projectId)}?view=render&rerun=${encodeURIComponent(renderId)}`;
}

/** A render's own page. */
export function renderHref(projectId: string, renderId: string): string {
  return `/projects/${encodeURIComponent(projectId)}/renders/${encodeURIComponent(renderId)}`;
}

// EZD-1114 (S08b Controls Approve "Step 1: marks the render approved. The button then becomes Mark client-ready.",
// Mark client-ready "Step 2 ... Mark client-ready. Disabled while a 'Model changed' choice is pending", Reject "Approve
// renders", Hide from client "Removes a client-ready render from the client page", Client visibility note; S08b States
// Needs review, Approved, Client-ready, Rejected; S08b Permissions "Controls a user lacks permission for are hidden";
// board S08bRenderView: "1 Approve" and "2 Mark client-ready" side by side, the second disabled "Available after
// Approve"; vault/build/assumptions/EZD-1114.md Settled "Status moves").

/** Step 1: hidden, the press, or done (the render is past it). */
export type ApproveStep = 'hidden' | 'enabled' | 'done';
/** Step 2: hidden, waiting for Approve, blocked by a pending Model changed choice, the press, or done. */
export type ReadyStep = 'hidden' | 'waiting' | 'blocked' | 'enabled' | 'done';

export type ApprovalControls = {
  approve: ApproveStep;
  markReady: ReadyStep;
  reject: boolean;
  hide: boolean;
  /** The client visibility note: only a client-ready render is visible to the client. */
  visibleToClient: boolean;
};

/** Which approval controls the inspector shows for this status and these switches. */
export function approvalControls(o: {
  status: RenderView['status'];
  modelChanged: boolean;
  canApprove: boolean;
  canMarkReady: boolean;
}): ApprovalControls {
  const { status } = o;
  const inFlow = status === 'needs_review' || status === 'approved' || status === 'client_ready' || status === 'hidden';
  const approve: ApproveStep =
    !o.canApprove || !inFlow ? 'hidden' : status === 'needs_review' ? 'enabled' : 'done';
  const markReady: ReadyStep =
    !o.canMarkReady || !inFlow
      ? 'hidden'
      : status === 'needs_review'
        ? 'waiting'
        : status === 'client_ready'
          ? 'done'
          : o.modelChanged
            ? 'blocked'
            : 'enabled';
  return {
    approve,
    markReady,
    reject: o.canApprove && status === 'needs_review',
    hide: o.canMarkReady && status === 'client_ready',
    visibleToClient: status === 'client_ready',
  };
}

// EZD-1115 (S08b Controls "Model changed choice (not in mockup) | Inspector banner, when the badge is set | Keep as-is /
// Mark outdated / Hide from client until re-rendered, for this render. | Mark client-ready."; Settled "Choice per
// render"): the banner shows while the badge is set on an approved or client-ready render, to a member with Mark
// client-ready. A render hidden by the choice keeps the badge but has no choice left (it waits for a new render).
export const MODEL_CHANGE_CHOICES = ['keep', 'outdated', 'hide'] as const;
export type ModelChangeChoice = (typeof MODEL_CHANGE_CHOICES)[number];

export function modelChangeChoice(o: {
  status: RenderView['status'];
  modelChanged: boolean;
  canMarkReady: boolean;
}): boolean {
  return o.canMarkReady && o.modelChanged && (o.status === 'approved' || o.status === 'client_ready');
}

// EZD-1213 (S08b Send image, Copy link "Send to client. Only for client-ready renders"; Decision 7; AC-EZD-1213-1, -4):
// both show only on a client-ready render and only with Send to client.
export function sendImageShown(o: { status: RenderView['status']; canSend: boolean }): boolean {
  return o.canSend && o.status === 'client_ready';
}

/** EZD-1213: Send image (email true) and Copy link (email false) make a client link to this render. */
export function sendHref(projectId: string, renderId: string): string {
  return `/api/projects/${encodeURIComponent(projectId)}/renders/${encodeURIComponent(renderId)}/send`;
}

/** EZD-1714: the message for a failed Fix or Regenerate; a credit refusal (fix.ts) says why. */
export function actionErrorKey(
  e: unknown,
): 'office.render_setup.trial' | 'office.render_setup.extra.refused' | 'office.render_view.action_failed' {
  const m = e instanceof Error ? e.message : '';
  if (m === 'render_trial') return 'office.render_setup.trial';
  if (m === 'render_extra_confirm') return 'office.render_setup.extra.refused';
  return 'office.render_view.action_failed';
}
