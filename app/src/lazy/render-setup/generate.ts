// EZD-1109 (S08 Controls "Generate · [$ estimate] | Inspector, primary | Queues the render job with angle, model
// version, option, style, direction inputs, tier. One image per run unless the instruction asks for more. | Disabled
// until an angle is chosen. Hidden without the tier's permission. No spending block."; S08 States "Offline: setup
// viewable; Generate disabled", "Allowance used up: ... Generate stays enabled"; AC-EZD-1109-2 "Generate is disabled
// until an angle is chosen and, when pressed, queues one render whose inputs hold all four directions' data";
// vault/build/assumptions/EZD-1109.md Settled "Current option", "Tier with no model set"; EZD-1108 Settled "Render setup
// storage": "mask and guide images upload at Generate"; EZD-1101 Settled "Storage"). The Quality and Generate state of
// one page's setup, and the Generate press:
// 1. POST step start: the renders are made pending with no job, with signed uploads for the guide image and mask.
// 2. The guide image (the image the preview shows for a model angle: a saved view's thumbnail or the still drawn when
//    the camera was chosen; a site photo uploads none, its display copy guides the job) and the mask (the painted
//    strokes drawn white on black at the image's size) go up to each render's folder.
// 3. POST step queue: each render's mask is set and it is queued.
// EZD-1115 (Settled "visible_object_ids at request"): the start step also sends the ids the angle shows
// (visible-ids.ts), read at the press; the server keeps the project's own.
// EZD-1118 (AC-EZD-1118-1 "Three renders are queued, one per option"; vault/build/assumptions/EZD-1118.md Settled "What
// Generate queues": "One render per option per image (count N gives options × N rows). Each has its design_option_id,
// a guide image drawn with that option's delta applied, and its own visible_object_ids"): with options queued by
// Render A/B/C (angle.ts `options`), the press runs steps 1 to 3 once per option, each with that option's id, its own
// drawing as the guide image and its own visible ids. Every option is started and uploaded before any is queued, so a
// failed start queues nothing.
import type { ValueStore } from '../../editor/shared/value-store';
import { createListeners } from '../../editor/shared/value-store';
import type { RenderTier } from '../../lib/render-settings/registry';
import { uploadFile, type SignedUpload } from '../../lib/storage/upload';
import type { RenderSetupState } from './angle';
import { directionInputs, type DirectionInputs } from './direct';
import { setupInputs } from './inputs';
import type { SetupData } from './setup-data';
import { clampCount, selectedTier, type TierCard } from './tiers';

export type GenerateResult =
  | { readonly status: 'idle' }
  | { readonly status: 'sending' }
  | { readonly status: 'queued'; readonly renderNos: readonly number[] }
  | { readonly status: 'failed' };

export type GenerateState = {
  readonly tiers: {
    readonly status: 'loading' | 'ready' | 'failed';
    readonly list: readonly TierCard[];
  };
  /** The tier picked on a card; null until one is (the selected card is then Standard, else the first). */
  readonly picked: RenderTier | null;
  readonly count: number;
  readonly result: GenerateResult;
  /**
   * EZD-1104a (Settled "a note shows on the Render screen"): Use local worker first is on and the company's connected
   * worker is offline, so renders run in the cloud. Read with the tiers; absent or false shows no note.
   */
  readonly workerOffline?: boolean;
};

export type StartBody = {
  step: 'start';
  tier: RenderTier;
  count: number;
  cameraViewId: string | null;
  sitePhotoId: string | null;
  designOptionId: string | null;
  style: string;
  instructions: string | null;
  inputs: Record<string, unknown>;
  guide: boolean;
  mask: boolean;
  /** EZD-1113: Rerun with tweak's source render; sent only for a rerun. */
  previousRenderId?: string;
  /** EZD-1115: the objects the angle shows; sent when the page can tell. */
  visibleObjectIds?: string[];
};

type MaskInput = NonNullable<DirectionInputs['direct']['mask']>;

