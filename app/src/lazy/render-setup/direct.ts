// EZD-1108 (S08 Controls "Style preset tiles: Daylight, Golden, Airy, Evening | Sets a lighting/mood preset, sent as a
// starting instruction. | One selected.", "Direct: From model | Render whatever is placed in the model (current option
// and finishes). | Default method.", "Direct: Tap surface | Tap a surface in the preview, pick a catalog finish.",
// "Direct: Type instruction | Free-text instruction", "Direct: Paint mask | Paint the area to change; brush size and
// erase."; S08 Decisions 3, 4; R24 #21; AC-EZD-1108-1, -2; vault/build/assumptions/EZD-1108.md Settled "Render setup
// storage", "Tap surface + catalog finish", "Style preset instruction text"). Step 2's style and the four ways to
// direct the render, pure. All four are kept side by side on the setup: From model is always the base; taps, the
// typed instruction and the mask strokes add to it, and choosing another tool never clears them. Nothing here makes a
// request: the setup lives in the page until Generate (EZD-1109), which uploads the mask.
import type { RenderSetupState } from './angle';
import { DEFAULT_PRESET, STYLE_PRESETS, type StylePreset } from './preview-tint';

export { DEFAULT_PRESET, STYLE_PRESETS, type StylePreset };

/** The four ways to direct the render; the panel's tool buttons. */
export const DIRECT_TOOLS = ['tap', 'type', 'mask', 'model'] as const;
export type DirectTool = (typeof DIRECT_TOOLS)[number];

/** A point in the preview's image: a site photo's own pixels, or the model image's (its size in `frame`). */
export type FramePx = readonly [number, number];
export type Frame = { readonly width: number; readonly height: number };

/** A finish from the catalog (EZD-401) for a tapped surface: a render input only, never a model change. */
export type TapFinish = { readonly catalogItemId: string; readonly name: string };

export type Tap = {
  /** Where the tap landed in the preview image (a photo's pixels; a model image's pixels in `frame`). */
  readonly at: FramePx;
  readonly frame: Frame;
  /** Model angles: the 3D-picked object (null when nothing was under the tap or the 3D scene is not loaded). */
  readonly objectId: string | null;
  readonly surface: string | null;
  /** Model angles: the model point (inches) under the tap. */
  readonly point: readonly [number, number, number] | null;
  /** Picked from the catalog popover right after the tap; null until one is picked. */
  readonly finish: TapFinish | null;
};

export type MaskStroke = {
  readonly mode: 'paint' | 'erase';
  /** Brush diameter, in the frame's pixels. */
  readonly size: number;
  readonly points: readonly FramePx[];
};

export type Mask = { readonly frame: Frame; readonly strokes: readonly MaskStroke[] };

export type Direct = {
  /** The tool shown now (UI only; every tool's inputs are kept). */
  readonly tool: DirectTool;
  readonly taps: readonly Tap[];
  readonly instruction: string;
  readonly mask: Mask | null;
  /** Paint mask's brush: diameter in screen pixels, and paint or erase. */
  readonly brush: number;
  readonly brushMode: 'paint' | 'erase';
};

/** Brush sizes, in screen pixels (Paint mask's slider). */
export const BRUSH_MIN = 4;
export const BRUSH_MAX = 120;
export const BRUSH_START = 32;
/** The typed instruction's length cap. */
export const INSTRUCTION_MAX = 2000;

export const INITIAL_DIRECT: Direct = {
  tool: 'model',
  taps: [],
  instruction: '',
  mask: null,
  brush: BRUSH_START,
  brushMode: 'paint',
};

export const isPreset = (v: unknown): v is StylePreset =>
  typeof v === 'string' && (STYLE_PRESETS as readonly string[]).includes(v);

/** The selected preset; Daylight until one is picked (board S08Render). */
export const presetOf = (s: Pick<RenderSetupState, 'style'>): StylePreset =>
  isPreset(s.style) ? s.style : DEFAULT_PRESET;

export const directOf = (s: Pick<RenderSetupState, 'direct'>): Direct => s.direct ?? INITIAL_DIRECT;

const withDirect = (s: RenderSetupState, patch: Partial<Direct>): RenderSetupState => ({
  ...s,
  direct: { ...directOf(s), ...patch },
});

/** A style tile press: that preset is the one selected. Pure; no request. */
export function setStyle(s: RenderSetupState, preset: StylePreset): RenderSetupState {
  return s.style === preset ? s : { ...s, style: preset };
}

export function setTool(s: RenderSetupState, tool: DirectTool): RenderSetupState {
  return directOf(s).tool === tool ? s : withDirect(s, { tool });
}

/** Tap surface: a tap in the preview (its finish is picked next). */
export function addTap(s: RenderSetupState, tap: Omit<Tap, 'finish'>): RenderSetupState {
  return withDirect(s, { taps: [...directOf(s).taps, { ...tap, finish: null }] });
}

