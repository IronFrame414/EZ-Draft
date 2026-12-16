'use client';
// EZD-904 (S11 Controls, left panel; board S11 left panel; AC-EZD-904-1, -2; vault/build/assumptions/EZD-904.md
// Settled "Reference mode shell", "Which tabs and rows now", "View state", "Layer list", "Options and opacity",
// "Default colour and recolor"): the reference mode's left panel. Tabs Layers (default) and Files (the Markup tab
// comes with EZD-907). Layers: "This project" with the EZ model row (eye, object count); "DXF layers" with
// "{total} · {shown} shown" and one row per file layer in file order (eye, swatch, name, count or "Converted"; a
// hidden row dimmed with visibility_off), virtualized past 50 rows; a row click selects it and shows the action box:
// "{name} · {count} objects", the options menu (Isolate layer, Show all, Reset color, Snap on/off) and the reference
// opacity slider (10–100% in steps of 5). The swatch shows the drawn colour and opens a row of palette colours. Every
// change is view state only (reference-view.ts); nothing is written. It is part of the lazy reference module, so its
// words (screen "reference") reach only pages with a reference.
// EZD-921 (S11 Decisions 9; vault/build/assumptions/EZD-921.md Settled "One label"): the Files tab row reads
// "{file name} · Arch rev {X} · {received date}"; a reference with no letter shows no revision text.
// EZD-903 (S11 Decisions 2; S11 Files tab): the Files tab also has the alignment (AlignmentSection.tsx): the readout
// for everyone; with Upload references (`align`) the pick, the offset and rotation fields and the floor.
// EZD-908 (S11 Upload new version; vault/build/assumptions/EZD-908.md Settled "Upload new version"): the Files tab also
// lists the project's reference files with their versions (ReferenceVersions.tsx), with "Upload new version" for
// Upload references (`align` is given only then).
// EZD-907 (S11 Tab: Markup, Layer row: Markup; vault/build/assumptions/EZD-907.md Settled "Markup tab and This project
// row"): with the markup store, the tabs are Layers, Markup, Files; This project adds the Markup row (eye, "{c} clouds
// · {p} pins") after EZ model; the Markup tab lists the reference's markup (MarkupTab.tsx).
// EZD-906 (S11 Convert layer, Convert all / Convert none; vault/build/assumptions/EZD-906.md Settled "The action box's
// result line", "Convert all and Convert none", "Who may convert"): with Edit model (`convert` is given only then) the
// action box adds "Converts to {role}. Original layer stays as reference.", the role select (the detector's four) and
// Convert, which sends the layer to Import review; a converted layer's Convert is off, as is every Convert while the
// session is view only. The Files tab adds "Convert…", EZD-306's conversion dialog for this reference's layers not
// converted yet (Convert all, Convert some layers, Keep as reference only).
import { useMemo, useState, useSyncExternalStore, type ReactElement } from 'react';
import { DxfConversionDialog } from '../../components/imports/DxfConversion';
import { DXF_LAYER_ROLES, guessLayerRole, type DxfLayerRole } from '../../lib/imports/dxf-layers';
import { Icon } from '../../components/icon/Icon';
import { Menu, MenuItem } from '../../components/menu/Menu';
import { Tab, Tabs } from '../../components/panel/Tabs';
import type { ModelStore } from '../../editor/model/model-store';
import { tokenRgb } from '../../editor/plan/color';
import { useT } from '../../lib/messages';
import { archRevLabel, receivedDate } from '../../lib/reference/arch-rev-label';
import type { MessageKey } from '../../server/messages/catalog';
import touch from '../../styles/touch.module.css';
import {
  RECOLOR_TOKENS,
  drawnLayerColor,
  readableShade,
  rgbHex,
  type RecolorToken,
} from './reference-color';
import {
  REFERENCE_OPACITY_MAX,
  REFERENCE_OPACITY_MIN,
  REFERENCE_OPACITY_STEP,
  layerCounts,
  type ReferenceView,
  type ReferenceViewLayer,
  type ReferenceViewState,
} from './reference-view';
import styles from './ReferencePanel.module.css';
import { AlignmentSection, type ReferenceAlign } from './AlignmentSection';
import { ReferenceVersions } from './ReferenceVersions';
import type { MarkupStore } from './markup-store';
import { MarkupRow, MarkupTab } from './MarkupTab';
import { asConvert, type ConvertBody, type ConvertProp, type ReferenceConvert } from './convert';

