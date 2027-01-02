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
// EZD-1714 (Q-0372; AC-EZD-1714-2, -4): for a company on credits the press first asks what it would use (POST step
// quote, every option's images together). An extra needs the confirm "This render is extra: $N on your next bill" every
// time: the press stops at `confirm` and confirmExtra() runs it with confirmExtra on start and queue (the server refuses
// an extra without it, 409 render_extra_confirm, which also lands here). A trialing company cannot render: `trial`.
// After a press the credits are read again (the tiers answer carries them).
// EZD-3137 (2.5D build spec "Flow of one render" step 2; AC-EZD-3137-2, -4; vault/build/assumptions/EZD-3137.md): with a
// bundle source set (RenderPart: the bundle builder, bundle.ts, loaded by import() at the press), a model angle's press
// is a bundle render: the bundle (model.glb and materials.json) is built once, before any start; each render is started
// with bundle: true, both files go up to its folder's bundle/ through the signed uploads the start answers (with its
// guide image and mask as before), and the queue step (bundle: true) records them before it is queued. A site photo's
// press is not a bundle render.
// EZD-3138 (AC-EZD-3138-2): the bundle's third file, scene.json (the lights, the angle's camera and the output size),
// goes up with the other two through the start's third signed upload, before the queue step.
// EZD-3144 (2.5D build spec "Render worker": "When no worker is online, jobs wait in the queue and the UI says so.";
// AC-EZD-3144-3): the tiers answer's workerWaiting (a Queued bundle render and no worker online) is read with the
// tiers, again after a bundle press, and every waitPollMs while it is true and the Generate area is on screen, so the
// waiting note goes when a worker comes online.
// EZD-3145 (2.5D build spec "Image rules": "Quality levels: Preview (low samples, small size) and Final (full samples,
// 1920 wide or larger)"; AC-EZD-3145-1, -2): a bundle press is at a quality level, Preview or Final (lib/renders/
// quality.ts), picked in the Quality panel in place of the tier cards. `bundle` is true while the press would be a
// bundle render (a bundle source is set and the angle is not a site photo). The bundle source builds scene.json at the
// level's size and samples, and the queue step sends the level. A bundle press still sends the selected tier (the
// server checks Run <tier> renders) but needs no AI model for it.
import { DEFAULT_QUALITY, type RenderQuality } from '../../lib/renders/quality';
import type { RenderCredits } from '../../lib/render-settings/credits';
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
  | { readonly status: 'failed' }
  // EZD-1714: the press would make extra renders; waits for the member's confirm.
  | { readonly status: 'confirm'; readonly extraUsd: number }
  | { readonly status: 'trial' };

export type GenerateState = {
  readonly tiers: {
    readonly status: 'loading' | 'ready' | 'failed';
    readonly list: readonly TierCard[];
  };
  /** The tier picked on a card; null until one is (the selected card is then Standard, else the first). */
  readonly picked: RenderTier | null;
  /** EZD-3145: the quality level of a bundle press. */
  readonly quality: RenderQuality;
  /** EZD-3145: the press would be a bundle render (the Quality panel offers Preview and Final). */
  readonly bundle: boolean;
  readonly count: number;
  readonly result: GenerateResult;
  /**
   * EZD-1104a (Settled "a note shows on the Render screen"): Use local worker first is on and the company's connected
   * worker is offline, so renders run in the cloud. Read with the tiers; absent or false shows no note.
   */
  readonly workerOffline?: boolean;
  /**
   * EZD-3144: the project has a Queued bundle render and the company has no worker online, so it waits for one. Shown in
   * place of the workerOffline note.
   */
  readonly workerWaiting?: boolean;
  /**
   * EZD-2240 (AC-EZD-2240-3): with workerWaiting, the member may open Settings > Render worker (settings_render_models),
   * so the note links there. Absent or false: the note as before.
   */
  readonly workerSetupLink?: boolean;
  /** EZD-1714: the company's credits (absent: not on credits, as Worth Properties). */
  readonly credits?: RenderCredits;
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
  /** EZD-1714: the member confirmed the extra charge of this press. */
  confirmExtra?: boolean;
  /** EZD-3137: a bundle render; sent only for one. */
  bundle?: boolean;
};

