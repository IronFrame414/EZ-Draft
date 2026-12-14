'use client';
// EZD-801 (S10 Layout; S10 States; S10 Entry points; board S10Detail; vault/build/assumptions/EZD-801.md Settled rows;
// AC-EZD-801-1 "A detail saves and reopens with its content."): the detail editor for one project at
// /projects/[id]/details/[detailId]. It opens the project as the plan editor does (editor-session.ts: the model
// load, this device's unsaved edits, the edit lock and the autosave outbox), so a detail is a `detail` model object
// saved, frozen and reverted with the model, offline too, and each change is one undo step.
// - Layout: the standard editor shell; the rail shows Detail pressed and no Catalog; a left panel with Parts / Layers /
//   Library tabs; the canvas with its floating tool bar and NTS card; the inspector; the detail status bar.
// - States: Loading (skeleton), Error (banner with Retry), no access, not found, Empty ("+ New detail"), View-only
//   (no Edit model, or the lock held elsewhere: tools off, fields read-only, Library and Layers browsable).
// Drawing on the canvas comes with the detail tools (EZD-802 on); the tool bar, left panel and inspector take them.
// EZD-803: the five shape tools draw on the canvas in the active line role; each shape is one undo step.
// EZD-804 (S10 Line role row "Sets role of selected or next lines"; Hatch swatch "Applies hatch to the selected closed
// region"): a line role picked in the left panel is the one next lines take and, with shapes selected, theirs too; a
// hatch picked is the Hatch tool's and fills the selected closed shapes. Each is one edit.
// EZD-806 (S10 Part row; Settled "Part fields"): Add part links the canvas selection; a part row click picks the
// part and asks the canvas to select its shapes (left-tabs.tsx).
// EZD-812 (AC-EZD-812-1 "A new detail opens with the photo or PDF as an underlay to trace over."; S10 Entry points;
// Settled "Underlay file and scale"): the Underlay start reads and sends the picked photo or PDF (underlay-file.ts),
// runs the EZD-304 set-scale step on the stored image, then makes the detail with its underlay in one edit and opens
// it. A detail's underlay is read back through its signed link and drawn under the drawing; the Layers eye hides it
// on this screen.
// EZD-809 (AC-EZD-809-1; S10 Validation; Settled "The three checks"): the open detail's legibility warnings
// (detail-legibility.ts, with the Defaults' leader snap tolerance) go to the canvas markers, the inspector's Warnings
// section and the status bar count; a marker click opens its warning, the count opens the first.
// EZD-810 (AC-EZD-810-1; S10 Place on sheet; Settled "Print preview", "Placement; Sheet select", "Creates the
// callout"): Place on sheet loads and opens the print preview (PlacePreview.tsx); its Place stores the placement (the
// sheet and the next free spot on the permit set's paper) and the sheet on the detail in one edit, one undo step. The
// Sheet select lists the permit set's sheets (detail-model.ts detailSheetChoices).
// EZD-811 (AC-EZD-811-1; S10 Entry points; Settled "X on the plan both places a callout (S03) and opens the editor
// (S10)", "What the cut makes"): a plan callout arrives as `?callout=` (detail-rail.ts calloutRequestOf). For a viewer
// who may edit, New detail opens at once (a section line with Cut from model chosen); Create stores the detail, with
// the cut regions for a Cut from model start, and the plan callout naming it in one edit (detail-cut.ts). Cancel drops
// the callout.
// EZD-814 (AC-EZD-814-1; S10 Tab: Library; S10 Decision 9; Settled "Library copy", "Save to company library"): a
// company library row is copied into the project from the Library tab (a row click) or the Copy saved detail tile:
// its content is read (api/projects/[id]/details/library/[libraryId]) and stored as a new project detail with the
// next number and its library link, one edit (detail-library.ts). The copy is a model object of its own; editing it
// never writes the library row. With Edit catalog, "Save to company library" sends the open detail to the library.
// EZD-814 (Settled "S15h Open and Add"): `libraryMode` opens one company library detail (or none, for Add) from
// Settings > Libraries: the same tools with no Place, Cut, Underlay, Extrude, library copy or edit lock; every edit is
// saved to the library row (library-session.ts). The rail's project screens are off; the header goes back to Libraries.
// EZD-815 (vault/build/assumptions/EZD-815.md Settled "Export entry and job": "The Export menu gains 'Detail (PDF)'
// while a detail is open ...; hidden without Export"; AC-EZD-815-1 "the entry is absent without Export"): for a
// member who may export (`canExport`, decided by the page; the route checks again) the header carries the Export
// menu, its entries and messages loaded on the first press (lazy/export-menu), with Detail (PDF) for the open detail.
// Without Export there is no Export button and so no entry. Library mode has no project, so no menu.
import { useSearchParams } from 'next/navigation';
import { appNavigate } from '../../lib/nav/app-navigate';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import type { Point } from '@ezdraft/geometry';
import { lazyModule } from '../../lib/lazy/lazy-module';
import { EditorFrame } from '../../components/shell/EditorFrame';
import { EditorHeader } from '../../components/shell/EditorHeader';
import { ExportMenu } from '../../components/shell/ExportMenu';
import type { ExportSync } from '../../components/shell/export-actions';
import { useToast } from '../../components/states/ToastProvider';
import { withScreenMessages } from '../../lib/messages/screen-messages';
import type { EditorView } from '../../components/shell/editor-views';
import { ToolRail } from '../../components/shell/ToolRail';
import { InlineError } from '../../components/states/InlineError';
import { OfflineBanner } from '../../components/states/OfflineBanner';
import { NoAccess } from '../../components/states/NoAccess';
import { Skeleton, SkeletonGroup } from '../../components/states/Skeleton';
import { useT } from '../../lib/messages';
import { openEditorSession, type EditorSession, type OpenDeps } from '../editor-session';
import type { Objects } from '../model/patches';
import { useStoreValue } from '../shared/use-store-value';
import { isTypingTarget } from '../typed-entry/typed-entry';
import type { DetailsAnswer } from '../../app/api/projects/[id]/details/route';
import type { DetailScale, DetailStart, LineRole } from '@ezdraft/geometry';
import { hatchShapes, withRole, type HatchPick } from './detail-arrange';
import {
  calloutRequestOf,
  detailHref,
  detailRailBottom,
  detailRailTools,
  railTarget,
  writeLastDetail,
  type CalloutRequest,
} from './detail-rail';
import { calloutChange, cutShapes, startsFor } from './detail-cut';
import {
  referenceCopyKeyOf,
  referenceCopyLayer,
  takeReferenceCopy,
} from './detail-reference-copy';
import { railToolsWithKeys, shortcutText } from '../help/rail-keys';
import { editorDefaults, useDefault } from '../shared/use-default';
import {
  createDetail,
  detailEdit,
  detailOf,
  detailSheetChoices,
  detailsOf,
  nextDetailNumber,
  permitSetSize,
  withPlacement,
  offeredScales,
  oneLine,
  partShapes,
} from './detail-model';
import { DetailCanvas } from './DetailCanvas';
import { detailRounding } from './detail-model';
import { NO_LEGIBILITY, leaderSnapTolerance, legibilityOf } from './detail-legibility';
import { DetailInspector } from './DetailInspector';
import { DetailLeftPanel, type LeftTab } from './DetailLeftPanel';
import { DetailStatusBar } from './DetailStatusBar';
import { NewDetailDialog } from './NewDetailDialog';
import { copyOfLibraryDetail, parseLibraryData } from '../../lib/details/detail-library';
import { libraryDetailHref, librarySaver, openLibraryDetail } from './library-session';
import type { MessageKey } from '../../server/messages/catalog';
import { calibrationOfImage, underlayCorners, type ShownUnderlay } from './detail-underlay';
import {
  imagePage,
  loadUnderlayImage,
  pdfUnderlayModule,
  prepareUnderlay,
  uploadUnderlay,
  type UnderlayProblem,
} from './underlay-file';
import { PinPhotoError, type PhotoAttempt } from '../inspector/pin-photo';
import type { ScaleCalibration } from '../../lib/imports/scale-calibration';
import styles from './DetailEditor.module.css';
import type { OutboxSync } from '../../lib/outbox/outbox-sync';
import { SaveFailedBanner } from '../SaveStatus';