/** Rows drawn past this many are virtualized (11 rule 9). */
export const REFERENCE_LIST_VIRTUAL_AFTER = 50;
/** One layer row's height (px), as the CSS's .layer. */
export const REFERENCE_ROW_PX = 28;
// EZD-2131 (11 Accessibility "iPad touch targets at least 44 px"): on a touch screen a row is 44 px high
// (ReferencePanel.module.css, the coarse block's .layer), so the long list's window is counted in 44 px rows there.
export const REFERENCE_TOUCH_ROW_PX = 44;
const rowPxNow = (): number =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(any-pointer: coarse)').matches
    ? REFERENCE_TOUCH_ROW_PX
    : REFERENCE_ROW_PX;
// Rows drawn past each edge of the visible window.
const OVERSCAN = 8;

const TOKEN_NAME: Record<RecolorToken, MessageKey> = {
  '--ez-ink': 'office.reference.color_ink',
  '--ez-slate-500': 'office.reference.color_slate',
  '--ez-cobalt': 'office.reference.color_cobalt',
  '--ez-red': 'office.reference.color_red',
  '--ez-amber': 'office.reference.color_amber',
  '--ez-green': 'office.reference.color_green',
};

type Tabbed = 'layers' | 'markup' | 'files';

/**
 * EZD-921: the Files tab's current file row, "{file name} · Arch rev {X} · {received date}"; a part that is unknown
 * (no letter typed, no received time) is left out with its separator.
 */
export function ReferenceFileRow(props: {
  state: Pick<ReferenceViewState, 'fileName' | 'revLabel' | 'receivedAt'>;
  timeZone?: string;
}): ReactElement {
  const t = useT();
  const s = props.state;
  return (
    <div className={styles.fileRow} data-testid="reference-file-row">
      <Icon name="description" size={18} />
      <span className={styles.name}>
        {[
          s.fileName || null,
          archRevLabel(s.revLabel, t),
          receivedDate(s.receivedAt, props.timeZone),
        ]
          .filter((part): part is string => part !== null)
          .join(' · ')}
      </span>
    </div>
  );
}

const noStore = () => () => {};
const noCount = () => 0;

