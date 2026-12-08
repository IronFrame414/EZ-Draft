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