export function setTapFinish(
  s: RenderSetupState,
  index: number,
  finish: TapFinish,
): RenderSetupState {
  const taps = directOf(s).taps;
  if (taps[index] === undefined) return s;
  return withDirect(s, { taps: taps.map((t, i) => (i === index ? { ...t, finish } : t)) });
}

export function removeTap(s: RenderSetupState, index: number): RenderSetupState {
  const taps = directOf(s).taps;
  if (taps[index] === undefined) return s;
  return withDirect(s, { taps: taps.filter((_, i) => i !== index) });
}

export function setInstruction(s: RenderSetupState, text: string): RenderSetupState {
  return withDirect(s, { instruction: text.slice(0, INSTRUCTION_MAX) });
}

export const clampBrush = (v: number): number =>
  Math.round(Math.min(BRUSH_MAX, Math.max(BRUSH_MIN, Number.isFinite(v) ? v : BRUSH_START)));

export function setBrush(s: RenderSetupState, size: number): RenderSetupState {
  return withDirect(s, { brush: clampBrush(size) });
}

export function setBrushMode(s: RenderSetupState, mode: 'paint' | 'erase'): RenderSetupState {
  return withDirect(s, { brushMode: mode });
}

/**
 * Paint mask: one stroke, painted or erased. A stroke on another frame than the mask's (the image changed size)
 * starts the mask again on the new frame. An erase stroke on no mask does nothing.
 */
export function addStroke(s: RenderSetupState, frame: Frame, stroke: MaskStroke): RenderSetupState {
  if (stroke.points.length === 0 || frame.width <= 0 || frame.height <= 0) return s;
  const mask = directOf(s).mask;
  const same =
    mask !== null && mask.frame.width === frame.width && mask.frame.height === frame.height;
  if (!same && stroke.mode === 'erase') return s;
  const strokes = same ? [...mask.strokes, stroke] : [stroke];
  return withDirect(s, { mask: { frame: { width: frame.width, height: frame.height }, strokes } });
}

export function clearMask(s: RenderSetupState): RenderSetupState {
  return directOf(s).mask === null ? s : withDirect(s, { mask: null });
}

/** A new angle: taps and the mask belong to the old angle's image and are dropped; the style and instruction stay. */
export function directForNewAngle(d: Direct | null | undefined): Direct | null {
  if (d == null) return null;
  return { ...d, taps: [], mask: null };
}

/** Whether the mask has anything painted (a mask of erase strokes only, after Clear, has none). */
export const maskPainted = (m: Mask | null): boolean =>
  m !== null && m.strokes.some((k) => k.mode === 'paint');

export type DirectionInputs = {
  style: StylePreset;
  /**
   * The typed instruction, as RenderRequest's `instructions` (null when none). The preset's own sentence is put first
   * by the render job from `style` (server/jobs/handlers/render-provider.ts renderInstruction, S08 Decision 4).
   */
  instructions: string | null;
  direct: {
    fromModel: true;
    taps: {
      at: [number, number];
      frame: { width: number; height: number };
      objectId: string | null;
      surface: string | null;
      point: [number, number, number] | null;
      finish: TapFinish;
    }[];
    instruction: string;
    mask: {
      frame: { width: number; height: number };
      strokes: { mode: 'paint' | 'erase'; size: number; points: [number, number][] }[];
    } | null;
  };
};

/**
 * The style and direction inputs Generate (EZD-1109) stores on the render with renderInputs (alignment.ts). Taps with
 * no finish picked yet are left out; a mask with nothing painted is none.
 */
export function directionInputs(s: Pick<RenderSetupState, 'style' | 'direct'>): DirectionInputs {
  const style = presetOf(s);
  const d = directOf(s);
  const typed = d.instruction.trim();
  return {
    style,
    instructions: typed === '' ? null : typed,
    direct: {
      fromModel: true,
      taps: d.taps
        .filter((t): t is Tap & { finish: TapFinish } => t.finish !== null)
        .map((t) => ({
          at: [t.at[0], t.at[1]],
          frame: { width: t.frame.width, height: t.frame.height },
          objectId: t.objectId,
          surface: t.surface,
          point: t.point === null ? null : [t.point[0], t.point[1], t.point[2]],
          finish: { catalogItemId: t.finish.catalogItemId, name: t.finish.name },
        })),
      instruction: typed,
      mask:
        d.mask !== null && maskPainted(d.mask)
          ? {
              frame: { width: d.mask.frame.width, height: d.mask.frame.height },
              strokes: d.mask.strokes.map((k) => ({
                mode: k.mode,
                size: k.size,
                points: k.points.map((p) => [p[0], p[1]] as [number, number]),
              })),
            }
          : null,
    },
  };
}