/** The mask image: white where painted (change), black elsewhere (keep), at the mask frame's size. */
export type MaskImager = (mask: MaskInput) => Promise<Blob>;

export type Generate = {
  get(): GenerateState;
  subscribe(listener: () => void): () => void;
  loadTiers(): Promise<void>;
  pick(tier: RenderTier): void;
  setCount(n: number): void;
  /** The Generate press; resolves when the renders are queued or the press failed. */
  run(): Promise<void>;
  /** Where the press reads the design option shown in 3D (the page's latest feature context). */
  setDesignOption(read: () => string | null): void;
  /** EZD-1115: where the press reads the objects the angle shows (the page's latest scene and model). */
  setVisibleIds(read: (s: RenderSetupState) => string[]): void;
};

export type GenerateDeps = {
  projectId: string;
  setup: ValueStore<RenderSetupState>;
  data: SetupData;
  /** The design option shown in 3D (EZD-1010), null for none. */
  designOptionId?: () => string | null;
  fetchImpl?: typeof fetch;
  maskImage?: MaskImager;
  retryDelaysMs?: readonly number[];
};

/**
 * render.inputs holds at most 65,536 bytes as the database writes it (20261206220000_render.sql; jsonb text puts a
 * space after every comma and colon, under 1.5 times the compact form), so the compact form is kept to 32,000.
 */
export const INPUTS_MAX_BYTES = 32_000;

const bytesOf = (v: unknown): number => new TextEncoder().encode(JSON.stringify(v)).length;

type StrokeInput = MaskInput['strokes'][number];

/** A stroke's points in whole frame pixels, dropping each point closer than `min` to the last kept; the ends stay. */
function thinStroke(k: StrokeInput, min: number): StrokeInput {
  const points: [number, number][] = [];
  k.points.forEach((p, i) => {
    const q: [number, number] = [Math.round(p[0]), Math.round(p[1])];
    const last = points[points.length - 1];
    if (last === undefined) points.push(q);
    else if (i === k.points.length - 1) {
      if (last[0] !== q[0] || last[1] !== q[1]) points.push(q);
    } else if (Math.hypot(q[0] - last[0], q[1] - last[1]) >= min) points.push(q);
  });
  return { mode: k.mode, size: k.size, points };
}

/**
 * The setup's inputs, with the mask's stroke points thinned so the whole fits INPUTS_MAX_BYTES: first to a quarter of
 * each stroke's brush size (no visible change), then coarser, doubling, until it fits. A mask of so many strokes that
 * even two points each do not fit keeps its frame and the stroke count only (`strokesOmitted`). The uploaded mask.png
 * is always drawn from the full strokes, so the render itself never changes.
 */
export function boundedInputs(inputs: Record<string, unknown>): Record<string, unknown> {
  const direct = inputs.direct as DirectionInputs['direct'] | undefined;
  const mask = direct?.mask ?? null;
  if (direct === undefined || mask === null) return inputs;
  const withStrokes = (strokes: StrokeInput[], extra: Record<string, unknown> = {}) => ({
    ...inputs,
    direct: { ...direct, mask: { frame: mask.frame, strokes, ...extra } },
  });
  const longest = Math.hypot(mask.frame.width, mask.frame.height);
  for (let factor = 0.25; ; factor *= 2) {
    const out = withStrokes(mask.strokes.map((k) => thinStroke(k, Math.max(1, k.size * factor))));
    if (bytesOf(out) <= INPUTS_MAX_BYTES) return out;
    if (mask.strokes.every((k) => k.size * factor > longest)) break;
  }
  return withStrokes([], { strokesOmitted: mask.strokes.length });
}

