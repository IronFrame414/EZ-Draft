// EZD-1113 (S08 Controls "Rerun with tweak (not in mockup here) | Canvas or 08b | Copies settings into a new setup with
// an edited instruction. | Mockup 08b has 'Regenerate'."; S08b Controls "Regenerate | Reruns with the same settings, or
// opens settings to tweak."; AC-EZD-1113-2 "Rerun ... create[s] a new render with previous_render_id set";
// vault/build/assumptions/EZD-1113.md Settled "Fix, Regenerate, Rerun": "Rerun with tweak: opens S08 setup with the
// settings copied"). The Render view's Change settings opens the editor at ?view=render&rerun=<render>. Once per page's
// setup, the render's settings (GET .../renders/<render>/regenerate) are copied into the setup: its angle (the saved
// view, the site photo, or the unsaved camera with the render's guide image as its still), style, typed instruction,
// tapped finishes and painted mask, its tier picked, and the render as the setup's previousRenderId, on Step 2 (Style)
// so the instruction can be edited. The rerun mark leaves the address once read.
// EZD-3147 (vault/build/assumptions/EZD-3147.md "Rerun of an AI render"): a render that is not a bundle render was made
// on the AI path, so its rerun opens there (its style, instruction and taps are AI settings); a bundle render's rerun
// keeps the setup's path.
import type { ValueStore } from '../../editor/shared/value-store';
import type { RenderTier } from '../../lib/render-settings/registry';
import type { ViewCamera } from '../scene-3d/saved-views';
import { chooseAngle, type Angle, type RenderSetupState } from './angle';
import { INITIAL_DIRECT, INSTRUCTION_MAX, isPreset, type Direct, type MaskStroke, type Tap } from './direct';
import type { Generate } from './generate';
import type { SetupData } from './setup-data';

export const RERUN_PARAM = 'rerun';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The settings the regenerate route answers (server/renders/regenerate.ts RerunSettings). */
export type RerunSettings = {
  renderId: string;
  tier: RenderTier;
  cameraViewId: string | null;
  sitePhotoId: string | null;
  style: string | null;
  instructions: string | null;
  inputs: Record<string, unknown>;
  guideUrl: string | null;
};

/** The render named in the address, or null. */
export function rerunOf(search: string): string | null {
  const id = new URLSearchParams(search).get(RERUN_PARAM);
  return id !== null && UUID.test(id) ? id : null;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v);
const isPair = (v: unknown): v is [number, number] =>
  Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === 'number' && Number.isFinite(n));
const isFrame = (v: unknown): v is { width: number; height: number } =>
  isRecord(v) && typeof v.width === 'number' && typeof v.height === 'number' && v.width > 0 && v.height > 0;

/** The tapped finishes and painted mask stored in the render's inputs (direct.ts directionInputs), as the setup's. */
export function directFromInputs(inputs: Record<string, unknown>, instructions: string | null): Direct {
  const d = isRecord(inputs.direct) ? inputs.direct : {};
  const taps: Tap[] = (Array.isArray(d.taps) ? d.taps : []).flatMap((t): Tap[] => {
    if (!isRecord(t) || !isPair(t.at) || !isFrame(t.frame) || !isRecord(t.finish)) return [];
    const f = t.finish;
    if (typeof f.catalogItemId !== 'string' || typeof f.name !== 'string') return [];
    const point =
      Array.isArray(t.point) && t.point.length === 3 && t.point.every((n) => typeof n === 'number')
        ? ([t.point[0], t.point[1], t.point[2]] as [number, number, number])
        : null;
    return [
      {
        at: [t.at[0], t.at[1]],
        frame: { width: t.frame.width, height: t.frame.height },
        objectId: typeof t.objectId === 'string' ? t.objectId : null,
        surface: typeof t.surface === 'string' ? t.surface : null,
        point,
        finish: { catalogItemId: f.catalogItemId, name: f.name },
      },
    ];
  });
  const m = isRecord(d.mask) ? d.mask : null;
  const strokes: MaskStroke[] =
    m === null || !Array.isArray(m.strokes)
      ? []
      : m.strokes.flatMap((k): MaskStroke[] =>
          isRecord(k) &&
          (k.mode === 'paint' || k.mode === 'erase') &&
          typeof k.size === 'number' &&
          Array.isArray(k.points) &&
          k.points.every(isPair)
            ? [{ mode: k.mode, size: k.size, points: k.points.map((p: [number, number]) => [p[0], p[1]] as const) }]
            : [],
        );
  const typed =
    instructions ?? (typeof d.instruction === 'string' && d.instruction !== '' ? d.instruction : null);
  return {
    ...INITIAL_DIRECT,
    tool: 'type',
    taps,
    instruction: (typed ?? '').slice(0, INSTRUCTION_MAX),
    mask: m !== null && isFrame(m.frame) && strokes.length > 0 ? { frame: m.frame, strokes } : null,
  };
}