export function ReferencePanel(props: {
  view: ReferenceView;
  store: Pick<ModelStore, 'getState' | 'subscribe'> | null;
  // EZD-903: given only with Upload references.
  align?: ReferenceAlign | null;
  // EZD-908: the project, for the Files tab's versions.
  projectId?: string;
  // EZD-907: the reference's markup.
  markup?: MarkupStore | null;
  // EZD-906: converting layers, with Edit model.
  convert?: ConvertProp;
}): ReactElement {
  const t = useT();
  const { view, store } = props;
  const convert = useMemo(
    () => asConvert(props.convert, props.projectId, view),
    [props.convert, props.projectId, view],
  );
  const s = useSyncExternalStore(view.subscribe, view.get, view.get);
  const objects = useSyncExternalStore(
    store?.subscribe ?? noStore,
    store ? () => store.getState().objects.size : noCount,
    store ? () => store.getState().objects.size : noCount,
  );
  const [tab, setTab] = useState<Tabbed>('layers');
  const tabButton = (id: Tabbed, key: MessageKey) => (
    <Tab
      selected={tab === id}
      className={touch.target}
      data-testid={`reference-tab-${id}`}
      onClick={() => setTab(id)}
    >
      {t(key)}
    </Tab>
  );
  const selected = s.layers.find((l) => l.name === s.selected) ?? null;
  const counts = layerCounts(s);
  const modelName = t('office.reference.ez_model');

  return (
    <div className={styles.panel} data-testid="reference-panel" data-tab={tab}>
      <Tabs look="tabs" label={t('office.reference.tabs')}>
        {tabButton('layers', 'office.reference.tab_layers')}
        {props.markup ? tabButton('markup', 'office.reference.tab_markup') : null}
        {tabButton('files', 'office.reference.tab_files')}
      </Tabs>
      {tab === 'markup' && props.markup ? (
        <MarkupTab store={props.markup} view={view} />
      ) : tab === 'files' ? (
        <div className={styles.body} role="tabpanel" data-testid="reference-files">
          <span className={styles.lbl}>{t('office.reference.files_current')}</span>
          <ReferenceFileRow state={s} />
          {convert ? <ConvertFiles convert={convert} state={s} /> : null}
          <AlignmentSection view={view} align={props.align ?? null} store={store} />
          {props.projectId !== undefined ? (
            <ReferenceVersions projectId={props.projectId} canUpload={!!props.align} />
          ) : null}
        </div>
      ) : (
        <>
          <div className={styles.body} role="tabpanel" data-testid="reference-layers">
            <span className={styles.lbl}>{t('office.reference.this_project')}</span>
            <div
              className={`${styles.layer} ${s.modelEye ? '' : styles.off}`}
              data-testid="reference-row-model"
            >
              <EyeButton
                on={s.modelEye}
                name={modelName}
                testId="reference-eye-model"
                onClick={() => view.setModelEye(!s.modelEye)}
              />
              <span className={styles.swatch} style={{ background: 'var(--ez-ink)' }} />
              <span className={styles.name}>{modelName}</span>
              <span className={styles.count} data-testid="reference-model-count">
                {objects}
              </span>
            </div>
            {props.markup ? (
              <MarkupRow store={props.markup} eyeButton={(o) => <EyeButton {...o} />} />
            ) : null}
            <div className={styles.header}>
              <span className={styles.lblInline}>{t('office.reference.dxf_layers')}</span>
              <span className={styles.count} data-testid="reference-layer-counts">
                {t('office.reference.layers_header', { total: counts.total, shown: counts.shown })}
              </span>
            </div>
            <LayerList view={view} layers={s.layers} selected={s.selected} />
          </div>
          {selected !== null ? (
            <ActionBox view={view} layer={selected} opacity={s.opacity} convert={convert} />
          ) : null}
          {selected === null ? <Opacity view={view} opacity={s.opacity} /> : null}
        </>
      )}
    </div>
  );
}

function EyeButton(props: { on: boolean; name: string; testId: string; onClick: () => void }) {
  const t = useT();
  const { on, name } = props;
  return (
    <button
      type="button"
      className={`${styles.icon} ${touch.target}`}
      data-testid={props.testId}
      data-on={on ? 'true' : 'false'}
      aria-pressed={on}
      aria-label={t(on ? 'office.left_panel.hide' : 'office.left_panel.show', { layer: name })}
      onClick={props.onClick}
    >
      <Icon name={on ? 'visibility' : 'visibility_off'} size={18} />
    </button>
  );
}

function LayerList(props: {
  view: ReferenceView;
  layers: readonly ReferenceViewLayer[];
  selected: string | null;
}) {
  const { view, layers, selected } = props;
  const [picking, setPicking] = useState<string | null>(null);
  const [rowPx] = useState(rowPxNow);
  // The scroller's window: its scroll and height (20 rows, the CSS's max-height, until it first scrolls).
  const [win, setWin] = useState(() => ({ top: 0, height: 20 * rowPxNow() }));
  const row = (l: ReferenceViewLayer) => (
    <LayerRow
      key={l.name}
      view={view}
      layer={l}
      selected={l.name === selected}
      picking={picking === l.name}
      onPick={(on) => setPicking(on ? l.name : null)}
    />
  );
  if (layers.length <= REFERENCE_LIST_VIRTUAL_AFTER) {
    return (
      <div className={styles.list} role="list" data-testid="reference-layer-list">
        {layers.map(row)}
      </div>
    );
  }
  // Virtualized: only the rows in the scroller's window (and a few past it) are drawn; each row is one height.
  const first = Math.max(0, Math.floor(win.top / rowPx) - OVERSCAN);
  const last = Math.min(layers.length, Math.ceil((win.top + win.height) / rowPx) + OVERSCAN);
  return (
    <div
      className={`${styles.list} ${styles.virtual}`}
      role="list"
      data-testid="reference-layer-list"
      data-virtual="true"
      onScroll={(e) =>
        setWin({ top: e.currentTarget.scrollTop, height: e.currentTarget.clientHeight })
      }
    >
      <div style={{ height: first * rowPx }} />
      {layers.slice(first, last).map(row)}
      <div style={{ height: (layers.length - last) * rowPx }} />
    </div>
  );
}

