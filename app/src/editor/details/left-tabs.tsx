'use client';
// EZD-801 (S10 Layout "Left panel: Parts / Layers / Library tabs"; S10 Controls Tab: Parts (default), Tab: Layers,
// Tab: Library, Part row, Line role row, Hatch swatch; board S10Detail; vault/build/assumptions/EZD-801.md Settled
// "How the detail canvas draws": the left panel is a slot registry): the detail editor's left panel tabs, in order.
// A later ticket fills a tab (or adds one) here; DetailLeftPanel.tsx only draws the tab row and the open tab.
// - Parts: the parts list (name, size note, qty, "ex." for existing), the line roles with their pen widths, and the
//   board's four hatch swatches. The role and hatch picked are the ones the detail tools (EZD-802 on) draw with.
// - Layers: the detail's layers, each shown or hidden; Add layer (Edit model).
// - EZD-808 (S10 Tab: Layers, Decision 4; vault/build/assumptions/EZD-808.md Settled "Layers"): each layer row also
//   renames the layer (saved on blur or Enter; a blank name goes back) and picks the active layer, the one new shapes
//   go on (editor state, not saved). A new layer becomes the active one. Steps as layers: the user shows and hides
//   layers; a hidden layer does not print.
// - EZD-812: a detail with an underlay lists it last in Layers with its own eye (not a drawing layer: it holds no
//   shapes, cannot be active, renamed or printed).
// - EZD-804 (S10 Hatch swatch; Settled "The ten standard hatches", "Custom hatches"): the swatch row holds the ten
//   standard hatches (the board's four first), then the company's custom hatches by name. A Line role or Hatch pick
//   also applies to the canvas's selection (DetailEditor.tsx).
// - EZD-817 (AC-EZD-817-1; S10 Add part; S15h Tab: Parts): under the parts list, Add part (Edit model) opens the
//   company's parts (Settings > Libraries > Parts) by name with their sizes; a pick adds it as a parts-list row (qty 1).
//   The row's qty, existing mark and shape link are EZD-806.
// - EZD-806 (AC-EZD-806-1; S10 Part row; Settled "Part fields"): Add part links the canvas's selected shapes to the new
//   row; a row click picks the part and selects its shapes on the canvas (the row tinted, as the board's Steel rod
//   row); the picked row, when the detail can be edited, shows its qty to type (a whole number ≥ 1) and an "ex."
//   (existing) mark in place of the qty.
// - Library: "In this project" (newest first; a click opens it) with "+ New detail", then "Company library"
//   (EZD-814 fills it and copies from it).
import type { DetailData, LineRole } from '@ezdraft/geometry';
import { DETAIL_HATCHES, DETAIL_LAYERS_MAX, LINE_ROLES } from '@ezdraft/geometry';
import type { HatchPick } from './detail-arrange';
import { useState, type ReactElement } from 'react';
import { useT } from '../../lib/messages';
import type { MessageKey } from '../../server/messages/catalog';
import type { DetailEntry } from './detail-model';
import {
  PEN_WIDTH_MM,
  activeLayerFor,
  withLayerName,
  partShapes,
  withLibraryPart,
  withLayerVisible,
  withPartExisting,
  withPartQty,
  withNewLayer,
} from './detail-model';
import { commitOnEnter } from './inspector-sections';
import styles from './DetailEditor.module.css';
import touch from '../../styles/touch.module.css';

export type LeftTab = 'parts' | 'layers' | 'library';
/** The ten standard hatches in schema order (the board's four first); `custom` is a company library hatch. */
const STANDARD_HATCHES = DETAIL_HATCHES.filter((h) => h !== 'custom');

export type DetailLeftPanelProps = {
  tab: LeftTab;
  onTab: (tab: LeftTab) => void;
  detail: DetailData | null;
  details: readonly DetailEntry[];
  library: readonly { id: string; title: string; scale: string }[];
  currentId: string | null;
  onOpen: (id: string) => void;
  /** "+ New detail"; absent in view only. */
  onNew?: () => void;
  role: LineRole;
  onRole: (role: LineRole) => void;
  hatch: HatchPick;
  onHatch: (hatch: HatchPick) => void;
  /** EZD-804: the company's custom hatches (library_item kind `hatch`), by name. */
  customHatches?: readonly { id: string; name: string }[];
  /** EZD-817: the company's parts (library_item kind `part`), by name, for Add part. */
  libraryParts?: readonly { id: string; name: string; size: string }[];
  /** Saves the detail; absent in view only. */
  edit?: (next: DetailData) => void;
  /** EZD-806: the canvas's selected shapes (Add part links them), the part picked by a row click, and the pick. */
  selection?: readonly string[];
  pickedPart?: string | null;
  onPickPart?: (id: string) => void;
  /** EZD-808: the layer picked as active (new shapes go on it), and the pick. */
  activeLayer?: string | null;
  onActiveLayer?: (id: string) => void;
  /** EZD-812: the underlay's eye (editor state; the underlay never prints). */
  underlayShown?: boolean;
  onUnderlayShown?: (shown: boolean) => void;
  /** EZD-814: copies a company library row into the project (Edit model, the lock held); absent otherwise. */
  onCopy?: (libraryId: string) => void;
  /** EZD-814: saves the open detail to the company library (Edit catalog); absent otherwise. */
  onSaveToLibrary?: () => void;
  /** EZD-814: the last copy or save's outcome line, if any. */
  libraryNote?: { key: MessageKey; failed: boolean } | null;
};