/** The unsaved camera stored in the render's inputs (alignment.ts renderInputs), or null. */
function cameraOf(inputs: Record<string, unknown>): ViewCamera | null {
  const c = inputs.camera;
  if (!isRecord(c)) return null;
  const xyz = (v: unknown) =>
    Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === 'number' && Number.isFinite(n));
  if (!xyz(c.position) || !xyz(c.target) || !xyz(c.up) || typeof c.fov !== 'number') return null;
  if (c.mode !== 'orbit' && c.mode !== 'walk' && c.mode !== 'ortho') return null;
  return c as unknown as ViewCamera;
}

/** The render's angle as the setup chooses it; null when its saved view or photo is gone. */
export async function angleOf(s: RerunSettings, data: SetupData): Promise<Angle | null> {
  if (s.cameraViewId !== null) {
    await data.loadViews();
    const v = data.get().views.list.find((x) => x.id === s.cameraViewId);
    return v === undefined ? null : { kind: 'view', cameraViewId: v.id, name: v.name };
  }
  if (s.sitePhotoId !== null) {
    await data.loadPhotos();
    const p = data.get().photos.list.find((x) => x.id === s.sitePhotoId);
    return p === undefined
      ? null
      : {
          kind: 'photo',
          sitePhotoId: p.id,
          name: p.name,
          displayUrl: p.displayUrl,
          createdAt: p.createdAt,
        };
  }
  const camera = cameraOf(s.inputs);
  return camera === null ? null : { kind: 'camera', source: 'model', camera, still: s.guideUrl };
}

/** The setup with the render's settings copied in; the setup as it was when its angle is gone. */
export function rerunSetup(
  s: RenderSetupState,
  settings: RerunSettings,
  angle: Angle | null,
): RenderSetupState {
  if (angle === null) return s;
  const chosen = chooseAngle(s, angle);
  const bundle = settings.inputs.renderKind === 'bundle';
  return {
    ...chosen,
    ...(bundle ? {} : { path: 'ai' as const }),
    step: 'style',
    ...(isPreset(settings.style) ? { style: settings.style } : {}),
    direct: directFromInputs(settings.inputs, settings.instructions),
    previousRenderId: settings.renderId,
  };
}

export type RerunDeps = {
  projectId: string;
  setup: ValueStore<RenderSetupState>;
  data: SetupData;
  generate: Pick<Generate, 'pick'>;
  fetchImpl?: typeof fetch;
  /** The page's address (window.location) and the way it is rewritten (history.replaceState). */
  location?: { search: string; href: string };
  replaceUrl?: (href: string) => void;
};

const done = new WeakSet<ValueStore<RenderSetupState>>();

/** Copies the addressed render's settings into the page's setup, once per setup. Resolves when done (or skipped). */
export async function startRerun(d: RerunDeps): Promise<void> {
  if (done.has(d.setup)) return;
  done.add(d.setup);
  const loc = d.location ?? (typeof window === 'undefined' ? null : window.location);
  if (loc === null) return;
  const renderId = rerunOf(loc.search);
  if (renderId === null) return;
  const url = new URL(loc.href, 'http://localhost');
  url.searchParams.delete(RERUN_PARAM);
  const replace =
    d.replaceUrl ?? ((href: string) => window.history.replaceState(window.history.state, '', href));
  replace(`${url.pathname}${url.search}${url.hash}`);
  const fetchImpl = d.fetchImpl ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  try {
    const res = await fetchImpl(
      `/api/projects/${encodeURIComponent(d.projectId)}/renders/${encodeURIComponent(renderId)}/regenerate`,
      { credentials: 'same-origin', cache: 'no-store' },
    );
    if (res.status !== 200) return;
    const settings = (await res.json()) as RerunSettings;
    const angle = await angleOf(settings, d.data);
    const next = rerunSetup(d.setup.get(), settings, angle);
    if (next === d.setup.get()) return;
    d.setup.set(next);
    d.generate.pick(settings.tier);
  } catch {
    // The setup stays as it was; the member picks the angle as for a new render.
  }
}