/** EZD-3137: a bundle's files' bytes; EZD-3138: with scene.json. */
export type BundleBytes = {
  readonly gltf: Uint8Array;
  readonly materials: Uint8Array;
  readonly scene: Uint8Array;
};

/** EZD-3137: builds the press's bundle from the model as it is now; EZD-3145: at the press's quality level. */
export type BundleSource = (quality: RenderQuality) => Promise<BundleBytes>;

type MaskInput = NonNullable<DirectionInputs['direct']['mask']>;

/** The mask image: white where painted (change), black elsewhere (keep), at the mask frame's size. */
export type MaskImager = (mask: MaskInput) => Promise<Blob>;

export type Generate = {
  get(): GenerateState;
  subscribe(listener: () => void): () => void;
  loadTiers(): Promise<void>;
  pick(tier: RenderTier): void;
  /** EZD-3145: picks a bundle press's quality level. */
  pickQuality(quality: RenderQuality): void;
  setCount(n: number): void;
  /** The Generate press; resolves when the renders are queued, the press failed or it waits for the extra confirm. */
  run(): Promise<void>;
  /** EZD-1714: the member confirmed "This render is extra: $N on your next bill"; runs the press with it. */
  confirmExtra(): Promise<void>;
  /** EZD-1714: the member did not confirm; nothing is sent. */
  cancelExtra(): void;
  /** Where the press reads the design option shown in 3D (the page's latest feature context). */
  setDesignOption(read: () => string | null): void;
  /** EZD-1115: where the press reads the objects the angle shows (the page's latest scene and model). */
  setVisibleIds(read: (s: RenderSetupState) => string[]): void;
  /** EZD-3137: where a model angle's press gets its bundle; null for none (no bundle render). */
  setBundle(source: BundleSource | null): void;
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
  /** EZD-3137: the bundle source; without it (and before setBundle) no press is a bundle render. */
  bundle?: BundleSource | null;
  /** EZD-3144: how often workerWaiting is read again while it is true (default WAIT_POLL_MS). */
  waitPollMs?: number;
};

/** EZD-3144: the renders list's pace (renders-list.ts POLL_MS). */
export const WAIT_POLL_MS = 5000;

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
  bundleUpload?: { gltf: SignedUpload; materials: SignedUpload; scene: SignedUpload };
};

