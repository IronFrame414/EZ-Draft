// EZD-403 (S04 Layout "Left panel 248px 'Cabinet library': tabs Boxes / Runs / Saved; search; line section; Fillers,
// panels, trim section"; S04 Controls (left panel); S04 Permissions "Edit model: place ... boxes. Also requires the edit
// lock", "Edit catalog: ... (the library here only reads them)"; board S04Cabinets; AC-EZD-403-1;
// vault/build/assumptions.md EZD-403): the cabinet library in the left panel while the Cabinets tool is on. Rows are
// dragged onto the plan strip or the elevation (CabinetRunView takes the drop); the Runs tab opens another run of the
// floor; the line picker chooses the vendor line whose catalog items the placed boxes take.
// EZD-2178 (S04 Controls "Tab: Saved | Left panel | Lists saved groups / runs from the company library; drag to place a
// copy | Copy is independent of the library version"; audit 2026-12-17 N5; AC-EZD-2178-1;
// vault/build/assumptions/EZD-2178.md): the Saved tab lists the company's cabinet groups (/api/saved-groups
// ?library=cabinets), read again after Save as group on the run screen. With Edit model and the lock a row drags onto
// the drawing, and a tap, Enter or Space adds a copy at the end of the open run (as the Boxes rows do, audit A20).
// EZD-2173 (audit 2026-12-17 N5; AC-EZD-2173-1; vault/build/assumptions/EZD-2173.md): with no run on the floor, a tap,
// Enter or Space on a Boxes row starts a run on the wall selected on the plan, as dragging the row onto it does; with
// no wall selected the panel says to select one.
import {
  Fragment,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type DragEvent,
  type ReactElement,
} from 'react';
import { useStore } from 'zustand';
import { Icon } from '../../components/icon/Icon';
import { Tab, Tabs } from '../../components/panel/Tabs';
import { useT } from '../../lib/messages';
import { inchText } from '../../editor/shared/inch-text';
import type { ModelStore } from '../../editor/model/model-store';
import type { FloorChoice } from '../../editor/floors/floors';
import type { CabinetSelectionStore } from '../../editor/cabinets/cabinet-selection-store';
import {
  cabinetLibraryInsertChanges,
  cabinetRuns,
  cabinetTrimChanges,
  cabinetView,
  cabinetViewFit,
} from '../../editor/cabinets/cabinet-view';
import {
  LIBRARY_DRAG_TYPE,
  libraryCode,
  libraryItemFor,
  libraryLineItems,
  libraryLines,
  searchLibrary,
  type LibraryDrag,
  type LibraryMatch,
  type LibraryTrim,
} from '../../editor/cabinets/cabinet-library';
import { fetchCatalog, useCatalog } from './BoxInspector';
import { useCabinetModel } from './CabinetRunView';
import {
  cabinetRunCount,
  cabinetStartSelectedWall,
  cabinetStartTapChanges,
  type CabinetPlanTarget,
} from '../../editor/cabinets/cabinet-start';
import { useStoreValue } from '../../editor/shared/use-store-value';
import type { CatalogItem } from '../../lib/catalog/catalog';
import type { MessageKey } from '../../server/messages/catalog';
import styles from './CabinetLibrary.module.css';
import { EmptyState } from '../../components/panel/PanelParts';
import {
  CABINET_GROUP_DRAG_TYPE,
  cabinetGroupPlaceChanges,
  cabinetGroupRows,
  cabinetGroupSaves,
  fetchCabinetGroups,
  type CabinetGroupEntry,
} from './cabinet-groups';