function PartsTab({
  detail,
  role,
  onRole,
  hatch,
  onHatch,
  edit,
  customHatches = [],
  libraryParts = [],
  selection = [],
  pickedPart = null,
  onPickPart,
}: DetailLeftPanelProps) {
  const t = useT();
  const [adding, setAdding] = useState(false);
  return (
    <>
      {detail === null ? null : (
        <section aria-label={t('office.detail.parts_list')}>
          <div className={styles.lblRow}>
            <span className={styles.lbl}>{t('office.detail.parts_list')}</span>
            <span className={styles.lblEnd}>{t('office.detail.qty')}</span>
          </div>
          <ul className={styles.list} data-testid="detail-parts">
            {detail.parts.map((part) => {
              // The row shows picked while the canvas selection is still the part's shapes.
              const on = pickedPart === part.id && sameIds(partShapes(detail, part.id), selection);
              const editing = on && edit !== undefined;
              return (
                <li
                  key={part.id}
                  className={on ? `${styles.partRow} ${styles.rowOn}` : styles.partRow}
                  data-testid="detail-part-row"
                >
                  <button
                    type="button"
                    className={styles.partPick}
                    aria-pressed={on}
                    onClick={() => onPickPart?.(part.id)}
                  >
                    <span className={styles.partText}>
                      <span className={styles.partName}>{part.name}</span>
                      <span className={styles.partSize}>{part.size}</span>
                    </span>
                    {editing ? null : (
                      <span className={styles.partQty} data-testid="detail-part-qty">
                        {part.existing ? t('office.detail.existing_qty') : part.qty}
                      </span>
                    )}
                  </button>
                  {editing ? (
                    <span className={styles.partEdit}>
                      <PartQty
                        qty={part.qty}
                        label={t('office.detail.part_qty', { name: part.name })}
                        disabled={part.existing}
                        onCommit={(typed) => {
                          const next = withPartQty(detail, part.id, typed);
                          if (next !== null) edit(next);
                          return next !== null;
                        }}
                      />
                      <label className={styles.partEx}>
                        <input
                          type="checkbox"
                          className={touch.hitArea}
                          checked={part.existing}
                          aria-label={t('office.detail.part_existing', { name: part.name })}
                          onChange={(e) => {
                            const next = withPartExisting(detail, part.id, e.target.checked);
                            if (next !== null) edit(next);
                          }}
                        />
                        {t('office.detail.existing_qty')}
                      </label>
                    </span>
                  ) : null}
                </li>
              );
            })}
          </ul>
          {edit === undefined ? null : (
            <button
              type="button"
              className={styles.linkButton}
              aria-expanded={adding}
              data-testid="detail-add-part"
              onClick={() => setAdding((a) => !a)}
            >
              {t('office.detail.add_part')}
            </button>
          )}
          {edit === undefined || !adding ? null : (
            <ul
              className={styles.list}
              data-testid="detail-add-part-list"
              aria-label={t('office.detail.add_part')}
            >
              {libraryParts.length === 0 ? (
                <li className={styles.partSize}>{t('office.detail.add_part_empty')}</li>
              ) : (
                libraryParts.map((p) => (
                  <li key={p.id}>
                    <button
                      type="button"
                      className={styles.libRow}
                      data-testid="detail-add-part-item"
                      onClick={() => {
                        edit(withLibraryPart(detail, crypto.randomUUID(), p, selection));
                        setAdding(false);
                      }}
                    >
                      <span className={styles.partText}>
                        <span className={styles.partName}>{p.name}</span>
                        <span className={styles.partSize}>{p.size}</span>
                      </span>
                    </button>
                  </li>
                ))
              )}
            </ul>
          )}
        </section>
      )}
      <section aria-label={t('office.detail.line_role')}>
        <span className={styles.lbl}>{t('office.detail.line_role')}</span>
        <div className={styles.list} role="radiogroup" aria-label={t('office.detail.line_role')}>
          {LINE_ROLES.map((r) => (
            <button
              key={r}
              type="button"
              role="radio"
              aria-checked={role === r}
              disabled={edit === undefined}
              className={role === r ? `${styles.roleRow} ${styles.rowOn}` : styles.roleRow}
              onClick={() => onRole(r)}
            >
              <span className={styles.roleLine} data-role={r} aria-hidden="true" />
              <span className={styles.roleName}>{t(`office.detail.role.${r}` as MessageKey)}</span>
              <span className={styles.roleWidth}>
                {t('office.detail.pen_mm', { width: PEN_WIDTH_MM[r] })}
              </span>
            </button>
          ))}
        </div>
      </section>
      <section aria-label={t('office.detail.hatch')}>
        <span className={styles.lbl}>{t('office.detail.hatch')}</span>
        <div className={styles.swatches} role="radiogroup" aria-label={t('office.detail.hatch')}>
          {STANDARD_HATCHES.map((h) => {
            const on = hatch.pattern === h;
            return (
              <button
                key={h}
                type="button"
                role="radio"
                aria-checked={on}
                disabled={edit === undefined}
                className={on ? `${styles.swatch} ${styles.swatchOn}` : styles.swatch}
                onClick={() => onHatch({ pattern: h, libraryHatchId: null })}
              >
                <span className={styles.swatchTile} data-hatch={h} aria-hidden="true" />
                <span>{t(`office.detail.hatch.${h}` as MessageKey)}</span>
              </button>
            );
          })}
          {customHatches.map((c) => {
            const on = hatch.pattern === 'custom' && hatch.libraryHatchId === c.id;
            return (
              <button
                key={c.id}
                type="button"
                role="radio"
                aria-checked={on}
                disabled={edit === undefined}
                className={on ? `${styles.swatch} ${styles.swatchOn}` : styles.swatch}
                onClick={() => onHatch({ pattern: 'custom', libraryHatchId: c.id })}
              >
                <span className={styles.swatchTile} data-hatch="custom" aria-hidden="true" />
                <span className={styles.swatchName}>{c.name}</span>
              </button>
            );
          })}
        </div>
      </section>
    </>
  );
}

