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
import { useCallback, useEffect, useMemo, useState, type ReactElement } from 'react';
import { EditorFrame } from '../../components/shell/EditorFrame';
import { EditorHeader } from '../../components/shell/EditorHeader';
import type { EditorView } from '../../components/shell/editor-views';
import { ToolRail } from '../../components/shell/ToolRail';
import { InlineError } from '../../components/states/InlineError';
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
  detailHref,
  detailRailBottom,
  detailRailTools,
  railTarget,
  writeLastDetail,
} from './detail-rail';
import { shortcutText } from '../help/rail-keys';
import { editorDefaults, useDefault } from '../shared/use-default';
import {
  createDetail,
  detailEdit,
  detailOf,
  detailsOf,
  nextDetailNumber,
  offeredScales,
} from './detail-model';
import { DetailCanvas } from './DetailCanvas';
import { detailRounding } from './detail-model';
import { DetailInspector } from './DetailInspector';
import { DetailLeftPanel, type LeftTab } from './DetailLeftPanel';
import { DetailStatusBar } from './DetailStatusBar';
import { NewDetailDialog } from './NewDetailDialog';
import styles from './DetailEditor.module.css';

export type DetailEditorProps = {
  projectId: string;
  /** The detail to open; null opens the Empty state (or the newest detail is picked from Library). */
  detailId: string | null;
  openDeps?: OpenDeps;
  /** Leaves the page (a rail tool, a header tab); the browser's own navigation by default. */
  navigate?: (href: string) => void;
};

type OpenState =
  | { kind: 'loading' }
  | { kind: 'failed' | 'no-access' | 'not-found' }
  | { kind: 'ready'; session: EditorSession };

const EMPTY: Objects = new Map();
const go = (href: string) => window.location.assign(href);

export function DetailEditor({
  projectId,
  detailId,
  openDeps,
  navigate = go,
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
  // EZD-808: the layer picked as active in the Layers tab (editor state; new shapes go on it).
  const [activeLayer, setActiveLayer] = useState<string | null>(null);
  const [tool, setTool] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    let live = true;
    let session: EditorSession | null = null;
    void openEditorSession(projectId, openDeps).then((r) => {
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
  }, [projectId, openDeps, attempt]);

  // The Library tab's lists and the next number (api/projects/[id]/details); a failed read leaves the store's own.
  const fetchImpl = openDeps?.fetchImpl;
  useEffect(() => {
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
  }, [projectId, fetchImpl, attempt]);

  const session = open.kind === 'ready' ? open.session : null;
  const store = session?.store ?? null;
  const objects = useStoreValue(store, (s) => s.getState().objects, EMPTY);
  const mayEdit = session !== null && session.lock.holding && session.model.viewer.canEdit;
  const detail = useMemo(() => detailOf(objects, current), [objects, current]);
  const details = useMemo(() => detailsOf(objects), [objects]);

  useEffect(() => {
    if (detail !== null && current !== null) writeLastDetail(projectId, current);
  }, [detail, current, projectId]);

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
      window.history.replaceState(null, '', detailHref(projectId, id));
    },
    [projectId],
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

  const create = useCallback(
    (o: { title: string; scale: DetailScale; start: DetailStart }) => {
      if (store === null || !mayEdit) return;
      const id = crypto.randomUUID();
      const number = nextDetailNumber(lists?.nextNumber ?? 1, store.getState().objects);
      const change = createDetail({
        id,
        number,
        title: o.title,
        scale: o.scale,
        start: o.start,
        layerId: crypto.randomUUID(),
        layerName: t('office.detail.layer_name', { n: 1 }),
      });
      if (change === null) return;
      store.applyEdit([change]);
      setCreating(false);
      // EZD-802 Settled "Start tiles": the Parts start opens the detail on the Parts tab.
      if (o.start === 'parts') setTab('parts');
      show(id);
    },
    [store, mayEdit, lists, show, t],
  );

  const changeView = useCallback(
    (v: EditorView) =>
      navigate(v === 'sheets' ? `/projects/${projectId}?view=sheets` : `/projects/${projectId}`),
    [navigate, projectId],
  );

  const header = (
    <EditorHeader
      projectsHref="/"
      projectName={session?.model.project.name ?? ''}
      subtitle={[session?.model.project.clientName ?? null]}
      activeView="plan"
      activeHref={`/projects/${projectId}`}
      onViewChange={changeView}
    />
  );

  // Check and Help at the bottom with the company's keys, as the plan rail shows them (EZD-222, EZD-612).
  const bindings = useDefault(session?.defaults ?? null, editorDefaults.keyboardShortcuts);
  // EZD-802: the New detail Scale choices are the company's "Detail scales offered" (S10 Scale toggle).
  const scales = useDefault(session?.defaults ?? null, offeredScales);
  // EZD-805 (Settled "Dimension kinds": fractions to detail_dimension_rounding, 1/16" by default; Q-0207).
  const rounding = useDefault(session?.defaults ?? null, detailRounding);
  const rail = (
    <ToolRail
      top={detailRailTools()}
      bottom={detailRailBottom({
        check: shortcutText(bindings, 'check'),
        help: shortcutText(bindings, 'help'),
      })}
      activeId="detail-callout"
      onSelect={(id) => {
        const href = railTarget(projectId, id);
        if (href !== null) navigate(href);
      }}
      disabled={open.kind !== 'ready'}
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
            edit={mayEdit ? save : undefined}
            activeLayer={activeLayer}
            onActiveLayer={setActiveLayer}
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
            ipadDrawing={session?.model.viewer.ipadDrawing}
            activeLayer={activeLayer}
            hatch={hatch}
            onSelection={setSelection}
            rounding={rounding}
          />
        }
        inspector={
          detail === null ? null : (
            <DetailInspector key={current} detail={detail} edit={mayEdit ? save : undefined} />
          )
        }
        inspectorLabel={detail === null ? undefined : 'office.detail.inspector'}
        statusBar={<DetailStatusBar detail={detail} role={role} />}
      />
      {creating ? (
        <NewDetailDialog scales={scales} onCreate={create} onCancel={() => setCreating(false)} />
      ) : null}
    </div>
  );
}