export type CabinetLibraryProps = {
  store: ModelStore;
  floors?: FloorChoice;
  selectionStore: CabinetSelectionStore;
  // Edit model and holding the lock; without it rows do not drag and trim is not added.
  canEdit?: boolean;
  // EZD-407: the Defaults "Cabinet fit" tolerance for the Runs tab's fit status; null while not set.
  fitTolerance?: number | null;
  // GET /api/catalog by default; tests pass their own.
  loadCatalog?: () => Promise<CatalogItem[]>;
  // EZD-2178: the Saved tab's groups; GET /api/saved-groups?library=cabinets by default, tests pass their own.
  loadGroups?: () => Promise<CabinetGroupEntry[]>;
  newId?: () => string;
  // EZD-2173: the plan under the empty cabinet screen (its selected wall); without it a row tap starts no run.
  planTarget?: CabinetPlanTarget;
};

const NO_IDS: readonly string[] = [];
const selectedIdsOf = (p: CabinetPlanTarget) => p.selectedIds();

type Tab = 'boxes' | 'runs' | 'saved';
const TABS: readonly Tab[] = ['boxes', 'runs', 'saved'];
// The line picker's "Custom boxes" choice.
const CUSTOM = { kind: 'custom' } as const;
type LineChoice = { kind: 'line'; line: string } | typeof CUSTOM;

const TRIM_TITLE: Partial<Record<LibraryTrim['kind'], MessageKey>> = {
  toe_kick: 'office.cabinets.library.trim.toe_kick',
  light_rail: 'office.cabinets.library.trim.light_rail',
  crown: 'office.cabinets.library.trim.crown',
};

export function CabinetLibrary({
  store,
  floors,
  selectionStore,
  canEdit = false,
  fitTolerance = null,
  loadCatalog = fetchCatalog,
  loadGroups = fetchCabinetGroups,
  newId,
  planTarget,
}: CabinetLibraryProps): ReactElement {
  const t = useT();
  const [tab, setTab] = useState<Tab>('boxes');
  const tabLabel: Record<Tab, MessageKey> = {
    boxes: 'office.cabinets.library.tab_boxes',
    runs: 'office.cabinets.library.tab_runs',
    saved: 'office.cabinets.library.tab_saved',
  };
  let body: ReactElement;
  if (tab === 'boxes') {
    body = (
      <BoxesTab
        store={store}
        floors={floors}
        selectionStore={selectionStore}
        canEdit={canEdit}
        loadCatalog={loadCatalog}
        newId={newId}
        planTarget={planTarget}
      />
    );
  } else if (tab === 'runs') {
    body = (
      <CabinetLibraryRuns
        store={store}
        floors={floors}
        selectionStore={selectionStore}
        fitTolerance={fitTolerance}
      />
    );
  } else {
    body = (
      <SavedTab
        store={store}
        floors={floors}
        selectionStore={selectionStore}
        canEdit={canEdit}
        load={loadGroups}
        newId={newId}
      />
    );
  }
  return (
    <div
      className={styles.panel}
      data-testid="cabinet-library"
      data-tab={tab}
      aria-label={t('office.cabinets.library.title')}
      role="region"
    >
      <Tabs look="tabs" label={t('office.cabinets.library.tabs')}>
        {TABS.map((id) => (
          <Tab
            key={id}
            selected={tab === id}
            data-testid={`cabinet-library-tab-${id}`}
            onClick={() => setTab(id)}
          >
            {t(tabLabel[id])}
          </Tab>
        ))}
      </Tabs>
      <div className={styles.body} role="tabpanel">
        {body}
      </div>
    </div>
  );
}

function DragHandle(): ReactElement {
  return (
    <svg className={styles.handle} width="10" height="14" viewBox="0 0 10 14" aria-hidden>
      {[2, 7, 12].map((y) =>
        [2.5, 7.5].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r={1.2} />),
      )}
    </svg>
  );
}