function LayersTab({
  detail,
  edit,
  activeLayer = null,
  onActiveLayer,
  underlayShown = true,
  onUnderlayShown,
}: DetailLeftPanelProps) {
  const t = useT();
  if (detail === null) return null;
  const readOnly = edit === undefined;
  const active = activeLayerFor(detail, activeLayer);
  return (
    <section aria-label={t('office.detail.tab.layers')}>
      <ul className={styles.list} data-testid="detail-layers">
        {detail.layers.map((l) => (
          <li
            key={l.id}
            className={styles.layerRow}
            data-active={l.id === active || undefined}
            // EZD-912 (Q-0786): the locked copy of the architect's linework says where it came from.
            title={l.reference === true ? t('office.detail.reference_layer_tip') : undefined}
          >
            <input
              type="checkbox"
              className={touch.hitArea}
              checked={l.visible}
              disabled={readOnly}
              aria-label={t('office.detail.layer_show', { name: l.name })}
              onChange={(e) => edit?.(withLayerVisible(detail, l.id, e.target.checked))}
            />
            <LayerName
              name={l.name}
              label={t('office.detail.layer_rename', { name: l.name })}
              readOnly={readOnly}
              onCommit={(name) => {
                const next = withLayerName(detail, l.id, name);
                if (next !== null) edit?.(next);
                return next !== null;
              }}
            />
            <input
              type="radio"
              className={touch.hitArea}
              name="detail-active-layer"
              checked={l.id === active}
              disabled={readOnly || !l.visible || l.locked}
              aria-label={t('office.detail.layer_active', { name: l.name })}
              onChange={() => onActiveLayer?.(l.id)}
            />
          </li>
        ))}
        {detail.underlay === null ? null : (
          // EZD-812 (Settled "Underlay file and scale": "an eye in Layers hides it"): shown or hidden on this screen
          // only, for anyone (viewing it changes nothing saved).
          <li className={styles.layerRow} data-testid="detail-underlay-row">
            <input
              type="checkbox"
              className={touch.hitArea}
              checked={underlayShown}
              aria-label={t('office.detail.underlay_show')}
              onChange={(e) => onUnderlayShown?.(e.target.checked)}
            />
            <span className={styles.layerName}>{t('office.detail.underlay')}</span>
          </li>
        )}
      </ul>
      {/* No Add layer past the detail schema's cap (DETAIL_LAYERS_MAX). */}
      {edit === undefined || detail.layers.length >= DETAIL_LAYERS_MAX ? null : (
        <button
          type="button"
          className={styles.linkButton}
          onClick={() => {
            const id = crypto.randomUUID();
            edit(
              withNewLayer(
                detail,
                id,
                t('office.detail.layer_name', { n: detail.layers.length + 1 }),
              ),
            );
            onActiveLayer?.(id);
          }}
        >
          {t('office.detail.add_layer')}
        </button>
      )}
    </section>
  );
}