export type DetailEditorProps = {
  projectId: string;
  /** The detail to open; null opens the Empty state (or the newest detail is picked from Library). */
  detailId: string | null;
  openDeps?: OpenDeps;
  /** Leaves the page (a rail tool, a header tab); the browser's own navigation by default. */
  navigate?: (href: string) => void;
  /** EZD-809: the viewer holds Settings → Defaults (the Warnings section's "Set in Defaults" link). */
  canManageDefaults?: boolean;
  /** EZD-814: the viewer holds Edit catalog ("Save to company library", S10 Decision 9). */
  canSaveToLibrary?: boolean;
  /** EZD-814: a company library detail (`detailId`; null for Add) opened from Settings > Libraries. */
  libraryMode?: boolean;
  /** EZD-815: the viewer holds Export for the project (the header's Export menu with Detail (PDF)). */
  canExport?: boolean;
};

// What the editor needs of an open project (editor-session.ts) or of library mode (library-session.ts).
type DetailSession = {
  store: EditorSession['store'];
  /** EZD-815: the autosave outbox, drained before an export; null when there is none (library mode). */
  sync: ExportSync | null;
  /** EZD-1709b: the same outbox, for the offline and save-failed banners (S10 States "as in 03"); none in library mode. */
  outbox?: OutboxSync | null;
  /** Edit model and the lock held (library mode: the Libraries switch, checked by the page). */
  readonly mayEdit: boolean;
  ipadDrawing?: EditorSession['model']['viewer']['ipadDrawing'];
  projectName: string | null;
  clientName: string | null;
  defaults: EditorSession['defaults'] | null;
  dispose(): void;
};