function BoxesTab({
  store,
  floors,
  selectionStore,
  canEdit,
  loadCatalog,
  newId,
  planTarget,
}: {
  store: ModelStore;
  floors?: FloorChoice;
  selectionStore: CabinetSelectionStore;
  canEdit: boolean;
  loadCatalog: () => Promise<CatalogItem[]>;
  newId?: () => string;
  planTarget?: CabinetPlanTarget;
}): ReactElement {
  const t = useT();
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<LineChoice | null>(null);
  const [picking, setPicking] = useState(false);
  const catalog = useCatalog(loadCatalog);
  const items = useMemo(() => (catalog.kind === 'ready' ? catalog.items : []), [catalog]);
  const lines = useMemo(() => libraryLines(items), [items]);
  // The first vendor line until one is picked; "Custom boxes" when the catalog has none. While the catalog loads, the
  // rows place boxes in 3" steps with no catalog item.
  const loading = catalog.kind === 'loading' && picked === null;
  const choice: LineChoice =
    picked ?? (lines[0] === undefined ? CUSTOM : { kind: 'line', line: lines[0] });
  const custom = !loading && choice.kind === 'custom';
  const line = choice.kind === 'line' ? choice.line : null;
  const lineText = loading ? '…' : (line ?? t('office.cabinets.library.custom'));
  const found = searchLibrary(query);
  const boxes = found.rows.filter((m) => m.row.section === 'boxes');
  const others = found.rows.filter((m) => m.row.section === 'trim');
  const { parsed, floorId, view } = useCabinetModel(store, floors, selectionStore);
  // EZD-2173: the plan's selection when a row was tapped with no wall selected; the panel says to select a wall until
  // the selection changes.
  const planIds = useStoreValue(planTarget, selectedIdsOf, NO_IDS);
  const [needWallAt, setNeedWallAt] = useState<readonly string[] | null>(null);
  const needWall = needWallAt !== null && needWallAt === planIds;

  const dragRow = (m: LibraryMatch) => (e: DragEvent<HTMLElement>) => {
    const d: LibraryDrag = {
      kind: 'row',
      key: m.row.key,
      width: m.width ?? m.row.width,
      custom,
      items: custom ? {} : libraryLineItems(items, line, m.row),
    };
    e.dataTransfer.setData(LIBRARY_DRAG_TYPE, JSON.stringify(d));
    e.dataTransfer.effectAllowed = 'copy';
  };
  const dragTrim = (trim: LibraryTrim) => (e: DragEvent<HTMLElement>) => {
    const d: LibraryDrag = { kind: 'trim', trim: trim.kind };
    e.dataTransfer.setData(LIBRARY_DRAG_TYPE, JSON.stringify(d));
    e.dataTransfer.effectAllowed = 'copy';
  };
  // S04 "Drag or click to add trim along the run": a click adds it to the open run.
  const addTrim =
    !canEdit || view === null
      ? undefined
      : (trim: LibraryTrim) => {
          const changes = cabinetTrimChanges(
            view,
            parsed,
            trim,
            (newId ?? (() => crypto.randomUUID()))(),
          );
          if (changes.length > 0) store.applyEdit(changes);
        };

  // Audit 2026-11-27 A20: a tap, Enter or Space on a row adds its box at the end of the run (dragging still places it).
  // EZD-2173: with no run, it starts one on the selected wall instead (one undo step, the box selected).
  const startRow =
    !canEdit || view !== null || planTarget === undefined
      ? undefined
      : (m: LibraryMatch) => {
          const wallId = cabinetStartSelectedWall(parsed, floorId, planTarget.selectedIds());
          if (wallId === null) {
            setNeedWallAt(planTarget.selectedIds());
            return;
          }
          const width = m.width ?? m.row.width;
          const nextId = newId ?? (() => crypto.randomUUID());
          const boxId = nextId();
          const rowItems = custom ? {} : libraryLineItems(items, line, m.row);
          const changes = cabinetStartTapChanges(parsed, {
            wallId,
            row: m.row,
            width,
            runId: nextId(),
            boxId,
            name: t('office.cabinets.run.new_name', { n: String(cabinetRunCount(parsed) + 1) }),
            catalogItemId: libraryItemFor(rowItems, width),
          });
          if (changes.length === 0) return;
          store.applyEdit(changes);
          setNeedWallAt(null);
          planTarget.select([]);
          selectionStore.getState().send({ type: 'set', ids: [boxId] });
        };
  const addRow =
    !canEdit || view === null
      ? startRow
      : (m: LibraryMatch) => {
          const width = m.width ?? m.row.width;
          const id = (newId ?? (() => crypto.randomUUID()))();
          const rowItems = custom ? {} : libraryLineItems(items, line, m.row);
          const changes = cabinetLibraryInsertChanges(
            view,
            m.row,
            width,
            Number.POSITIVE_INFINITY,
            id,
            libraryItemFor(rowItems, width),
          );
          if (changes.length === 0) return;
          store.applyEdit(changes);
          selectionStore.getState().send({ type: 'set', ids: [id] });
        };

  const rowItem = (m: LibraryMatch) => {
    // A search that names a width shows the code it places ("B24").
    const code = m.width === null ? m.row.label : libraryCode(m.row, m.width);
    return (
      <li
        key={m.row.key}
        className={`${styles.row} ${canEdit ? styles.draggable : ''}`}
        data-testid="cabinet-library-row"
        data-row={m.row.key}
        data-code={code}
        draggable={canEdit}
        onDragStart={canEdit ? dragRow(m) : undefined}
        title={canEdit ? t('office.cabinets.library.drag') : undefined}
        role={addRow !== undefined ? 'button' : undefined}
        tabIndex={addRow !== undefined ? 0 : undefined}
        onClick={addRow !== undefined ? () => addRow(m) : undefined}
        onKeyDown={
          addRow !== undefined
            ? (e) => {
                if (e.key !== 'Enter' && e.key !== ' ') return;
                e.preventDefault();
                addRow(m);
              }
            : undefined
        }
      >
        <span className={styles.code}>{code}</span>
        <span className={styles.name}>{t(m.row.name)}</span>
        {canEdit ? <DragHandle /> : null}
      </li>
    );
  };

  return (
    <>
      <div className={styles.search}>
        <Icon name="search" size={18} />
        <input
          type="search"
          className={styles.searchInput}
          data-testid="cabinet-library-search"
          placeholder={t('office.cabinets.library.search')}
          aria-label={t('office.cabinets.library.search')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      <div className={styles.lineWrap}>
        <button
          type="button"
          className={styles.line}
          data-testid="cabinet-library-line"
          aria-haspopup="listbox"
          aria-expanded={picking}
          onClick={() => setPicking((p) => !p)}
        >
          {t('office.cabinets.library.line', { line: lineText })}
        </button>
        {picking ? (
          <ul
            className={styles.lines}
            role="listbox"
            aria-label={t('office.cabinets.library.lines')}
            data-testid="cabinet-library-lines"
          >
            {[...lines.map((l): LineChoice => ({ kind: 'line', line: l })), CUSTOM].map((c) => {
              const key = c.kind === 'line' ? c.line : '';
              const on = c.kind === choice.kind && key === (line ?? '');
              return (
                <li
                  key={c.kind === 'line' ? `l-${c.line}` : 'custom'}
                  role="option"
                  aria-selected={on}
                  className={`${styles.lineOption} ${on ? styles.lineOn : ''}`}
                  data-testid="cabinet-library-line-option"
                  onClick={() => {
                    setPicked(c);
                    setPicking(false);
                  }}
                >
                  {c.kind === 'line' ? c.line : t('office.cabinets.library.custom')}
                </li>
              );
            })}
          </ul>
        ) : null}
      </div>
      {needWall && startRow !== undefined ? (
        <p className={styles.needWall} data-testid="cabinet-library-need-wall" role="status">
          {t('office.cabinets.start.need_wall')}
        </p>
      ) : null}
      {boxes.length + others.length + found.trims.length === 0 ? (
        <EmptyState size="list" className={styles.empty} data-testid="cabinet-library-no-match">
          {t('office.cabinets.library.no_match')}
        </EmptyState>
      ) : null}
      {boxes.length > 0 ? (
        <ul className={styles.rows} data-testid="cabinet-library-boxes">
          {boxes.map(rowItem)}
        </ul>
      ) : null}
      {others.length + found.trims.length > 0 ? (
        <>
          <span className={styles.lbl}>{t('office.cabinets.library.trim_section')}</span>
          <ul className={styles.rows} data-testid="cabinet-library-trim">
            {others.map(rowItem)}
            {found.trims.length > 0 ? (
              <li className={styles.row} data-testid="cabinet-library-trim-row">
                <span className={styles.trims}>
                  {found.trims.map(({ trim }, i) => (
                    // EZD-1986 (audit F9; board S04Cabinets "TK / LR / CM"): the codes run as text in the code
                    // column, split by slashes as on the board; each code is still its own button.
                    <Fragment key={trim.kind}>
                      {i > 0 ? (
                        <span className={styles.trimSep} aria-hidden="true">
                          /
                        </span>
                      ) : null}
                      <button
                        type="button"
                        className={styles.trim}
                        data-testid={`cabinet-library-trim-${trim.kind}`}
                        draggable={canEdit}
                        onDragStart={canEdit ? dragTrim(trim) : undefined}
                        disabled={addTrim === undefined}
                        title={t(TRIM_TITLE[trim.kind] ?? 'office.cabinets.library.row.trim')}
                        onClick={() => addTrim?.(trim)}
                      >
                        {trim.code}
                      </button>
                    </Fragment>
                  ))}
                </span>
                <span className={styles.name}>{t('office.cabinets.library.row.trim')}</span>
              </li>
            ) : null}
          </ul>
        </>
      ) : null}
    </>
  );
}

export function CabinetLibraryRuns({
  store,
  floors,
  selectionStore,
  fitTolerance,
}: {
  store: ModelStore;
  floors?: FloorChoice;
  selectionStore: CabinetSelectionStore;
  fitTolerance: number | null;
}): ReactElement {
  const t = useT();
  const { parsed, floorId, view } = useCabinetModel(store, floors, selectionStore);
  const openRun = useStore(selectionStore, (s) => s.openRun);
  const runs = cabinetRuns(parsed, floorId);
  if (runs.length === 0) {
    return (
      <EmptyState size="list" className={styles.empty} data-testid="cabinet-library-no-runs">
        {t('office.cabinets.library.no_runs')}
      </EmptyState>
    );
  }
  return (
    <ul className={styles.rows} data-testid="cabinet-library-runs">
      {runs.map((run) => {
        const v = cabinetView(parsed, floorId, run.id);
        if (v === null) return null;
        const fit = cabinetViewFit(v, fitTolerance);
        const status = v.offWall
          ? t('office.cabinets.not_on_wall')
          : fit === null
            ? null
            : fit.fits
              ? t('office.cabinets.library.fit_ok')
              : t(
                  fit.gap < 0
                    ? 'office.cabinets.library.fit_long'
                    : 'office.cabinets.library.fit_short',
                  {
                    gap: inchText(Math.abs(fit.gap)),
                  },
                );
        const open = view !== null && view.run.id === run.id;
        return (
          <li key={run.id}>
            <button
              type="button"
              className={`${styles.run} ${open ? styles.runOn : ''}`}
              data-testid="cabinet-library-run"
              data-run-id={run.id}
              aria-current={open ? 'true' : undefined}
              onClick={() => openRun(run.id)}
            >
              <span className={styles.runName}>{v.summary.name}</span>
              <span className={styles.runMeta}>
                {t('office.cabinets.boxes', { count: v.summary.boxCount })}
                {status !== null ? (
                  <span
                    className={fit?.fits === true && !v.offWall ? styles.fitOk : styles.fitWarn}
                    data-testid="cabinet-library-run-fit"
                    data-fit={v.offWall ? 'off_wall' : fit?.fits === true ? 'fits' : 'mismatch'}
                  >
                    {' · '}
                    {status}
                  </span>
                ) : null}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export type CabinetSavedState =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'ready'; groups: CabinetGroupEntry[] };

// EZD-2178: the company's cabinet groups, by name, read again after a save on the run screen.
function SavedTab({
  store,
  floors,
  selectionStore,
  canEdit,
  load,
  newId,
}: {
  store: ModelStore;
  floors?: FloorChoice;
  selectionStore: CabinetSelectionStore;
  canEdit: boolean;
  load: () => Promise<CabinetGroupEntry[]>;
  newId?: () => string;
}): ReactElement {
  const [state, setState] = useState<CabinetSavedState>({ kind: 'loading' });
  const saves = useSyncExternalStore(cabinetGroupSaves.subscribe, cabinetGroupSaves.get, cabinetGroupSaves.get);
  useEffect(() => {
    let live = true;
    load().then(
      (groups) => live && setState({ kind: 'ready', groups }),
      () => live && setState({ kind: 'failed' }),
    );
    return () => {
      live = false;
    };
  }, [load, saves]);
  const { view } = useCabinetModel(store, floors, selectionStore);
  // A tap, Enter or Space puts a copy at the end of the open run, selected.
  const add =
    !canEdit || view === null
      ? undefined
      : (g: CabinetGroupEntry) => {
          const r = cabinetGroupPlaceChanges(
            view,
            g.data,
            Number.POSITIVE_INFINITY,
            newId ?? (() => crypto.randomUUID()),
          );
          if (r.changes.length === 0) return;
          store.applyEdit(r.changes);
          selectionStore.getState().send({ type: 'set', ids: r.ids });
        };
  return <CabinetSavedList state={state} canEdit={canEdit} add={add} />;
}

// The Saved tab's list: each group's name and box count; with Edit model and the lock a row drags (carrying the
// group's objects) and, with a run open, a tap adds it.
export function CabinetSavedList({
  state,
  canEdit,
  add,
}: {
  state: CabinetSavedState;
  canEdit: boolean;
  add?: (g: CabinetGroupEntry) => void;
}): ReactElement {
  const t = useT();
  if (state.kind === 'loading') return <></>;
  if (state.kind === 'failed') {
    return (
      <EmptyState size="list" className={styles.empty} data-testid="cabinet-library-saved-failed">
        {t('office.saved_groups.load_failed')}
      </EmptyState>
    );
  }
  if (state.groups.length === 0) {
    return (
      <EmptyState size="list" className={styles.empty} data-testid="cabinet-library-saved-empty">
        {t('office.cabinets.library.saved_empty')}
      </EmptyState>
    );
  }
  const drag = (g: CabinetGroupEntry) => (e: DragEvent<HTMLElement>) => {
    e.dataTransfer.setData(CABINET_GROUP_DRAG_TYPE, JSON.stringify(g.data));
    e.dataTransfer.effectAllowed = 'copy';
  };
  return (
    <ul className={styles.rows} data-testid="cabinet-library-saved">
      {state.groups.map((g) => {
        const rows = cabinetGroupRows(g.data);
        const boxes = [...rows.base, ...rows.upper].filter((m) => m.type === 'cabinet_box').length;
        return (
          <li
            key={g.id}
            className={`${styles.row} ${styles.savedRow} ${canEdit ? styles.draggable : ''}`}
            data-testid="cabinet-library-saved-group"
            data-group-id={g.id}
            draggable={canEdit}
            onDragStart={canEdit ? drag(g) : undefined}
            title={canEdit ? t('office.cabinets.library.drag') : undefined}
            role={add !== undefined ? 'button' : undefined}
            tabIndex={add !== undefined ? 0 : undefined}
            onClick={add !== undefined ? () => add(g) : undefined}
            onKeyDown={
              add !== undefined
                ? (e) => {
                    if (e.key !== 'Enter' && e.key !== ' ') return;
                    e.preventDefault();
                    add(g);
                  }
                : undefined
            }
          >
            <span className={styles.name}>{g.name}</span>
            <span className={styles.runMeta}>{t('office.cabinets.boxes', { count: boxes })}</span>
            {canEdit ? <DragHandle /> : null}
          </li>
        );
      })}
    </ul>
  );
}
