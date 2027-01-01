// EZD-1106 (S08 Controls "Step bar: Angle / Style / Generate" "Shows progress. Click a done step to go back to it. |
// Step 1 shows check and chosen angle name when done. Steps 2 and 3 locked until an angle is chosen.", "Saved view
// tile", "Model view (orbit)", "Current 3D camera · Use", "Site photo drop zone / browse", "Uploaded photo row"; S08
// States "No angle chosen: steps 2 and 3 locked"; AC-EZD-1106-1): the render setup's angle and steps, pure. The setup
// lives in the page only (vault/build/assumptions/EZD-1106.md Open "Setup kept in the page"); EZD-1109's Generate
// sends the angle as RenderRequest's cameraViewId or sitePhotoId, or an unsaved camera in its inputs.
import type { ViewCamera } from '../scene-3d/saved-views';
import type { Alignment } from './alignment';
import { directForNewAngle, type Direct } from './direct';

/** The chosen angle: a saved view, an unsaved camera (Model view or the 3D tab's camera), or a site photo. */
export type Angle =
  | { readonly kind: 'view'; readonly cameraViewId: string; readonly name: string }
  | {
      readonly kind: 'camera';
      /** EZD-3147: or a Cameras panel preset (presets.ts), with its id and name. */
      readonly source: 'model' | 'current3d' | 'preset';
      readonly camera: ViewCamera;
      readonly presetId?: string;
      readonly name?: string;
      /** EZD-1107: the shaded model drawn from this camera when it was chosen (a page-local image link), if any. */
      readonly still?: string | null;
    }
  | {
      readonly kind: 'photo';
      readonly sitePhotoId: string;
      readonly name: string;
      readonly displayUrl: string | null;
      readonly createdAt: string | null;
    };

/**
 * EZD-1118 (S07 Controls "Render A/B/C ... all options queued from the current angle"): one design option queued by
 * Render A/B/C, with the model drawn from the angle with that option's patches applied (the guide image Generate
 * uploads for it) and the objects that drawing shows.
 */
export type QueuedOption = {
  readonly id: string;
  readonly label: string;
  readonly still: string | null;
  readonly visibleObjectIds: readonly string[] | null;
};

export type StepId = 'angle' | 'style' | 'generate';
export const STEPS: readonly StepId[] = ['angle', 'style', 'generate'];

/** done: passed, with a check; current: the one shown; open: may be clicked; locked: not until an angle is chosen. */
export type StepState = 'done' | 'current' | 'open' | 'locked';

export type RenderSetupState = {
  readonly angle: Angle | null;
  readonly step: StepId;
  /** The preview area is the orbitable model view (Model view (orbit)). */
  readonly orbit: boolean;
  /** EZD-1107: the chosen photo's optional Align to model; none until its four corners are dragged. */
  readonly alignment?: Alignment | null;
  /** EZD-1107: the style preset the preview is tinted with (its tiles are EZD-1108's); Daylight until one is picked. */
  readonly style?: string | null;
  /** EZD-1108: Step 2's four ways to direct the render (direct.ts); none until one is used. */
  readonly direct?: Direct | null;
  /** EZD-1113 (S08 Controls "Rerun with tweak"): the render these settings were copied from; Generate sends it as the
   * new render's previous render. Dropped when another angle is chosen (the new render is then a new angle). */
  readonly previousRenderId?: string | null;
  /** EZD-1118: Render A/B/C's options, each rendered on its own at Generate; none for a setup of one option. They
   * were drawn from the angle they came with, so another angle drops them. */
  readonly options?: readonly QueuedOption[] | null;
  /** EZD-3147 (cameras.ts renderPathOf): the AI path (Angle, Style, Generate) when 'ai'; else a bundle render's
   * Cameras panel, Quality and Render. */
  readonly path?: 'bundle' | 'ai';
};

export const INITIAL_SETUP: RenderSetupState = { angle: null, step: 'angle', orbit: false };

/** Each step's state: Steps 2 and 3 are locked until an angle is chosen; Step 1 is done once one is. */
export function stepStates(s: Pick<RenderSetupState, 'angle' | 'step'>): Record<StepId, StepState> {
  const at = STEPS.indexOf(s.step);
  const out = {} as Record<StepId, StepState>;
  STEPS.forEach((id, i) => {
    if (id !== 'angle' && s.angle === null) out[id] = 'locked';
    else if (id === s.step) out[id] = 'current';
    else if (id === 'angle' || i < at) out[id] = 'done';
    else out[id] = 'open';
  });
  return out;
}

/** A step press: a locked step does nothing; any other step is shown. */
export function goToStep(s: RenderSetupState, id: StepId): RenderSetupState {
  if (stepStates(s)[id] === 'locked' || s.step === id) return s;
  return { ...s, step: id };
}

/**
 * Choosing an angle leaves the model view and moves on to Step 2 (Style). EZD-1107: an alignment belongs to its photo,
 * so a new angle drops it. EZD-1108: so do the taps and the mask (drawn on the old angle's image); the style and the
 * typed instruction stay. EZD-1118: Render A/B/C's queued options were drawn from the old angle, so they go too.
 */
export function chooseAngle(s: RenderSetupState, angle: Angle): RenderSetupState {
  const { previousRenderId: _rerun, options: _options, ...rest } = s;
  const next: RenderSetupState = { ...rest, angle, orbit: false, step: 'style', alignment: null };
  return s.direct == null ? next : { ...next, direct: directForNewAngle(s.direct) };
}

/** The key of the angle's own name, where it has none (an unsaved camera). */
export function angleIsUnsaved(a: Angle): a is Extract<Angle, { kind: 'camera' }> {
  return a.kind === 'camera';
}

/** A photo's day as the board writes it ("Oct 2"); '' when unknown. */
export function shortDay(iso: string | null | undefined): string {
  if (!iso) return '';
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return '';
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(at);
}

/**
 * EZD-1118 (Settled "Render A/B/C": "Opens Render setup (S08) with the current 3D camera as the angle (as EZD-1106's
 * 'Current 3D camera Use') and one queued entry per existing option of that group (1 to 3)"; Settled "iPad Fast render
 * button": "Opens setup with the current camera"): the setup after the 3D screen's ask: its camera chosen as the
 * angle, with the options it queued, if any.
 */
export function takeCameraRequest(
  s: RenderSetupState,
  r: { camera: ViewCamera; still: string | null; options: readonly QueuedOption[] | null },
): RenderSetupState {
  const next = chooseAngle(s, {
    kind: 'camera',
    source: 'current3d',
    camera: r.camera,
    still: r.still,
  });
  return r.options === null || r.options.length === 0 ? next : { ...next, options: r.options };
}