// A layer's name, saved when it loses focus (or on Enter) if it changed; a refused (blank) name goes back.
/** EZD-806: two id lists hold the same ids (order aside). */
function sameIds(a: readonly string[], b: readonly string[]): boolean {
  const set = new Set(a);
  return set.size === new Set(b).size && b.every((id) => set.has(id));
}

/** EZD-806: a picked part's qty, saved on blur or Enter; a refused qty goes back. */
function PartQty({
  qty,
  label,
  disabled,
  onCommit,
}: {
  qty: number;
  label: string;
  disabled: boolean;
  onCommit: (typed: string) => boolean;
}) {
  const [draft, setDraft] = useState(String(qty));
  const [shown, setShown] = useState(qty);
  if (shown !== qty) {
    setShown(qty);
    setDraft(String(qty));
  }
  return (
    <input
      className={`${styles.layerName} ${styles.partQtyInput}`}
      value={draft}
      inputMode="numeric"
      aria-label={label}
      disabled={disabled}
      maxLength={6}
      data-testid="detail-part-qty-input"
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (draft !== String(qty) && !onCommit(draft)) setDraft(String(qty));
      }}
      onKeyDown={commitOnEnter}
    />
  );
}

function LayerName({
  name,
  label,
  readOnly,
  onCommit,
}: {
  name: string;
  label: string;
  readOnly: boolean;
  onCommit: (name: string) => boolean;
}) {
  const [draft, setDraft] = useState(name);
  const [shown, setShown] = useState(name);
  if (shown !== name) {
    setShown(name);
    setDraft(name);
  }
  return (
    <input
      className={styles.layerName}
      value={draft}
      aria-label={label}
      readOnly={readOnly}
      maxLength={120}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (draft !== name && !onCommit(draft)) setDraft(name);
      }}
      onKeyDown={commitOnEnter}
    />
  );
}

function LibraryTab({
  details,
  library,
  currentId,
  onOpen,
  onNew,
  detail,
  onCopy,
  onSaveToLibrary,
  libraryNote = null,
}: DetailLeftPanelProps) {
  const t = useT();
  return (
    <>
      {onNew === undefined ? null : (
        <button type="button" className={styles.newButton} onClick={onNew}>
          {t('office.detail.new_detail_button')}
        </button>
      )}
      <section aria-label={t('office.detail.in_project')}>
        <span className={styles.lbl}>{t('office.detail.in_project')}</span>
        <ul className={styles.list} data-testid="detail-project-list">
          {details.map((d) => (
            <li key={d.id}>
              <button
                type="button"
                className={d.id === currentId ? `${styles.libRow} ${styles.rowOn}` : styles.libRow}
                aria-current={d.id === currentId ? 'true' : undefined}
                onClick={() => onOpen(d.id)}
              >
                <span className={styles.libNumber}>
                  {t('office.detail.label', { n: d.data.number })}
                </span>
                <span className={styles.libTitle}>{d.data.title}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>
      <section aria-label={t('office.detail.company_library')}>
        <span className={styles.lbl}>{t('office.detail.company_library')}</span>
        <ul className={styles.list} data-testid="detail-company-library">
          {library.map((l) =>
            onCopy === undefined ? (
              <li key={l.id} className={styles.libRow}>
                <span className={styles.libTitle}>{l.title}</span>
              </li>
            ) : (
              <li key={l.id}>
                <button
                  type="button"
                  className={styles.libRow}
                  aria-label={t('office.detail.library.copy', { title: l.title })}
                  data-testid="detail-library-copy"
                  onClick={() => onCopy(l.id)}
                >
                  <span className={styles.libTitle}>{l.title}</span>
                </button>
              </li>
            ),
          )}
        </ul>
        {onSaveToLibrary !== undefined && detail !== null ? (
          <button
            type="button"
            className={styles.newButton}
            data-testid="detail-save-to-library"
            onClick={onSaveToLibrary}
          >
            {t('office.detail.library.save')}
          </button>
        ) : null}
        {libraryNote !== null ? (
          <span
            className={styles.lbl}
            role={libraryNote.failed ? 'alert' : 'status'}
            data-testid="detail-library-note"
          >
            {t(libraryNote.key)}
          </span>
        ) : null}
      </section>
    </>
  );
}

/** The tabs in order (Parts is the default). */
export const LEFT_TABS: readonly {
  id: LeftTab;
  label: MessageKey;
  Panel: (p: DetailLeftPanelProps) => ReactElement | null;
}[] = [
  { id: 'parts', label: 'office.detail.tab.parts', Panel: PartsTab },
  { id: 'layers', label: 'office.detail.tab.layers', Panel: LayersTab },
  { id: 'library', label: 'office.detail.tab.library', Panel: LibraryTab },
];