// The tiers route's answer (tiers.ts readTiers reads the same; EZD-1104a also takes workerOffline from it, one request).
async function readTierAnswer(
  projectId: string,
  fetchImpl: typeof fetch,
): Promise<{
  tiers: TierCard[];
  workerOffline?: boolean;
  workerWaiting?: boolean;
  workerSetupLink?: boolean;
  credits?: RenderCredits;
}> {
  const res = await fetchImpl(`/api/projects/${encodeURIComponent(projectId)}/renders`, {
    credentials: 'same-origin',
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`http_${res.status}`);
  return (await res.json()) as {
    tiers: TierCard[];
    workerOffline?: boolean;
    workerWaiting?: boolean;
    workerSetupLink?: boolean;
    credits?: RenderCredits;
  };
}

/** EZD-1714: a refused press that needs the extra confirm (409 render_extra_confirm { extraUsd }). */
class ExtraConfirm extends Error {
  constructor(readonly extraUsd: number) {
    super('render_extra_confirm');
  }
}

async function refusal(res: Response): Promise<Error> {
  if (res.status === 409) {
    const body = (await res.json().catch(() => null)) as {
      error?: { code?: string };
      extraUsd?: number;
    } | null;
    if (body?.error?.code === 'render_extra_confirm')
      return new ExtraConfirm(Number(body.extraUsd ?? 0));
  }
  if (res.status === 403) {
    const body = (await res.json().catch(() => null)) as { error?: { code?: string } } | null;
    if (body?.error?.code === 'render_trial') return new Error('render_trial');
  }
  return new Error(`http_${res.status}`);
}

export function createGenerate(d: GenerateDeps): Generate {
  let state: GenerateState = {
    tiers: { status: 'loading', list: [] },
    picked: null,
    quality: DEFAULT_QUALITY,
    bundle: false,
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
  // EZD-3144: the waiting note's re-read, only while it shows and someone is subscribed.
  const waitPollMs = d.waitPollMs ?? WAIT_POLL_MS;
  let subscribers = 0;
  let waitTimer: ReturnType<typeof setTimeout> | null = null;
  const stopWaitPoll = () => {
    if (waitTimer !== null) clearTimeout(waitTimer);
    waitTimer = null;
  };
  const scheduleWaitPoll = () => {
    stopWaitPoll();
    if (state.workerWaiting === true && subscribers > 0) {
      waitTimer = setTimeout(() => {
        waitTimer = null;
        void refreshAnswer();
      }, waitPollMs);
    }
  };
  let designOption = d.designOptionId ?? (() => null);
  let visibleIds: ((s: RenderSetupState) => string[]) | null = null;
  let bundleSource: BundleSource | null = d.bundle ?? null;
  // EZD-3145: whether the press would be a bundle render, kept in the state as the angle or the source changes.
  const bundleNow = () => bundleSource !== null && d.setup.get().angle?.kind !== 'photo';
  const syncBundle = () => {
    const bundle = bundleNow();
    if (bundle !== state.bundle) set({ bundle });
  };
  state = { ...state, bundle: bundleNow() };
  d.setup.subscribe(syncBundle);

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
    subscribe(l) {
      const off = listeners.add(l);
      subscribers += 1;
      if (subscribers === 1) scheduleWaitPoll();
      let on = true;
      return () => {
        if (!on) return;
        on = false;
        off();
        subscribers -= 1;
        if (subscribers === 0) stopWaitPoll();
      };
    },
    async loadTiers() {
      set({ tiers: { ...state.tiers, status: 'loading' } });
      try {
        const answer = await readTierAnswer(d.projectId, fetchImpl);
        set({
          tiers: { status: 'ready', list: answer.tiers },
          workerOffline: answer.workerOffline === true,
          workerWaiting: answer.workerWaiting === true,
          workerSetupLink: answer.workerSetupLink === true,
          ...(answer.credits === undefined ? {} : { credits: answer.credits }),
        });
      } catch {
        set({ tiers: { ...state.tiers, status: 'failed' } });
      }
      scheduleWaitPoll();
    },
    setDesignOption(read) {
      designOption = read;
    },
    setVisibleIds(read) {
      visibleIds = read;
    },
    setBundle(source) {
      bundleSource = source;
      syncBundle();
    },
    pick(tier) {
      if (state.picked !== tier) set({ picked: tier });
    },
    pickQuality(quality) {
      if (state.quality !== quality) set({ quality });
    },
    setCount(n) {
      const count = clampCount(n);
      if (count !== state.count) set({ count });
    },
    run: () => press(false),
    confirmExtra: () => press(true),
    cancelExtra() {
      if (state.result.status === 'confirm') set({ result: { status: 'idle' } });
    },
  };

  async function press(confirmExtra: boolean): Promise<void> {
    if (state.result.status === 'sending') return;
    const s = d.setup.get();
    const card = selectedTier(state.tiers.list, state.picked);
    // EZD-3145: a bundle press (rendered by the worker) needs no AI model for its tier.
    const willBundle = bundleSource !== null && (s.angle?.kind === 'view' || s.angle?.kind === 'camera');
    if (s.angle === null || card === null || (!card.hasModel && !willBundle)) return;
    if (state.credits?.mode === 'trial') {
      set({ result: { status: 'trial' } });
      return;
    }
    set({ result: { status: 'sending' } });
    try {
      const options = Math.max(1, (s.options ?? []).length);
      // EZD-1714: what the press would use; an extra stops here for the confirm, every time.
      if (state.credits?.mode === 'credits' && !confirmExtra) {
        const quoteRes = await fetchImpl(
          base,
          post({ step: 'quote', tier: card.tier, count: clampCount(state.count) * options }),
        );
        if (!quoteRes.ok) throw await refusal(quoteRes);
        const { quote } = (await quoteRes.json()) as {
          quote: { mode: string; extraCount?: number; extraUsd?: number };
        };
        if (quote.mode === 'trial') throw new Error('render_trial');
        if ((quote.extraCount ?? 0) > 0) throw new ExtraConfirm(Number(quote.extraUsd ?? 0));
      }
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
      // EZD-3137: a model angle's bundle, built once before anything is started.
      const quality = state.quality;
      const bundle = bundleSource !== null && willBundle ? await bundleSource(quality) : null;
      const ready: { body: StartBody; guide: Blob | null }[] = [];
      for (const r of runs) {
        const made = startBody(s, {
          tier: card.tier,
          count: state.count,
          designOptionId: r.designOptionId,
          guide: r.url !== null,
          visibleObjectIds: r.visibleObjectIds,
        });
        if (made === null) throw new Error('render_setup.no_angle');
        const withBundle: StartBody = bundle === null ? made : { ...made, bundle: true };
        const body = confirmExtra ? { ...withBundle, confirmExtra: true } : withBundle;
        ready.push({ body, guide: r.url === null ? null : await (await fetchImpl(r.url)).blob() });
      }
      const maskInput = directionInputs(s).direct.mask;
      const mask = maskInput === null ? null : await (d.maskImage ?? canvasMaskImage)(maskInput);
      const retry = d.retryDelaysMs !== undefined ? { retryDelaysMs: d.retryDelaysMs } : {};
      const started: Started[][] = [];
      for (const { body, guide } of ready) {
        const startRes = await fetchImpl(base, post(body));
        if (!startRes.ok) throw await refusal(startRes);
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
          if (bundle !== null) {
            if (!r.bundleUpload) throw new Error('render_setup.bundle_upload');
            await uploadFile(r.bundleUpload.gltf, new Blob([bundle.gltf as BlobPart]), {
              contentType: 'model/gltf-binary',
              fetchImpl,
              ...retry,
            });
            await uploadFile(r.bundleUpload.materials, new Blob([bundle.materials as BlobPart]), {
              contentType: 'application/json',
              fetchImpl,
              ...retry,
            });
            await uploadFile(r.bundleUpload.scene, new Blob([bundle.scene as BlobPart]), {
              contentType: 'application/json',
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
          post({
            step: 'queue',
            renderIds: renders.map((r) => r.id),
            mask: mask !== null,
            ...(confirmExtra ? { confirmExtra: true } : {}),
            ...(bundle !== null ? { bundle: true, quality } : {}),
          }),
        );
        if (!queueRes.ok) throw await refusal(queueRes);
      }
      set({ result: { status: 'queued', renderNos: started.flat().map((r) => r.renderNo) } });
      // EZD-1714: the balance moved; read the credits again (a failed read keeps the old ones). EZD-3144: a bundle
      // render may now wait for a worker; read the waiting note again.
      if (state.credits !== undefined || bundle !== null) await refreshAnswer();
    } catch (e) {
      if (e instanceof ExtraConfirm) set({ result: { status: 'confirm', extraUsd: e.extraUsd } });
      else if (e instanceof Error && e.message === 'render_trial')
        set({ result: { status: 'trial' } });
      else set({ result: { status: 'failed' } });
    }
  }

  async function refreshAnswer(): Promise<void> {
    try {
      const answer = await readTierAnswer(d.projectId, fetchImpl);
      if (answer.credits !== undefined) set({ credits: answer.credits });
      if (Array.isArray(answer.tiers)) {
        set({
          workerOffline: answer.workerOffline === true,
          workerWaiting: answer.workerWaiting === true,
          workerSetupLink: answer.workerSetupLink === true,
        });
      }
    } catch {
      /* the old balance and notes stay until the next read */
    }
    scheduleWaitPoll();
  }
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