/** What the start step sends for the setup as it is; null with no angle. */
export function startBody(
  s: RenderSetupState,
  o: {
    tier: RenderTier;
    count: number;
    designOptionId: string | null;
    guide: boolean;
    visibleObjectIds?: readonly string[] | null;
  },
): StartBody | null {
  const angle = s.angle;
  if (angle === null) return null;
  const dir = directionInputs(s);
  return {
    step: 'start',
    tier: o.tier,
    count: clampCount(o.count),
    cameraViewId: angle.kind === 'view' ? angle.cameraViewId : null,
    sitePhotoId: angle.kind === 'photo' ? angle.sitePhotoId : null,
    designOptionId: o.designOptionId,
    style: dir.style,
    instructions: dir.instructions,
    inputs: boundedInputs(setupInputs(s)),
    guide: o.guide,
    mask: dir.direct.mask !== null,
    ...(s.previousRenderId == null ? {} : { previousRenderId: s.previousRenderId }),
    ...(o.visibleObjectIds == null ? {} : { visibleObjectIds: [...o.visibleObjectIds] }),
  };
}

/** The canvas mask image (browser only). */
export const canvasMaskImage: MaskImager = (mask) =>
  new Promise((resolve, reject) => {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(mask.frame.width));
    c.height = Math.max(1, Math.round(mask.frame.height));
    const g = c.getContext('2d');
    if (g === null) {
      reject(new Error('render_setup.mask_2d'));
      return;
    }
    g.fillStyle = '#000';
    g.fillRect(0, 0, c.width, c.height);
    g.lineCap = 'round';
    g.lineJoin = 'round';
    for (const k of mask.strokes) {
      const colour = k.mode === 'paint' ? '#fff' : '#000';
      g.strokeStyle = colour;
      g.fillStyle = colour;
      g.lineWidth = k.size;
      const [first, ...rest] = k.points;
      if (first === undefined) continue;
      if (rest.length === 0) {
        g.beginPath();
        g.arc(first[0], first[1], k.size / 2, 0, Math.PI * 2);
        g.fill();
        continue;
      }
      g.beginPath();
      g.moveTo(first[0], first[1]);
      for (const p of rest) g.lineTo(p[0], p[1]);
      g.stroke();
    }
    c.toBlob(
      (b) => (b === null ? reject(new Error('render_setup.mask_png')) : resolve(b)),
      'image/png',
    );
  });