const sessionOf = (s: EditorSession): DetailSession => ({
  store: s.store,
  sync: s.sync,
  outbox: s.sync,
  get mayEdit() {
    return s.lock.holding && s.model.viewer.canEdit;
  },
  ipadDrawing: s.model.viewer.ipadDrawing,
  projectName: s.model.project.name,
  clientName: s.model.project.clientName,
  defaults: s.defaults,
  dispose: () => s.dispose(),
});

type PdfUnderlayModule = Awaited<ReturnType<typeof pdfUnderlayModule.load>>;

// EZD-810: the print preview, loaded on the first Place on sheet.
const placePreviewModule = lazyModule(() => import('./PlacePreview'));
// EZD-815: the Export menu's entries and their messages, loaded on the first press of Export (Q-0814).
const exportMenuModule = lazyModule(() =>
  withScreenMessages(
    import('../../lib/messages/screens/export-menu.messages'),
    import('../../lazy/export-menu'),
  ),
);
type PlacePreviewModule = Awaited<ReturnType<typeof placePreviewModule.load>>;

// EZD-812: the Underlay start between the sent file and the made detail (the set-scale step is open).
type UnderlayStep = {
  title: string;
  scale: DetailScale;
  name: string;
  sourceFileId: string;
  image: HTMLCanvasElement;
  mod: PdfUnderlayModule;
};

type OpenState =
  | { kind: 'loading' }
  | { kind: 'failed' | 'no-access' | 'not-found' }
  | { kind: 'ready'; session: DetailSession };

const EMPTY: Objects = new Map();
// EZD-814 (Settled "S15h Open and Add": no Cut or Underlay in library mode; a library detail is not a library copy).
const LIBRARY_STARTS: readonly DetailStart[] = ['blank', 'parts'];
const LIBRARIES_HREF = '/settings/libraries';
const go = (href: string) => appNavigate(href);

type ExportRead = { session: DetailSession | null; detailId: string | null };

// EZD-815: the header's Export menu; its entries read the outbox and the open detail at press time.
function DetailExportMenu({
  projectId,
  read,
}: {
  projectId: string;
  read: { readonly current: ExportRead };
}): ReactElement {
  const t = useT();
  const toast = useToast();
  const load = useCallback(async () => {
    const mod = await exportMenuModule.load();
    return () =>
      mod.exportEntries({
        projectId,
        t,
        sync: () => read.current.session?.sync ?? null,
        objects: () => read.current.session?.store.getState().objects ?? null,
        detail: () => read.current.detailId,
        toast: (key) => toast.show({ message: key }),
      });
  }, [projectId, t, toast, read]);
  return <ExportMenu load={load} />;
}

