// EZD-1118 (S07 Controls "Render A/B/C | Inspector | Opens Render setup (08) with all options queued from the current
// angle. | Render permission for chosen tier. Angle required. No edit lock needed."; S08 Entry points "iPad Fast render
// button"; AC-EZD-1118-1 "Three renders are queued, one per option"; vault/build/assumptions/EZD-1118.md Settled
// "Render A/B/C", "What Generate queues", "iPad Fast render button"): what the 3D screen hands to the Render setup.
// - `renderRequest`: the ask one press makes: the 3D camera as the angle, the shaded model drawn from it, and for
//   Render A/B/C one entry per option of the open group, each with the model drawn with that option's patches applied
//   and the objects that drawing shows (EZD-1115's object-id pass). `attach` (index.ts) shows the Render tab when one
//   is set; the Render setup takes it (lazy/render-setup/RenderPart.tsx) and clears it.
// - `captureOptions`: shows each option of the group in turn, waits for its frame, reads the frame and runs the id
//   pass, then puts the option shown before back. The camera is not moved, so every option is drawn from one angle.
// - `renderTiersFor`: the tiers the viewer may run (the renders route's GET, which lists only those), read once per
//   project, so the two buttons hide without the permission (S07 Permissions "Controls a user lacks permission for
//   are hidden").
import { createValueStore, type ValueStore } from '../../editor/shared/value-store';
import type { OptionView } from './option-view';
import { viewCameraOf, type ViewCamera } from './saved-views';
import type { Scene3d } from './scene';

export type RenderTierId = 'fast' | 'standard' | 'photoreal';

/** One option queued by Render A/B/C. */
export type RenderRequestOption = {
  readonly id: string;
  readonly label: string;
  /** The shaded model with this option's patches applied, from the angle (a page-local image link); null for none. */
  readonly still: string | null;
  /** The objects that drawing shows, sorted; null when the pass could not run. */
  readonly visibleObjectIds: readonly string[] | null;
};

export type RenderRequest = {
  readonly projectId: string;
  readonly camera: ViewCamera;
  /** The shaded model as the 3D tab showed it at the press. */
  readonly still: string | null;
  /** Render A/B/C: the open group's options, in label order; null for one render of the option shown. */
  readonly options: readonly RenderRequestOption[] | null;
  /** The tier the setup opens with (iPad Fast render); null leaves the setup's own. */
  readonly tier: RenderTierId | null;
};

export const renderRequest: ValueStore<RenderRequest | null> = createValueStore<RenderRequest | null>(null);

/** The grid of picks of the id pass (lazy/render-setup/visible-ids.ts ID_PASS_GRID: the same 40 by 24). */
export const OPTION_PASS_GRID = { cols: 40, rows: 24 } as const;

type Shot = Pick<Scene3d, 'afterFrame' | 'pickObjects'>;

/** The ids under each grid point of the viewport as the scene's camera sees it now; sorted, no repeats. */
export function visibleIdsNow(scene: Pick<Scene3d, 'pickObjects'>): string[] | null {
  try {
    const ids = new Set<string>();
    for (let r = 0; r < OPTION_PASS_GRID.rows; r++) {
      for (let c = 0; c < OPTION_PASS_GRID.cols; c++) {
        const x = ((c + 0.5) / OPTION_PASS_GRID.cols) * 2 - 1;
        const y = 1 - ((r + 0.5) / OPTION_PASS_GRID.rows) * 2;
        for (const hit of scene.pickObjects({ x, y })) ids.add(hit.id);
      }
    }
    return [...ids].sort();
  } catch {
    return null;
  }
}

/** The scene's next frame as a page-local JPEG link (as the Render setup's own still); null when no frame comes. */
export async function sceneStill(scene: Pick<Scene3d, 'afterFrame'>): Promise<string | null> {
  try {
    const frame = await scene.afterFrame((gl) => {
      const src = gl.domElement;
      const c = document.createElement('canvas');
      c.width = src.width;
      c.height = src.height;
      const g = c.getContext('2d');
      if (g === null) throw new Error('scene_3d.still_2d');
      g.drawImage(src, 0, 0);
      return g.getImageData(0, 0, c.width, c.height);
    });
    const c = document.createElement('canvas');
    c.width = frame.width;
    c.height = frame.height;
    c.getContext('2d')?.putImageData(frame, 0, 0);
    const blob = await new Promise<Blob | null>((done) => c.toBlob(done, 'image/jpeg', 0.85));
    return blob === null ? null : URL.createObjectURL(blob);
  } catch {
    return null;
  }
}

