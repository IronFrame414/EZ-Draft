'use client';
// EZD-901b (S11 Canvas; 11 rules 5, 7; AC-EZD-901b-1, AC-EZD-901b-2; vault/build/assumptions/EZD-901b.md Settled
// "Loading and the worker"): once the plan is up the editor reads the project's references; only when one is ready
// or converting does the reference lazy module (the worker pool, the job watch, the drawing) load and do its part.
// A project with no reference loads nothing more (11 Budgets editor download). This file stays small: one read, one
// tiny status store the status bar reads.
// EZD-902 (S03 "Overlay: Architect DXF"; vault/build/assumptions/EZD-902.md Settled "S03 Overlay row"): while a
// ready reference is drawn, the left panel's Overlays section shows its Architect DXF row (`layers.setReference`).
// EZD-904 (S11 Entry points "Left rail Reference tool (Shift+R)", Layout, Controls; vault/build/assumptions/EZD-904.md
// Settled "Reference mode shell", "View state"): while a reference is drawn the rail shows the Reference button, which
// turns reference mode on and off; in the mode the left panel is the reference panel (the lazy module's) and the
// status bar adds File and Layers. The mode's view state (layer eyes, colours, snaps, opacity, EZ model eye) is made
// once the module is in and lives as long as the editor page (the device session).
// EZD-903 (S11 Decisions 2; S11 Permissions): with Upload references (`canAlign`) the panel's Files tab can align the
// reference (pick through the plan, save through the alignment route) and choose its floor (`floors`).
// EZD-907 (S11 Markup tools; vault/build/assumptions/EZD-907.md Settled "Live updates", "Markup tab and This project
// row"): the reference's markup store is made with the view state; in reference mode the panel gets its Markup tab and
// row, and `markupLayer` draws the markup and its tool bar over the plan (the feature passes the edit lock).
// EZD-909b (S11 Layout "Inspector: Reference version; Current vs Compared selects; change summary; Changes list";
// S11 Chip): in reference mode the inspector is the reference diff view (`inspector`) once the drawn reference has a
// second ready version to compare with (one version keeps the plan's own inspector), and the markup layer is joined
// by the "Show Arch rev {X} changes" chip and the change tags; both share one diff store, made with the module.
// EZD-911: the reference module chooses what the inspector place holds (lazy/reference/ReferenceInspector.tsx).
import { useCallback, useEffect, useMemo, useState, type ReactElement } from 'react';
import { lazyModule } from '../../lib/lazy/lazy-module';
import { withScreenMessages } from '../../lib/messages/screen-messages';
import type { MarkupLock, ReferenceListing, ReferencePartPlan } from '../../lazy/reference';
import type { ModelStore } from '../model/model-store';
import type { LayerSetting } from '../layers/layer-setting';
import type { FloorChoice } from '../floors/floors';
import type { PlanController } from './controller';

// The module brings its own messages (screen "reference"), so a page without a reference sends none of them.
export const referenceModule = lazyModule(() =>
  withScreenMessages(
    import('../../lib/messages/screens/reference.messages'),
    import('../../lazy/reference'),
  ),
);

/** The unit names the conversion writes (reference_drawing.units). */
export const REFERENCE_UNITS = [
  'inches',
  'feet',
  'millimeters',
  'centimeters',
  'meters',
  'unitless',
] as const;

export type ReferenceStatus = { units: string; loading: { n: number; m: number } | null } | null;
export type ReferenceStatusStore = {
  get(): ReferenceStatus;
  set(next: ReferenceStatus): void;
  subscribe(listener: () => void): () => void;
};