function LayerRow(props: {
  view: ReferenceView;
  layer: ReferenceViewLayer;
  selected: boolean;
  picking: boolean;
  onPick: (on: boolean) => void;
}) {
  const t = useT();
  const { view, layer: l, selected, picking } = props;
  const color = rgbHex(drawnLayerColor(l.fileColor, l.recolor));
  return (
    <div role="listitem" className={styles.item}>
      <div
        className={[styles.layer, l.visible ? '' : styles.off, selected ? styles.selected : '']
          .filter(Boolean)
          .join(' ')}
        data-testid={`reference-layer-${l.name}`}
        data-visible={l.visible ? 'true' : 'false'}
        data-selected={selected ? 'true' : 'false'}
      >
        <EyeButton
          on={l.visible}
          name={l.name}
          testId={`reference-eye-${l.name}`}
          onClick={() => view.setEye(l.name, !l.visible)}
        />
        <button
          type="button"
          className={`${styles.swatchButton} ${touch.target}`}
          data-testid={`reference-swatch-${l.name}`}
          data-color={color}
          aria-expanded={picking}
          aria-label={t('office.reference.recolor', { layer: l.name })}
          onClick={() => props.onPick(!picking)}
        >
          <span className={styles.swatch} style={{ background: color }} />
        </button>
        <button
          type="button"
          className={styles.layerName}
          data-testid={`reference-select-${l.name}`}
          aria-pressed={selected}
          onClick={() => view.select(l.name)}
        >
          {l.name}
        </button>
        {l.converted ? (
          <span className={styles.converted}>{t('office.reference.converted')}</span>
        ) : (
          <span className={styles.count}>{l.count}</span>
        )}
      </div>
      {picking ? (
        <div
          className={styles.colors}
          role="group"
          aria-label={t('office.reference.recolor', { layer: l.name })}
          data-testid={`reference-colors-${l.name}`}
        >
          {RECOLOR_TOKENS.map((token) => (
            <button
              key={token}
              type="button"
              className={`${styles.colorChoice} ${touch.target}`}
              data-testid={`reference-color-${token.slice(5)}`}
              aria-pressed={l.recolor === token}
              aria-label={t(TOKEN_NAME[token])}
              onClick={() => {
                view.setColor(l.name, token);
                props.onPick(false);
              }}
            >
              <span
                className={styles.swatch}
                style={{ background: rgbHex(readableShade(tokenRgb(token))) }}
              />
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function ActionBox(props: {
  view: ReferenceView;
  layer: ReferenceViewLayer;
  opacity: number;
  convert: ReferenceConvert | null;
}) {
  const t = useT();
  const { view, layer: l } = props;
  return (
    <div className={styles.action} data-testid="reference-action-box">
      <div className={styles.actionHead}>
        <span className={styles.actionTitle} data-testid="reference-action-title">
          {t('office.reference.action_title', { layer: l.name, count: l.count })}
        </span>
        <Menu
          label={t('office.reference.options', { layer: l.name })}
          trigger={<Icon name="more_horiz" size={18} />}
          triggerClassName={`${styles.options} ${touch.target}`}
          triggerTestId="reference-options"
          contentClassName={styles.menu}
          contentTestId="reference-options-menu"
        >
          <MenuItem
            className={styles.menuItem}
            testId="reference-isolate"
            onSelect={() => view.isolate(l.name)}
          >
            {t('office.reference.isolate')}
          </MenuItem>
          <MenuItem
            className={styles.menuItem}
            testId="reference-show-all"
            onSelect={() => view.showAll()}
          >
            {t('office.reference.show_all')}
          </MenuItem>
          <MenuItem
            className={styles.menuItem}
            testId="reference-reset-color"
            onSelect={() => view.resetColor(l.name)}
          >
            {t('office.reference.reset_color')}
          </MenuItem>
          <MenuItem
            className={styles.menuItem}
            testId="reference-snap"
            onSelect={() => view.setSnap(l.name, !l.snap)}
          >
            {t(l.snap ? 'office.reference.snap_off' : 'office.reference.snap_on')}
          </MenuItem>
        </Menu>
      </div>
      {props.convert ? <ConvertLayer key={l.name} layer={l} convert={props.convert} /> : null}
      <Opacity view={view} opacity={props.opacity} />
    </div>
  );
}

const ROLE_WORD: Record<DxfLayerRole, MessageKey> = {
  walls: 'office.reference.convert_role_walls',
  doors: 'office.reference.convert_role_doors',
  windows: 'office.reference.convert_role_windows',
  rooms: 'office.reference.convert_role_rooms',
};

// Runs one conversion: off while it starts; a refusal shows the failed line.
function useStart(convert: ReferenceConvert) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const run = async (body: ConvertBody) => {
    setBusy(true);
    setFailed(false);
    try {
      await convert.start(body);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  return { busy, failed, run };
}

function ConvertLayer(props: { layer: ReferenceViewLayer; convert: ReferenceConvert }) {
  const t = useT();
  const { layer: l, convert } = props;
  const [role, setRole] = useState<DxfLayerRole>(() => guessLayerRole(l.name));
  const { busy, failed, run } = useStart(convert);
  return (
    <div className={styles.convert} data-testid="reference-convert-box">
      <p className={styles.convertText} data-testid="reference-convert-result">
        {t('office.reference.convert_result', { role: t(ROLE_WORD[role]) })}
      </p>
      <div className={styles.convertRow}>
        <select
          className={styles.select}
          data-testid="reference-convert-role"
          aria-label={t('office.dxf.role_label', { layer: l.name })}
          value={role}
          disabled={l.converted}
          onChange={(e) => setRole(e.currentTarget.value as DxfLayerRole)}
        >
          {DXF_LAYER_ROLES.map((r) => (
            <option key={r} value={r}>
              {t(`office.dxf.role_${r}`)}
            </option>
          ))}
        </select>
        <button
          type="button"
          className={`${styles.convertButton} ${touch.target}`}
          data-testid="reference-convert"
          disabled={!convert.may || l.converted || busy}
          onClick={() => void run({ layers: [{ name: l.name, role }], picks: [] })}
        >
          {t('office.reference.convert')}
        </button>
      </div>
      {failed ? (
        <p className={styles.problem} role="alert" data-testid="reference-convert-failed">
          {t('office.reference.convert_failed')}
        </p>
      ) : null}
    </div>
  );
}

// The Files tab's "Convert…": EZD-306's dialog over the layers not converted yet; Keep as reference only does nothing.
function ConvertFiles(props: { convert: ReferenceConvert; state: ReferenceViewState }) {
  const t = useT();
  const { convert, state } = props;
  const [open, setOpen] = useState(false);
  const { busy, failed, run } = useStart(convert);
  const layers = state.layers.filter((l) => !l.converted).map((l) => l.name);
  return (
    <div className={styles.convert}>
      <button
        type="button"
        className={`${styles.convertButton} ${touch.target}`}
        data-testid="reference-convert-files"
        disabled={!convert.may || busy || layers.length === 0}
        onClick={() => setOpen(true)}
      >
        {t('office.reference.convert_files')}
      </button>
      {failed ? (
        <p className={styles.problem} role="alert" data-testid="reference-convert-failed">
          {t('office.reference.convert_failed')}
        </p>
      ) : null}
      {open ? (
        <DxfConversionDialog
          name={state.fileName ?? ''}
          layers={layers}
          askRev={false}
          allSuggested
          onDone={(choice) => {
            setOpen(false);
            if (choice.layers.length > 0) void run({ layers: choice.layers, picks: [] });
          }}
        />
      ) : null}
    </div>
  );
}

function Opacity(props: { view: ReferenceView; opacity: number }) {
  const t = useT();
  const label = t('office.reference.opacity');
  return (
    <label className={styles.opacity}>
      <span>{label}</span>
      <input
        type="range"
        className={styles.slider}
        data-testid="reference-opacity"
        min={REFERENCE_OPACITY_MIN}
        max={REFERENCE_OPACITY_MAX}
        step={REFERENCE_OPACITY_STEP}
        value={props.opacity}
        aria-label={label}
        onChange={(e) => props.view.setOpacity(Number(e.currentTarget.value))}
      />
      <span className={styles.percent} data-testid="reference-opacity-value">
        {t('office.reference.opacity_value', { percent: props.opacity })}
      </span>
    </label>
  );
}