export type CaptureDeps = {
  readonly scene: Shot;
  readonly view: Pick<OptionView, 'getChoice' | 'select'>;
  /** The frame read; the tests' stand-in for the canvas. */
  readonly still?: (scene: Pick<Scene3d, 'afterFrame'>) => Promise<string | null>;
};

/**
 * Each option of the open group drawn in turn (the scene follows the option view's model at once, so the next frame
 * is that option's), with its still and visible ids; then the option shown before is shown again. [] with no group.
 */
export async function captureOptions(d: CaptureDeps): Promise<RenderRequestOption[]> {
  const { group, option } = d.view.getChoice();
  if (group === null) return [];
  const still = d.still ?? sceneStill;
  const out: RenderRequestOption[] = [];
  try {
    for (const o of group.options) {
      d.view.select(o.id);
      const image = await still(d.scene);
      out.push({
        id: o.id,
        label: o.data.label,
        still: image,
        visibleObjectIds: visibleIdsNow(d.scene),
      });
    }
  } finally {
    if (option !== null) d.view.select(option.id);
  }
  return out;
}

export type AskDeps = CaptureDeps & {
  readonly projectId: string;
  readonly scene: Shot & Pick<Scene3d, 'navigation'>;
};

/** Render A/B/C: the request with every option of the open group; nothing is asked with no group. */
export async function askRenderOptions(d: AskDeps): Promise<RenderRequest | null> {
  const camera = viewCameraOf(d.scene.navigation.state());
  const shown = d.view.getChoice().option?.id ?? null;
  const options = await captureOptions(d);
  if (options.length === 0) return null;
  const request: RenderRequest = {
    projectId: d.projectId,
    camera,
    still: (options.find((o) => o.id === shown) ?? options[0])?.still ?? null,
    options,
    tier: null,
  };
  renderRequest.set(request);
  return request;
}

/** iPad Fast render: the request for one render of what the 3D tab shows, with Fast selected. */
export async function askFastRender(d: {
  projectId: string;
  scene: Pick<Scene3d, 'afterFrame' | 'navigation'>;
  still?: CaptureDeps['still'];
}): Promise<RenderRequest> {
  const camera = viewCameraOf(d.scene.navigation.state());
  const request: RenderRequest = {
    projectId: d.projectId,
    camera,
    still: await (d.still ?? sceneStill)(d.scene),
    options: null,
    tier: 'fast',
  };
  renderRequest.set(request);
  return request;
}

/**
 * iPad as EZD-1105's rule names it (and the benchmark's budget profile detects it): any iPad user agent, or a Mac
 * with more than one touch point (iPadOS reports Macintosh).
 */
export function isIpad(nav: { userAgent: string; maxTouchPoints?: number }): boolean {
  if (nav.userAgent.includes('iPad')) return true;
  return nav.userAgent.includes('Macintosh') && (nav.maxTouchPoints ?? 0) > 1;
}

export type RenderTiers = {
  get(): readonly RenderTierId[] | null;
  subscribe(listener: () => void): () => void;
  load(): Promise<void>;
};

export function createRenderTiers(projectId: string, fetchImpl?: typeof fetch): RenderTiers {
  const store = createValueStore<readonly RenderTierId[] | null>(null);
  let asked: Promise<void> | null = null;
  return {
    get: store.get,
    subscribe: store.subscribe,
    load() {
      asked ??= (async () => {
        try {
          const res = await (fetchImpl ?? fetch)(
            `/api/projects/${encodeURIComponent(projectId)}/renders`,
            { credentials: 'same-origin', cache: 'no-store' },
          );
          if (!res.ok) throw new Error(`http_${res.status}`);
          const body = (await res.json()) as { tiers: { tier: RenderTierId }[] };
          store.set(body.tiers.map((t) => t.tier));
        } catch {
          // Not known: the buttons stay hidden, and the next ask reads again.
          asked = null;
        }
      })();
      return asked;
    },
  };
}

const perProject = new Map<string, RenderTiers>();

/** The project's tiers the viewer may run, read once for the page. */
export function renderTiersFor(projectId: string): RenderTiers {
  let t = perProject.get(projectId);
  if (t === undefined) {
    t = createRenderTiers(projectId);
    perProject.set(projectId, t);
  }
  return t;
}