export function createReferenceStatus(): ReferenceStatusStore {
  let value: ReferenceStatus = null;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set(next) {
      value = next;
      for (const l of [...listeners]) l();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

// The server answers only what its own read returned, so the editor checks the shape alone (no schema library in
// the editor's download).
function listingOf(body: unknown): ReferenceListing | null {
  const b = body as { references?: unknown; converting?: unknown } | null;
  if (!b || !Array.isArray(b.references) || !Array.isArray(b.converting)) return null;
  // EZD-908: isCurrent kept, so the part draws the current version.
  const references = b.references.flatMap(
    (r: { id?: unknown; status?: unknown; isCurrent?: unknown; referenceId?: unknown }) =>
      typeof r?.id === 'string' && (r.status === 'ready' || r.status === 'failed')
        ? [
            {
              id: r.id,
              status: r.status as 'ready' | 'failed',
              ...(r.isCurrent === false ? { isCurrent: false } : {}),
              // EZD-909b: the reference the version belongs to.
              ...(typeof r.referenceId === 'string' ? { referenceId: r.referenceId } : {}),
            },
          ]
        : [],
  );
  const converting = b.converting.flatMap((j: { jobId?: unknown }) =>
    typeof j?.jobId === 'string' ? [{ jobId: j.jobId }] : [],
  );
  return { references, converting };
}

async function readListing(projectId: string): Promise<ReferenceListing | null> {
  const res = await fetch(`/api/projects/${projectId}/references`, {
    credentials: 'same-origin',
    cache: 'no-store',
  });
  if (res.status !== 200) return null;
  return listingOf(await res.json());
}

/** Whether the listing has anything to draw or watch; only then is the reference module loaded. */
export function needsReferenceModule(l: ReferenceListing | null): boolean {
  return l !== null && (l.references.some((r) => r.status === 'ready') || l.converting.length > 0);
}

// The reference's test hook goes up with the plan's (`__ezdraftPlan`, put up only where the page turns dev hooks on).
const planHookUp = () => typeof window !== 'undefined' && '__ezdraftPlan' in window;

export type ReferenceDrawing = {
  part: ReactElement | null;
  status: ReferenceStatusStore;
  statusItems: ReactElement | null;
  // EZD-904: a ready reference is drawn (the rail shows Reference); reference mode is on, and its turn on or off.
  drawn: boolean;
  mode: boolean;
  setMode: (on: boolean) => void;
  // EZD-904: the reference panel, in the left panel's place while the mode is on.
  panel: ReactElement | null;
  // EZD-907: the markup layer over the plan while the mode is on, given the viewer's edit lock.
  markupLayer: ((lock: MarkupLock) => ReactElement) | null;
  // EZD-909b: the reference diff view in the inspector's place while the mode is on. EZD-911: with one version, Send
  // markup back alone (with Export).
  inspector: ReactElement | null;
};

export function useReferenceDrawing(o: {
  projectId: string;
  plan:
    | (ReferencePartPlan &
        Pick<
          PlanController,
          | 'referenceStats'
          | 'pickPoint'
          | 'pickPress'
          | 'handle'
          | 'onPlanClick'
          | 'referenceEntityAt'
        >)
    | null;
  layers?: Pick<LayerSetting, 'setReference'> | null;
  // EZD-904: the model whose objects the EZ model row counts.
  store?: Pick<ModelStore, 'getState' | 'subscribe'> | null;
  // EZD-903: the viewer holds Upload references; the open floor. EZD-910: also Keep / Accept in the diff view.
  canAlign?: boolean;
  // EZD-909b: the viewer holds Settings → Defaults (the "Set in Defaults" link).
  canManageDefaults?: boolean;
  // EZD-911: the viewer holds Export (Send markup back and Export markup).
  canExport?: boolean;
  floors?: FloorChoice | null;
  // EZD-906: null or absent without Edit model (no Convert); else whether the viewer may edit now (not view only:
  // Convert is on).
  convert?: boolean | null;
}): ReferenceDrawing {
  const { projectId, plan } = o;
  const status = useMemo(() => createReferenceStatus(), []);
  const [listing, setListing] = useState<ReferenceListing | null>(null);
  const [reads, setReads] = useState(0);
  const [mod, setMod] = useState(() => referenceModule.peek());
  const refresh = useCallback(() => setReads((n) => n + 1), []);
  const [modeOn, setModeOn] = useState(false);
  // EZD-904: the view state, made once the module is in.
  const view = useMemo(() => (mod ? mod.createReferenceView() : null), [mod]);
  // EZD-907: the markup store, made once the module is in.
  const markup = useMemo(() => (mod ? mod.createMarkupStore(projectId) : null), [mod, projectId]);
  // EZD-909b: the diff store, made once the module is in.
  const diff = useMemo(() => (mod ? mod.createDiffStore() : null), [mod]);

  useEffect(() => {
    if (plan === null) return;
    let live = true;
    readListing(projectId).then(
      (found) => {
        if (live) setListing(found);
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, [projectId, plan, reads]);

  const needed = needsReferenceModule(listing);
  // EZD-902: the Architect DXF overlay row, while a ready reference is drawn and the reference module (which brings
  // the row's words) is in.
  const drawn =
    plan !== null &&
    listing !== null &&
    listing.references.some((r) => r.status === 'ready') &&
    !!mod;
  const layers = o.layers ?? null;
  useEffect(() => {
    if (layers === null) return;
    layers.setReference(drawn);
    return () => layers.setReference(false);
  }, [layers, drawn]);
  useEffect(() => {
    if (!needed || mod) return;
    let live = true;
    referenceModule.load().then(
      (m) => {
        if (live) setMod(m);
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, [needed, mod]);

  const part =
    plan !== null && listing !== null && needed && mod ? (
      <mod.ReferencePart
        projectId={projectId}
        listing={listing}
        plan={plan}
        status={status}
        devHooks={planHookUp()}
        onConverted={refresh}
        {...(view ? { view } : {})}
        {...(markup ? { onUnits: markup.setUnits } : {})}
      />
    ) : null;
  // EZD-904: the mode only while a reference is drawn.
  const mode = modeOn && drawn;
  // The status bar's Units and loading items, once the module (and its messages) are in; EZD-904: File and Layers in
  // reference mode.
  const statusItems = mod ? (
    <mod.ReferenceStatusItems status={status} {...(mode && view ? { view } : {})} />
  ) : null;
  const store = o.store ?? null;
  const floors = o.floors ?? null;
  const align = useMemo(
    () => (o.canAlign === true && plan !== null ? { projectId, plan, floors } : null),
    [o.canAlign, plan, projectId, floors],
  );
  // EZD-906: converting layers and picked entities, with Edit model (the module builds the conversion).
  const convert = o.convert;
  const panel =
    mode && mod && view ? (
      <mod.ReferencePanel
        view={view}
        store={store}
        align={align}
        projectId={projectId}
        markup={markup}
        convert={convert}
      />
    ) : null;
  const markupLayer = useMemo(
    () =>
      mode && mod && view && markup && plan
        ? (lock: MarkupLock) => (
            <>
              <mod.MarkupLayer
                store={markup}
                view={view}
                plan={plan}
                lock={lock}
                convert={convert}
              />
              {diff ? <mod.DiffTags store={diff} view={view} plan={plan} /> : null}
            </>
          )
        : null,
    [mode, mod, view, markup, plan, diff, convert],
  );
  // EZD-911: the module chooses (the diff view, Send markup back alone with Export, or the plan's own inspector).
  const inspector =
    mode && mod && view && diff
      ? mod.referenceInspector({ ...o, listing, view, diff, markup, onDecided: refresh })
      : null;
  // setModeOn is the state setter itself (stable), so it is the mode's setter as it stands.
  return {
    part,
    status,
    statusItems,
    drawn,
    mode,
    setMode: setModeOn,
    panel,
    markupLayer,
    inspector,
  };
}