export function DetailEditor({
  projectId,
  detailId,
  openDeps,
  navigate = go,
  canManageDefaults = false,
  canSaveToLibrary = false,
  libraryMode = false,
  canExport = false,
}: DetailEditorProps): ReactElement {
  const t = useT();
  const [attempt, setAttempt] = useState(0);
  const [open, setOpen] = useState<OpenState>({ kind: 'loading' });
  const [lists, setLists] = useState<DetailsAnswer | null>(null);
  const [current, setCurrent] = useState<string | null>(detailId);
  const [tab, setTab] = useState<LeftTab>('parts');
  const [role, setRole] = useState<LineRole>('cut');
  const [hatch, setHatch] = useState<HatchPick>({ pattern: 'wood', libraryHatchId: null });
  // EZD-804: the canvas's selected shapes (the Line role and Hatch picks apply to them).
  const [selection, setSelection] = useState<readonly string[]>([]);
  // EZD-806: the part picked by a parts-list row click, and the selection that click asks the canvas for.
  const [pickedPart, setPickedPart] = useState<string | null>(null);
  const [selectRequest, setSelectRequest] = useState<{ ids: readonly string[] } | null>(null);
  // EZD-808: the layer picked as active in the Layers tab (editor state; new shapes go on it).
  const [activeLayer, setActiveLayer] = useState<string | null>(null);
  const [tool, setTool] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  // EZD-811: the plan callout this page was opened for, until New detail makes its detail or is cancelled.
  // EZD-2159: read from the router's address, not window.location: on a hop made by the router the browser's address
  // still shows the page left while this first render runs (it changes when the new page is committed).
  const routed = useSearchParams();
  const [callout, setCallout] = useState<CalloutRequest | null>(() =>
    routed !== null
      ? calloutRequestOf(routed.toString())
      : typeof window === 'undefined'
        ? null
        : calloutRequestOf(window.location.search),
  );
  const [underlayStep, setUnderlayStep] = useState<UnderlayStep | null>(null);
  // EZD-812: underlay images read or made on this page, by source file id; and the Layers eye.
  const [underlayImages, setUnderlayImages] = useState<ReadonlyMap<string, HTMLCanvasElement>>(
    () => new Map(),
  );
  const [underlayShown, setUnderlayShown] = useState(true);
  // The eye is shown again for each detail opened (React's "adjust state when a prop changes" pattern).
  const [eyeFor, setEyeFor] = useState<string | null>(current);
  if (eyeFor !== current) {
    setEyeFor(current);
    setUnderlayShown(true);
  }

  // EZD-814: library mode's last save failed (shown under Company library until a save goes through).
  const [librarySaveFailed, setLibrarySaveFailed] = useState(false);
  const openLibraryId = libraryMode ? detailId : null;
  useEffect(() => {
    let live = true;
    let session: DetailSession | null = null;
    const opened: Promise<OpenState> = libraryMode
      ? (async () => {
          const f = openDeps?.fetchImpl ?? fetch;
          const r = await openLibraryDetail(
            openLibraryId,
            f,
            librarySaver(f, (ok) => setLibrarySaveFailed(!ok)),
          );
          if (r.kind !== 'ready') return r;
          if (live)
            setLists({ details: [], nextNumber: 1, library: [], hatches: r.lists.hatches, parts: r.lists.parts });
          const lib: DetailSession = {
            store: r.store,
            sync: null,
            mayEdit: true,
            projectName: null,
            clientName: null,
            defaults: null,
            dispose: r.dispose,
          };
          return { kind: 'ready', session: lib };
        })()
      : openEditorSession(projectId, openDeps).then((r) =>
          r.kind === 'ready' ? { kind: 'ready' as const, session: sessionOf(r.session) } : r,
        );
    void opened.then((r) => {
      if (!live) {
        if (r.kind === 'ready') r.session.dispose();
        return;
      }
      if (r.kind === 'ready') session = r.session;
      setOpen(r);
    });
    return () => {
      live = false;
      session?.dispose();
    };
  }, [projectId, openDeps, attempt, libraryMode, openLibraryId]);

  // The Library tab's lists and the next number (api/projects/[id]/details); a failed read leaves the store's own.
  const fetchImpl = openDeps?.fetchImpl;
  useEffect(() => {
    if (libraryMode) return;
    let live = true;
    (fetchImpl ?? fetch)(`/api/projects/${projectId}/details`)
      .then((res) => (res.ok ? (res.json() as Promise<DetailsAnswer>) : null))
      .then((answer) => {
        if (live && answer !== null) setLists(answer);
      })
      .catch(() => {
        /* offline: the store's details and numbers stand */
      });
    return () => {
      live = false;
    };
  }, [projectId, fetchImpl, attempt, libraryMode]);

  const session = open.kind === 'ready' ? open.session : null;
  const store = session?.store ?? null;
  const objects = useStoreValue(store, (s) => s.getState().objects, EMPTY);
  const mayEdit = session !== null && session.mayEdit;
  const detail = useMemo(() => detailOf(objects, current), [objects, current]);
  const details = useMemo(() => detailsOf(objects), [objects]);
  const sheetChoices = useMemo(() => detailSheetChoices(objects), [objects]);
  const setSize = useMemo(() => permitSetSize(objects), [objects]);
  // EZD-810: the print preview module once loaded, and whether the preview is open.
  const [preview, setPreview] = useState<PlacePreviewModule | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const openPreview = useCallback(() => {
    setPreviewing(true);
    placePreviewModule.load().then(
      (m) => setPreview(m),
      () => setPreviewing(false),
    );
  }, []);

  useEffect(() => {
    if (!libraryMode && detail !== null && current !== null) writeLastDetail(projectId, current);
  }, [detail, current, projectId, libraryMode]);

  // EZD-811: a plan callout opens New detail once editing is on.
  const [calloutAsked, setCalloutAsked] = useState(false);
  if (callout !== null && mayEdit && !calloutAsked) {
    setCalloutAsked(true);
    setCreating(true);
  }
  const cancelCreate = useCallback(() => {
    setCreating(false);
    if (callout === null) return;
    setCallout(null);
    window.history.replaceState(null, '', detailHref(projectId, current));
  }, [callout, projectId, current]);

  // S10 Controls "Undo/redo within session" (Round 11): the company's keys are the plan's; typing is left alone.
  useEffect(() => {
    if (store === null || !mayEdit) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || isTypingTarget(e.target)) return;
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z') return;
      e.preventDefault();
      if (e.shiftKey) store.redo();
      else store.undo();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [store, mayEdit]);

  const show = useCallback(
    (id: string) => {
      setCurrent(id);
      window.history.replaceState(
        null,
        '',
        libraryMode ? libraryDetailHref(id) : detailHref(projectId, id),
      );
    },
    [projectId, libraryMode],
  );

  const save = useCallback(
    (next: NonNullable<typeof detail>) => {
      if (store === null || current === null || !mayEdit) return;
      // An edit the detail schema refuses is not applied (detail-model.ts detailEdit).
      const change = detailEdit(current, next);
      if (change !== null) store.applyEdit([change]);
    },
    [store, current, mayEdit],
  );

  // EZD-810: Place stores the placement and its sheet in one edit (one undo step) and closes the preview.
  const place = useCallback(
    (p: { sheet: string; position: Point }) => {
      setPreviewing(false);
      if (detail === null) return;
      save(withPlacement(detail, p));
    },
    [detail, save],
  );

  const pickRole = useCallback(
    (r: LineRole) => {
      setRole(r);
      if (detail !== null) {
        const next = withRole(detail, selection, r);
        if (next !== null) save(next);
      }
    },
    [detail, selection, save],
  );

  const pickHatch = useCallback(
    (h: HatchPick) => {
      setHatch(h);
      if (detail !== null) {
        const next = hatchShapes(detail, selection, h, () => crypto.randomUUID());
        if (next !== null) save(next);
      }
    },
    [detail, selection, save],
  );

  // EZD-806 (Settled "Part fields": a row click selects the part's shapes): the tool goes off so the selection shows.
  const pickPart = useCallback(
    (id: string) => {
      if (detail === null) return;
      setPickedPart(id);
      setTool(null);
      const ids = partShapes(detail, id);
      setSelectRequest({ ids });
      setSelection(ids);
    },
    [detail],
  );

  const make = useCallback(
    (
      o: { title: string; scale: DetailScale; start: DetailStart },
      underlay: NonNullable<typeof detail>['underlay'] = null,
    ) => {
      if (store === null || !mayEdit) return;
      const id = crypto.randomUUID();
      const objects = store.getState().objects;
      const number = nextDetailNumber(lists?.nextNumber ?? 1, objects);
      const layerId = crypto.randomUUID();
      // EZD-811: a Cut from model start holds the section line's cut regions.
      const shapes =
        o.start === 'cut' && callout !== null
          ? cutShapes(objects, callout, layerId, () => crypto.randomUUID())
          : undefined;
      // EZD-912 (Q-0786): a callout placed on the architect's reference keeps its copy, whatever the start.
      const copyKey = callout === null ? null : referenceCopyKeyOf(window.location.search);
      const copy = copyKey === null ? null : takeReferenceCopy(copyKey);
      const reference =
        copy === null || (copy.lines.length === 0 && copy.texts.length === 0)
          ? undefined
          : referenceCopyLayer(copy, {
              layerId: crypto.randomUUID(),
              name: t('office.detail.reference_layer'),
              newId: () => crypto.randomUUID(),
              taken: shapes?.length ?? 0,
            });
      const change = createDetail({
        id,
        number,
        title: o.title,
        scale: o.scale,
        start: o.start,
        layerId,
        layerName: t('office.detail.layer_name', { n: 1 }),
        underlay,
        shapes,
        reference,
      });
      if (change === null) return;
      // EZD-811: the plan callout is stored with its detail, one edit and one undo step.
      const linked = callout === null ? null : calloutChange(crypto.randomUUID(), callout, id);
      store.applyEdit(linked === null ? [change] : [change, linked]);
      setCallout(null);
      setCreating(false);
      // EZD-802 Settled "Start tiles": the Parts start opens the detail on the Parts tab.
      if (o.start === 'parts') setTab('parts');
      show(id);
    },
    [store, mayEdit, lists, show, t, callout],
  );

  // EZD-814: the last library copy or save's outcome, shown under the Library tab's Company library.
  const [libraryNote, setLibraryNote] = useState<{ key: MessageKey; failed: boolean } | null>(null);

  // EZD-814: a company library row copied into the project as a new detail (Settled "Library copy").
  const copyFromLibrary = useCallback(
    async (libraryId: string, pick?: { title: string; scale: DetailScale }): Promise<boolean> => {
      if (store === null || !mayEdit) return false;
      setLibraryNote(null);
      let source: ReturnType<typeof parseLibraryData> = null;
      try {
        const res = await (fetchImpl ?? fetch)(
          `/api/projects/${projectId}/details/library/${libraryId}`,
        );
        if (res.ok) {
          const body = (await res.json()) as { detail?: { data?: unknown } };
          source = parseLibraryData(body.detail?.data);
        }
      } catch {
        source = null;
      }
      if (source === null) {
        setLibraryNote({ key: 'office.detail.library.copy_failed', failed: true });
        return false;
      }
      const id = crypto.randomUUID();
      const number = nextDetailNumber(lists?.nextNumber ?? 1, store.getState().objects);
      const data = copyOfLibraryDetail({
        libraryId,
        source,
        number,
        title: pick === undefined ? undefined : oneLine(pick.title).trim(),
        scale: pick?.scale,
      });
      const change = detailEdit(id, data);
      if (change === null) {
        setLibraryNote({ key: 'office.detail.library.copy_failed', failed: true });
        return false;
      }
      store.applyEdit([change]);
      setCreating(false);
      show(id);
      return true;
    },
    [store, mayEdit, fetchImpl, projectId, lists, show],
  );

  // EZD-814 (S10 Decision 9; Settled "Save to company library"): the open detail saved as a new library row.
  const saveToLibrary = useCallback(async () => {
    if (detail === null) return;
    setLibraryNote(null);
    try {
      const res = await (fetchImpl ?? fetch)(`/api/projects/${projectId}/details/library`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ data: detail }),
      });
      if (!res.ok) throw new Error(`save_${res.status}`);
      const body = (await res.json()) as { detail: { id: string; title: string; scale: string } };
      setLists((l) =>
        l === null
          ? l
          : {
              ...l,
              library: [
                ...l.library,
                { id: body.detail.id, title: body.detail.title, scale: body.detail.scale },
              ].sort((a, b) => a.title.localeCompare(b.title)),
            },
      );
      setLibraryNote({ key: 'office.detail.library.saved', failed: false });
    } catch {
      setLibraryNote({ key: 'office.detail.library.save_failed', failed: true });
    }
  }, [detail, fetchImpl, projectId]);

  // EZD-812: one picked file, as far as it got (a retry after a failed send sends only what is left).
  const [pending, setPending] = useState<{
    file: File;
    held: { current: PhotoAttempt };
    jpeg: Blob | null;
    image: HTMLCanvasElement | null;
  } | null>(null);

  const create = useCallback(
    (o: {
      title: string;
      scale: DetailScale;
      start: DetailStart;
      file: File | null;
      libraryId?: string | null;
    }): void | Promise<UnderlayProblem | null> => {
      if (o.start === 'copy' && o.libraryId != null) {
        // A copy that cannot be read leaves the dialog open; its note shows under Company library.
        void copyFromLibrary(o.libraryId, { title: o.title, scale: o.scale });
        return;
      }
      if (o.start !== 'underlay' || o.file === null) {
        make(o);
        return;
      }
      const file = o.file;
      return (async (): Promise<UnderlayProblem | null> => {
        const a =
          pending !== null && pending.file === file
            ? pending
            : { file, held: { current: null as PhotoAttempt }, jpeg: null, image: null };
        setPending(a);
        if (a.jpeg === null || a.image === null) {
          const prepared = await prepareUnderlay(file);
          if (!prepared.ok) return prepared.problem;
          a.jpeg = prepared.value.jpeg;
          a.image = prepared.value.image;
        }
        let sourceFileId: string;
        try {
          sourceFileId = await uploadUnderlay(projectId, file.name, a.jpeg, a.held, fetchImpl);
        } catch (e) {
          return e instanceof PinPhotoError && e.code === 'not_authorized'
            ? 'not_authorized'
            : 'upload_failed';
        }
        let mod: PdfUnderlayModule;
        try {
          mod = await pdfUnderlayModule.load();
        } catch {
          return 'upload_failed';
        }
        const image = a.image;
        setUnderlayImages((m) => new Map(m).set(sourceFileId, image));
        setPending(null);
        setCreating(false);
        setUnderlayStep({
          title: o.title,
          scale: o.scale,
          name: file.name,
          sourceFileId,
          image,
          mod,
        });
        return null;
      })();
    },
    [make, pending, projectId, fetchImpl, copyFromLibrary],
  );

  // EZD-812: the set-scale step's answer (null: Skip for now) makes the detail with its underlay.
  const finishUnderlay = useCallback(
    (cal: ScaleCalibration | null) => {
      const step = underlayStep;
      setUnderlayStep(null);
      if (step === null) return;
      setUnderlayShown(true);
      make(
        { title: step.title, scale: step.scale, start: 'underlay' },
        {
          sourceFileId: step.sourceFileId,
          page: 1,
          calibration: cal === null ? null : calibrationOfImage(cal),
        },
      );
    },
    [underlayStep, make],
  );
  const underlayPage = useMemo(
    () => (underlayStep === null ? null : imagePage(underlayStep.image)),
    [underlayStep],
  );

  // EZD-812: the open detail's underlay image, read once per page through its signed link.
  const underlayId = detail?.underlay?.sourceFileId ?? null;
  const underlayImage = underlayId === null ? undefined : underlayImages.get(underlayId);
  useEffect(() => {
    if (underlayId === null || underlayImage !== undefined) return;
    let live = true;
    loadUnderlayImage(underlayId, fetchImpl).then(
      (image) => {
        if (live) setUnderlayImages((m) => new Map(m).set(underlayId, image));
      },
      () => {
        /* offline or gone: the detail shows without its underlay */
      },
    );
    return () => {
      live = false;
    };
  }, [underlayId, underlayImage, fetchImpl]);
  const underlayCal = detail?.underlay?.calibration ?? null;
  const shownUnderlay = useMemo<ShownUnderlay | null>(
    () =>
      underlayImage === undefined || !underlayShown
        ? null
        : { image: underlayImage, corners: underlayCorners(underlayCal, underlayImage) },
    [underlayImage, underlayCal, underlayShown],
  );

  const changeView = useCallback(
    (v: EditorView) =>
      navigate(v === 'sheets' ? `/projects/${projectId}?view=sheets` : `/projects/${projectId}`),
    [navigate, projectId],
  );

  // EZD-815: what the Export menu reads at press time: the outbox and the open detail.
  const exportRead = useRef<ExportRead>({ session: null, detailId: null });
  const openDetailId = detail === null ? null : current;
  useEffect(() => {
    exportRead.current = { session, detailId: openDetailId };
  }, [session, openDetailId]);
  const header = (
    <EditorHeader
      projectsHref="/"
      projectName={
        libraryMode ? t('office.detail.company_library') : (session?.projectName ?? '')
      }
      subtitle={[session?.clientName ?? null]}
      activeView="plan"
      activeHref={libraryMode ? LIBRARIES_HREF : `/projects/${projectId}`}
      onViewChange={libraryMode ? () => navigate(LIBRARIES_HREF) : changeView}
      {...(canExport && !libraryMode
        ? { export: <DetailExportMenu projectId={projectId} read={exportRead} /> }
        : {})}
    />
  );

  // Check and Help at the bottom with the company's keys, as the plan rail shows them (EZD-222, EZD-612).
  const bindings = useDefault(session?.defaults ?? null, editorDefaults.keyboardShortcuts);
  // EZD-802: the New detail Scale choices are the company's "Detail scales offered" (S10 Scale toggle).
  const scales = useDefault(session?.defaults ?? null, offeredScales);
  // EZD-805 (Settled "Dimension kinds": fractions to detail_dimension_rounding, 1/16" by default; Q-0207).
  const rounding = useDefault(session?.defaults ?? null, detailRounding);
  // EZD-809: the leader snap tolerance (paper inches; null while Not set: the empty-space check is off).
  const snapTolerance = useDefault(session?.defaults ?? null, leaderSnapTolerance);
  const legibility = useMemo(
    () => (detail === null ? NO_LEGIBILITY : legibilityOf(detail, snapTolerance)),
    [detail, snapTolerance],
  );
  // The warning opened in the inspector; a new object each time, so opening the same one again shows it again.
  const [openWarning, setOpenWarning] = useState<{ id: string } | null>(null);
  const firstWarning = legibility.warnings[0]?.id ?? null;
  const rail = (
    <ToolRail
      // EZD-1708 (11 Accessibility "keyboard shortcuts for rail tools"): every tool shows the company's key.
      top={railToolsWithKeys(detailRailTools(), bindings)}
      bottom={detailRailBottom({
        check: shortcutText(bindings, 'check'),
        help: shortcutText(bindings, 'help'),
      })}
      activeId="detail-callout"
      onSelect={(id) => {
        const href = railTarget(projectId, id);
        if (href !== null) navigate(href);
      }}
      disabled={open.kind !== 'ready' || libraryMode}
    />
  );

  if (open.kind !== 'ready') {
    let body: ReactElement;
    if (open.kind === 'loading') {
      body = (
        <div className={styles.loading} data-testid="detail-loading">
          <SkeletonGroup count={4}>
            <Skeleton height="18px" />
          </SkeletonGroup>
        </div>
      );
    } else if (open.kind === 'failed') {
      body = (
        <InlineError
          message="office.editor.load_failed"
          onRetry={() => {
            setOpen({ kind: 'loading' });
            setAttempt((a) => a + 1);
          }}
        />
      );
    } else if (open.kind === 'no-access') {
      body = <NoAccess />;
    } else {
      body = (
        <p className={styles.notice} data-testid="detail-not-found">
          {t('error.page_not_found')}
        </p>
      );
    }
    return (
      <div className={styles.page} data-detail-state={open.kind}>
        <EditorFrame
          header={header}
          rail={rail}
          canvas={body}
          statusBar={<DetailStatusBar detail={null} role={role} />}
        />
      </div>
    );
  }

  return (
    <div
      className={styles.page}
      data-detail-state={detail === null ? 'empty' : 'ready'}
      data-may-edit={mayEdit ? '' : undefined}
    >
      <EditorFrame
        header={header}
        rail={rail}
        leftPanel={
          <DetailLeftPanel
            tab={tab}
            onTab={setTab}
            detail={detail}
            details={details}
            library={lists?.library ?? []}
            currentId={current}
            onOpen={show}
            onNew={mayEdit ? () => setCreating(true) : undefined}
            role={role}
            onRole={pickRole}
            hatch={hatch}
            onHatch={pickHatch}
            customHatches={lists?.hatches ?? []}
            libraryParts={lists?.parts ?? []}
            edit={mayEdit ? save : undefined}
            selection={selection}
            pickedPart={pickedPart}
            onPickPart={pickPart}
            activeLayer={activeLayer}
            onActiveLayer={setActiveLayer}
            underlayShown={underlayShown}
            onUnderlayShown={setUnderlayShown}
            onCopy={mayEdit && !libraryMode ? (libraryId) => void copyFromLibrary(libraryId) : undefined}
            onSaveToLibrary={
              canSaveToLibrary && !libraryMode ? () => void saveToLibrary() : undefined
            }
            libraryNote={
              librarySaveFailed
                ? { key: 'office.detail.library.save_failed', failed: true }
                : libraryNote
            }
          />
        }
        leftPanelLabel="office.detail.left_panel"
        canvas={
          <DetailCanvas
            detail={detail}
            tool={tool}
            onTool={mayEdit ? setTool : undefined}
            onNew={mayEdit ? () => setCreating(true) : undefined}
            role={role}
            edit={mayEdit ? save : undefined}
            ipadDrawing={session?.ipadDrawing}
            activeLayer={activeLayer}
            hatch={hatch}
            onSelection={setSelection}
            selectRequest={selectRequest}
            rounding={rounding}
            underlay={shownUnderlay}
            scales={scales}
            warnings={legibility.warnings}
            onWarning={(id) => setOpenWarning({ id })}
            banners={
              // EZD-1709b: S10 States Error and Offline "as in 03": the office editor banners (Q-0214, Q-0501).
              session?.outbox ? (
                <div className={styles.banners}>
                  <OfflineBanner message="office.editor.offline" />
                  <SaveFailedBanner sync={session.outbox} />
                </div>
              ) : null
            }
          />
        }
        inspector={
          detail === null ? null : (
            <DetailInspector
              key={current}
              detail={detail}
              edit={mayEdit ? save : undefined}
              scales={scales}
              legibility={legibility}
              openWarning={openWarning}
              canManageDefaults={canManageDefaults}
              rounding={rounding}
              sheets={sheetChoices}
              onPlace={libraryMode ? undefined : openPreview}
              selection={selection}
              libraryMode={libraryMode}
            />
          )
        }
        inspectorLabel={detail === null ? undefined : 'office.detail.inspector'}
        statusBar={
          <DetailStatusBar
            detail={detail}
            role={role}
            warnings={legibility.warnings.length}
            onOpenWarning={
              firstWarning === null ? undefined : () => setOpenWarning({ id: firstWarning })
            }
          />
        }
      />
      {previewing && preview !== null && detail !== null && current !== null ? (
        <preview.PlacePreview
          id={current}
          detail={detail}
          details={details}
          sheet={detail.sheet}
          setSize={setSize}
          canPlace={mayEdit}
          onPlace={place}
          onCancel={() => setPreviewing(false)}
        />
      ) : null}
      {creating ? (
        <NewDetailDialog
          scales={scales}
          starts={libraryMode ? LIBRARY_STARTS : startsFor(callout).starts}
          initialStart={startsFor(callout).initial}
          library={lists?.library ?? []}
          onCreate={create}
          onCancel={cancelCreate}
        />
      ) : null}
      {underlayStep !== null && underlayPage !== null ? (
        <underlayStep.mod.ScaleCalibrationDialog
          name={underlayStep.name}
          sourceFileId={underlayStep.sourceFileId}
          page={underlayPage}
          keep
          onDone={finishUnderlay}
        />
      ) : null}
    </div>
  );
}