const post = (body: unknown): RequestInit => ({
  method: 'POST',
  credentials: 'same-origin',
  cache: 'no-store',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

type Started = {
  id: string;
  renderNo: number;
  guideUpload?: SignedUpload;
  maskUpload?: SignedUpload;
};

// The tiers route's answer (tiers.ts readTiers reads the same; EZD-1104a also takes workerOffline from it, one request).
async function readTierAnswer(
  projectId: string,
  fetchImpl: typeof fetch,
): Promise<{ tiers: TierCard[]; workerOffline?: boolean }> {
  const res = await fetchImpl(`/api/projects/${encodeURIComponent(projectId)}/renders`, {
    credentials: 'same-origin',
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`http_${res.status}`);
  return (await res.json()) as { tiers: TierCard[]; workerOffline?: boolean };
}

export function createGenerate(d: GenerateDeps): Generate {
  let state: GenerateState = {
    tiers: { status: 'loading', list: [] },
    picked: null,
    count: 1,
    result: { status: 'idle' },
  };
  const listeners = createListeners();
  const set = (next: Partial<GenerateState>) => {
    state = { ...state, ...next };
    listeners.notify();
  };
  const fetchImpl = d.fetchImpl ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const base = `/api/projects/${encodeURIComponent(d.projectId)}/renders`;
  let designOption = d.designOptionId ?? (() => null);
  let visibleIds: ((s: RenderSetupState) => string[]) | null = null;

  // The image the preview shows for a model angle (a saved view's thumbnail is read again for a live link).
  async function guideUrl(s: RenderSetupState): Promise<string | null> {
    const angle = s.angle;
    if (angle === null || angle.kind === 'photo') return null;
    if (angle.kind === 'camera') return angle.still ?? null;
    await d.data.loadViews();
    return d.data.get().views.list.find((v) => v.id === angle.cameraViewId)?.thumbUrl ?? null;
  }

  const g: Generate = {
    get: () => state,
    subscribe: (l) => listeners.add(l),
    async loadTiers() {
      set({ tiers: { ...state.tiers, status: 'loading' } });
      try {
        const answer = await readTierAnswer(d.projectId, fetchImpl);
        set({
          tiers: { status: 'ready', list: answer.tiers },
          workerOffline: answer.workerOffline === true,
        });
      } catch {
        set({ tiers: { ...state.tiers, status: 'failed' } });
      }
    },
    setDesignOption(read) {
      designOption = read;
    },
    setVisibleIds(read) {
      visibleIds = read;
    },
    pick(tier) {
      if (state.picked !== tier) set({ picked: tier });
    },
    setCount(n) {
      const count = clampCount(n);
      if (count !== state.count) set({ count });
    },
    async run() {
      if (state.result.status === 'sending') return;
      const s = d.setup.get();
      const card = selectedTier(state.tiers.list, state.picked);
      if (s.angle === null || card === null || !card.hasModel) return;
      set({ result: { status: 'sending' } });
      try {
        const seen = () => (visibleIds === null ? null : visibleIds(s));
        // EZD-1118: one run per queued option; else one run of the option shown in 3D.
        const queued = s.options ?? [];
        const runs =
          queued.length > 0
            ? queued.map((o) => ({
                designOptionId: o.id as string | null,
                url: o.still,
                visibleObjectIds: o.visibleObjectIds ?? seen(),
              }))
            : [{ designOptionId: designOption(), url: await guideUrl(s), visibleObjectIds: seen() }];
        const ready: { body: StartBody; guide: Blob | null }[] = [];
        for (const r of runs) {
          const body = startBody(s, {
            tier: card.tier,
            count: state.count,
            designOptionId: r.designOptionId,
            guide: r.url !== null,
            visibleObjectIds: r.visibleObjectIds,
          });
          if (body === null) throw new Error('render_setup.no_angle');
          ready.push({ body, guide: r.url === null ? null : await (await fetchImpl(r.url)).blob() });
        }
        const maskInput = directionInputs(s).direct.mask;
        const mask = maskInput === null ? null : await (d.maskImage ?? canvasMaskImage)(maskInput);
        const retry = d.retryDelaysMs !== undefined ? { retryDelaysMs: d.retryDelaysMs } : {};
        const started: Started[][] = [];
        for (const { body, guide } of ready) {
          const startRes = await fetchImpl(base, post(body));
          if (!startRes.ok) throw new Error(`http_${startRes.status}`);
          const { renders } = (await startRes.json()) as { renders: Started[] };
          for (const r of renders) {
            if (guide !== null && r.guideUpload) {
              await uploadFile(r.guideUpload, guide, {
                contentType: guide.type || 'image/png',
                fetchImpl,
                ...retry,
              });
            }
            if (mask !== null && r.maskUpload) {
              await uploadFile(r.maskUpload, mask, {
                contentType: 'image/png',
                fetchImpl,
                ...retry,
              });
            }
          }
          started.push(renders);
        }
        // One queue step per option (the step takes one press's images, 1 to 4).
        for (const renders of started) {
          const queueRes = await fetchImpl(
            base,
            post({ step: 'queue', renderIds: renders.map((r) => r.id), mask: mask !== null }),
          );
          if (!queueRes.ok) throw new Error(`http_${queueRes.status}`);
        }
        set({ result: { status: 'queued', renderNos: started.flat().map((r) => r.renderNo) } });
      } catch {
        set({ result: { status: 'failed' } });
      }
    },
  };
  return g;
}

// One per page's setup store.
const perSetup = new WeakMap<ValueStore<RenderSetupState>, Generate>();

export function generateFor(
  projectId: string,
  setup: ValueStore<RenderSetupState>,
  data: SetupData,
): Generate {
  let g = perSetup.get(setup);
  if (g === undefined) {
    g = createGenerate({ projectId, setup, data });
    perSetup.set(setup, g);
    void g.loadTiers();
  }
  return g;
}
