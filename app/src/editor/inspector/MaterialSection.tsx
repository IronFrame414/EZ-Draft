'use client';
// EZD-3125 (2.5D build spec "Selections and materials": "Every visible surface in the model has a material slot, and a
// client selection fills it"; AC-EZD-3125-1..4; vault/build/assumptions/EZD-3125.md): the inspector's Material section
// for one selected object that takes a selection (editor/materials/object-slots.ts). Folded until opened, under the
// object's own panel, as the Code section. Opening it reads the project's selections and the company catalog once
// (lib/selections/selection-picker.ts); nothing is read while it is folded. Each slot shows its selection's name and
// type, or the neutral state when it is empty or names a selection that is gone. With Edit model each slot has a
// picker of the project's selections, the company catalog's under them (EZD-3131: choosing one copies it into the
// project first), and Clear; picking or clearing is one undo step. Without Edit model the slots are text only.
// EZD-3126: with Edit model each slot also has New color, and a slot holding a color has Edit color; the form
// (ColorSelectionForm.tsx) saves through the EZD-3124 routes, a new color fills the slot it was made from, and the
// saved row replaces its place in the picker's rows, so every slot naming it shows the new swatch at once. A color
// selection shows a swatch of its hex beside its name.
// EZD-3127: with Edit model each slot also has New product image, and a slot holding one has Edit product image; the
// form (ProductImageForm.tsx) sends the photo and its real size to .../material-selections/product-image, a new one
// fills the slot it was made from, and the saved row replaces its place in the picker's rows as a color does.
// EZD-3128: with Edit model each slot also has New tile or plank, and a slot holding one has Edit tile or plank; the
// form (TilePlankForm.tsx) sends the one tile photo with its size, pattern and grout through the same upload route.
// EZD-3129: with Edit model each slot also has New stone or slab, and a slot holding one has Edit stone or slab; the
// form (StoneSlabForm.tsx) sends the slab photo with its real size and vein direction through the same upload route.
// An object slot holding a slab also shows Offset X and Offset Y, the slab image's corner from the surface's origin
// (materials/slab-placement.ts in the geometry package); each typed change is one undo step (placementChange).
// EZD-3130: each of those three forms has a Read button on its product link (LinkReadField.tsx, link-read-client.ts);
// a read's image is sent as the read's id on Save, and the server keeps its own copy of it.
// EZD-3135b (AC-EZD-3135b-2): opening the section also reads the client's surface approvals of the project
// (GET /api/projects/[id]/surface-approvals); a slot the client approved shows "Approved {date}" while it still holds
// the approved selection, and nothing once its selection changed (slotApprovedAt). A failed read shows no approval.
// EZD-3132 (ticket spec_ref: "Selecting a zone opens the Material section of EZD-3125 for that zone's slot"): given a
// focus (a zone the Elevation drawing picked), the section opens (reading once, as a click on it does) and marks that
// slot, scrolled into view; each new pick (its seq) opens it again.
// Loaded with the inspector's lazy chunk (lazy/inspector-panel), never in the editor's first load.
import { useEffect, useMemo, useState, useSyncExternalStore, type ReactElement } from 'react';
import { LengthInput, type LengthOutcome } from '../../components/panel/LengthInput';
import { saveToCatalog } from '../../components/selections/company-catalog';
import { useT } from '../../lib/messages';
import type { MaterialSelection, SelectionInput } from '../../lib/selections/kinds';
import {
  createSelectionPicker,
  selectionOf,
  type PickerState,
} from '../../lib/selections/selection-picker';
import type { MessageKey } from '../../server/messages/catalog';
import type { ModelStore } from '../model/model-store';
import type { Objects } from '../model/patches';
import {
  objectSlots,
  placementChange,
  slotApprovedAt,
  slotChange,
  type ObjectSlot,
  type SlotApproval,
  type SlotPlace,
} from '../materials/object-slots';
import { colorFormOf, EMPTY_COLOR_FORM } from './color-form';
import { ColorSelectionForm, ColorSwatch } from './ColorSelectionForm';
import { EMPTY_PRODUCT_IMAGE_FORM, productImageFormOf, saveFailureOf } from './product-image-form';
import { ProductImageForm } from './ProductImageForm';
import { EMPTY_TILE_PLANK_FORM, tilePlankFormOf, tileSaveFailureOf } from './tile-plank-form';
import { TilePlankForm } from './TilePlankForm';
import {
  EMPTY_STONE_SLAB_FORM,
  offsetOf,
  offsetText,
  slabSaveFailureOf,
  stoneSlabFormOf,
} from './stone-slab-form';
import { StoneSlabForm } from './StoneSlabForm';
import { createLinkReader, type LinkReader } from './link-read-client';
import type { ZoneFocus } from '../elevation/zone-focus';
import { sameId } from '../shared/ids';
import { useStoreValue } from '../shared/use-store-value';
import type { ValueStore } from '../shared/value-store';
import styles from './MaterialSection.module.css';

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;
type Tr = ReturnType<typeof useT>;

const COMPANY = 'company:';

/** The slot's label: the slot's name, or the wall face and its zone. */
export function slotLabel(t: Tr, place: SlotPlace): string {
  if (place.kind === 'slot') return t(`office.inspector.selections.slot.${place.slot}` as MessageKey);
  const face = t(`office.inspector.selections.face.${place.face}` as MessageKey);
  if (place.kind === 'band') return t('office.inspector.selections.band', { face, n: place.n });
  if (place.kind === 'backsplash') return t('office.inspector.selections.backsplash', { face });
  return t('office.inspector.selections.area', { face, n: place.n });
}

// EZD-3132: the focused slot is brought into view when it is drawn.
const scrollIntoView = (el: HTMLElement | null) => {
  el?.scrollIntoView?.({ block: 'nearest' });
};

const kindLabel = (t: Tr, s: MaterialSelection) => t(`office.inspector.selections.kind.${s.kind}` as MessageKey);

/** "Name · Type" of the slot's selection, or the neutral state. */
export function slotValueText(t: Tr, selection: MaterialSelection | null): string {
  return selection === null
    ? t('office.inspector.selections.neutral')
    : `${selection.name} · ${kindLabel(t, selection)}`;
}

/** EZD-3135b: an approval's date, as "Dec 24, 2026", in the viewer's time zone. */
export function approvalDate(iso: string, timeZone?: string): string {
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone }).format(
    new Date(iso),
  );
}

export type MaterialSectionViewProps = {
  slots: readonly ObjectSlot[];
  /** EZD-3135b: the object the slots belong to and the client's approvals of the project's slots. */
  objectId?: string;
  approvals?: readonly SlotApproval[];
  state: PickerState;
  canEdit: boolean;
  /** The slot open in the picker, its error, and the busy flag of a company choice or a save. */
  error?: { key: string; message: MessageKey } | null;
  notice?: { key: string; message: MessageKey } | null;
  busy?: boolean;
  open?: boolean;
  onToggle?: (open: boolean) => void;
  onPick?: (slot: ObjectSlot, value: string) => void;
  onClear?: (slot: ObjectSlot) => void;
  onSave?: (slot: ObjectSlot, selection: MaterialSelection) => void;
  /** EZD-3126: the slot whose color form is open, new or editing its selection. */
  colorForm?: { key: string; mode: 'new' | 'edit' } | null;
  onColorForm?: (slot: ObjectSlot, mode: 'new' | 'edit' | null) => void;
  onSaveColor?: (slot: ObjectSlot, mode: 'new' | 'edit', input: SelectionInput) => Promise<MessageKey | null>;
  /** EZD-3127: the slot whose product image form is open, new or editing its selection. */
  productForm?: { key: string; mode: 'new' | 'edit' } | null;
  onProductForm?: (slot: ObjectSlot, mode: 'new' | 'edit' | null) => void;
  onSaveProduct?: (
    slot: ObjectSlot,
    mode: 'new' | 'edit',
    input: SelectionInput,
    file: File | null,
    readId: string | null,
  ) => Promise<MessageKey | null>;
  /** EZD-3128: the slot whose tile or plank form is open, new or editing its selection. */
  tileForm?: { key: string; mode: 'new' | 'edit' } | null;
  onTileForm?: (slot: ObjectSlot, mode: 'new' | 'edit' | null) => void;
  onSaveTile?: (
    slot: ObjectSlot,
    mode: 'new' | 'edit',
    input: SelectionInput,
    file: File | null,
    readId: string | null,
  ) => Promise<MessageKey | null>;
  /** EZD-3129: the slot whose stone or slab form is open, new or editing its selection. */
  slabForm?: { key: string; mode: 'new' | 'edit' } | null;
  onSlabForm?: (slot: ObjectSlot, mode: 'new' | 'edit' | null) => void;
  onSaveSlab?: (
    slot: ObjectSlot,
    mode: 'new' | 'edit',
    input: SelectionInput,
    file: File | null,
    readId: string | null,
  ) => Promise<MessageKey | null>;
  /** EZD-3129: a typed Offset X or Offset Y of a slot holding a slab; answers the refusal, or null when taken. */
  onOffset?: (slot: ObjectSlot, axis: 'x' | 'y', text: string) => LengthOutcome;
  /** Reads a selection's stored photo as a short signed link. */
  loadPhoto?: (selectionId: string) => Promise<string | null>;
  /** EZD-3130: reads a form's product link; absent, the link fields have no Read button. */
  readLink?: LinkReader;
  /** EZD-3132: the slot the Elevation drawing picked, marked and scrolled into view. */
  focusKey?: string | null;
};

/** The section's markup for a picker state; no store and no fetch, so static markup renders it. */
export function MaterialSectionView({
  slots,
  objectId = '',
  approvals = NO_APPROVALS,
  state,
  canEdit,
  error = null,
  notice = null,
  busy = false,
  open = false,
  onToggle,
  onPick,
  onClear,
  onSave,
  colorForm = null,
  onColorForm,
  onSaveColor,
  productForm = null,
  onProductForm,
  onSaveProduct,
  tileForm = null,
  onTileForm,
  onSaveTile,
  slabForm = null,
  onSlabForm,
  onSaveSlab,
  onOffset,
  loadPhoto,
  readLink,
  focusKey = null,
}: MaterialSectionViewProps): ReactElement {
  const t = useT();
  const body = (): ReactElement | null => {
    if (state.status === 'closed') return null;
    if (state.status === 'loading')
      return (
        <p className={styles.note} data-testid="inspector-material-loading">
          {t('office.inspector.selections.loading')}
        </p>
      );
    if (state.status === 'failed')
      return (
        <p className={styles.error} role="alert" data-testid="inspector-material-failed">
          {t('office.inspector.selections.failed')}
        </p>
      );
    return (
      <ul className={styles.list}>
        {slots.map((slot) => {
          const label = slotLabel(t, slot.place);
          const selection = selectionOf(state, slot.selectionId);
          const approvedAt = selection === null ? null : slotApprovedAt(approvals, objectId, slot);
          return (
            <li
              key={slot.key}
              className={styles.slot}
              data-testid="inspector-material-slot"
              data-slot={slot.key}
              data-focused={focusKey === slot.key ? 'true' : undefined}
              ref={focusKey === slot.key ? scrollIntoView : undefined}
              data-selection-id={selection?.id}
            >
              <span className={styles.label} data-testid="inspector-material-label">
                {label}
              </span>
              <span className={styles.named}>
                <ColorSwatch selection={selection} />
                <span
                  className={selection === null ? styles.neutral : styles.value}
                  data-testid="inspector-material-value"
                >
                  {slotValueText(t, selection)}
                </span>
              </span>
              {approvedAt !== null ? (
                <span className={styles.approved} data-testid="inspector-material-approved">
                  {t('office.inspector.selections.approved', { date: approvalDate(approvedAt) })}
                </span>
              ) : null}
              {canEdit ? (
                <span className={styles.controls}>
                  <select
                    className={styles.picker}
                    data-testid="inspector-material-picker"
                    aria-label={t('office.inspector.selections.picker_label', { slot: label })}
                    value={selection?.id ?? ''}
                    disabled={busy}
                    onChange={(e) => onPick?.(slot, e.target.value)}
                  >
                    <option value="" disabled>
                      {t('office.inspector.selections.choose')}
                    </option>
                    {state.project.length > 0 ? (
                      <optgroup label={t('office.inspector.selections.group.project')}>
                        {state.project.map((s) => (
                          <option key={s.id} value={s.id}>
                            {slotValueText(t, s)}
                          </option>
                        ))}
                      </optgroup>
                    ) : null}
                    {state.company.length > 0 ? (
                      <optgroup label={t('office.inspector.selections.group.company')}>
                        {state.company.map((s) => (
                          <option key={s.id} value={`${COMPANY}${s.id}`}>
                            {slotValueText(t, s)}
                          </option>
                        ))}
                      </optgroup>
                    ) : null}
                  </select>
                  <button
                    type="button"
                    className={styles.button}
                    data-testid="inspector-material-new-color"
                    disabled={busy}
                    onClick={() => onColorForm?.(slot, 'new')}
                  >
                    {t('office.inspector.selections.color.new')}
                  </button>
                  <button
                    type="button"
                    className={styles.button}
                    data-testid="inspector-material-new-product-image"
                    disabled={busy}
                    onClick={() => onProductForm?.(slot, 'new')}
                  >
                    {t('office.inspector.selections.product_image.new')}
                  </button>
                  <button
                    type="button"
                    className={styles.button}
                    data-testid="inspector-material-new-tile-plank"
                    disabled={busy}
                    onClick={() => onTileForm?.(slot, 'new')}
                  >
                    {t('office.inspector.selections.tile_plank.new')}
                  </button>
                  <button
                    type="button"
                    className={styles.button}
                    data-testid="inspector-material-new-stone-slab"
                    disabled={busy}
                    onClick={() => onSlabForm?.(slot, 'new')}
                  >
                    {t('office.inspector.selections.stone_slab.new')}
                  </button>
                  {selection?.kind === 'stone_slab' ? (
                    <button
                      type="button"
                      className={styles.button}
                      data-testid="inspector-material-edit-stone-slab"
                      disabled={busy}
                      onClick={() => onSlabForm?.(slot, 'edit')}
                    >
                      {t('office.inspector.selections.stone_slab.edit')}
                    </button>
                  ) : null}
                  {selection?.kind === 'tile_plank' ? (
                    <button
                      type="button"
                      className={styles.button}
                      data-testid="inspector-material-edit-tile-plank"
                      disabled={busy}
                      onClick={() => onTileForm?.(slot, 'edit')}
                    >
                      {t('office.inspector.selections.tile_plank.edit')}
                    </button>
                  ) : null}
                  {selection?.kind === 'product_image' ? (
                    <button
                      type="button"
                      className={styles.button}
                      data-testid="inspector-material-edit-product-image"
                      disabled={busy}
                      onClick={() => onProductForm?.(slot, 'edit')}
                    >
                      {t('office.inspector.selections.product_image.edit')}
                    </button>
                  ) : null}
                  {selection?.kind === 'color' ? (
                    <button
                      type="button"
                      className={styles.button}
                      data-testid="inspector-material-edit-color"
                      disabled={busy}
                      onClick={() => onColorForm?.(slot, 'edit')}
                    >
                      {t('office.inspector.selections.color.edit')}
                    </button>
                  ) : null}
                  {selection !== null ? (
                    <>
                      <button
                        type="button"
                        className={styles.button}
                        data-testid="inspector-material-clear"
                        disabled={busy}
                        onClick={() => onClear?.(slot)}
                      >
                        {t('office.inspector.selections.clear')}
                      </button>
                      <button
                        type="button"
                        className={styles.button}
                        data-testid="inspector-material-save-catalog"
                        disabled={busy}
                        onClick={() => onSave?.(slot, selection)}
                      >
                        {t('office.inspector.selections.save_to_catalog')}
                      </button>
                    </>
                  ) : null}
                </span>
              ) : null}
              {canEdit && colorForm?.key === slot.key && (colorForm.mode === 'new' || selection?.kind === 'color') ? (
                <ColorSelectionForm
                  key={`${colorForm.mode}:${selection?.id ?? ''}`}
                  mode={colorForm.mode}
                  initial={colorForm.mode === 'edit' && selection !== null ? colorFormOf(selection) : EMPTY_COLOR_FORM}
                  onSave={(input) => onSaveColor?.(slot, colorForm.mode, input) ?? Promise.resolve(null)}
                  onCancel={() => onColorForm?.(slot, null)}
                />
              ) : null}
              {canEdit &&
              productForm?.key === slot.key &&
              (productForm.mode === 'new' || selection?.kind === 'product_image') ? (
                <ProductImageForm
                  key={`${productForm.mode}:${selection?.id ?? ''}`}
                  mode={productForm.mode}
                  initial={
                    productForm.mode === 'edit' && selection !== null
                      ? productImageFormOf(selection)
                      : EMPTY_PRODUCT_IMAGE_FORM
                  }
                  onSave={(input, file, readId) =>
                    onSaveProduct?.(slot, productForm.mode, input, file, readId) ?? Promise.resolve(null)
                  }
                  {...(readLink === undefined ? {} : { readLink })}
                  onCancel={() => onProductForm?.(slot, null)}
                  {...(productForm.mode === 'edit' && selection !== null && loadPhoto !== undefined
                    ? { loadPhoto: () => loadPhoto(selection.id) }
                    : {})}
                />
              ) : null}
              {canEdit && tileForm?.key === slot.key && (tileForm.mode === 'new' || selection?.kind === 'tile_plank') ? (
                <TilePlankForm
                  key={`${tileForm.mode}:${selection?.id ?? ''}`}
                  mode={tileForm.mode}
                  initial={
                    tileForm.mode === 'edit' && selection !== null ? tilePlankFormOf(selection) : EMPTY_TILE_PLANK_FORM
                  }
                  onSave={(input, file, readId) =>
                    onSaveTile?.(slot, tileForm.mode, input, file, readId) ?? Promise.resolve(null)
                  }
                  {...(readLink === undefined ? {} : { readLink })}
                  onCancel={() => onTileForm?.(slot, null)}
                  {...(tileForm.mode === 'edit' && selection !== null && loadPhoto !== undefined
                    ? { loadPhoto: () => loadPhoto(selection.id) }
                    : {})}
                />
              ) : null}
              {selection?.kind === 'stone_slab' && slot.place.kind === 'slot' ? (
                <span className={styles.controls} data-testid="inspector-material-offset">
                  {(['x', 'y'] as const).map((axis) => (
                    <label key={axis} className={styles.field}>
                      <span className={styles.label}>
                        {t(`office.inspector.selections.stone_slab.offset_${axis}` as MessageKey)}
                      </span>
                      <LengthInput
                        className={styles.offsetBox}
                        type="text"
                        autoComplete="off"
                        spellCheck={false}
                        maxLength={32}
                        disabled={!canEdit || busy}
                        data-testid={`inspector-material-offset-${axis}`}
                        value={offsetText(slot.placement?.[axis] ?? 0)}
                        onText={(text) => onOffset?.(slot, axis, text) ?? 'revert'}
                        errorAs="span"
                        errorClassName={styles.error}
                        errorTestId={`inspector-material-offset-${axis}-error`}
                      />
                    </label>
                  ))}
                </span>
              ) : null}
              {canEdit && slabForm?.key === slot.key && (slabForm.mode === 'new' || selection?.kind === 'stone_slab') ? (
                <StoneSlabForm
                  key={`${slabForm.mode}:${selection?.id ?? ''}`}
                  mode={slabForm.mode}
                  initial={
                    slabForm.mode === 'edit' && selection !== null ? stoneSlabFormOf(selection) : EMPTY_STONE_SLAB_FORM
                  }
                  onSave={(input, file, readId) =>
                    onSaveSlab?.(slot, slabForm.mode, input, file, readId) ?? Promise.resolve(null)
                  }
                  {...(readLink === undefined ? {} : { readLink })}
                  onCancel={() => onSlabForm?.(slot, null)}
                  {...(slabForm.mode === 'edit' && selection !== null && loadPhoto !== undefined
                    ? { loadPhoto: () => loadPhoto(selection.id) }
                    : {})}
                />
              ) : null}
              {error?.key === slot.key ? (
                <span className={styles.error} role="alert">
                  {t(error.message)}
                </span>
              ) : null}
              {notice?.key === slot.key ? (
                <span className={styles.note} role="status">
                  {t(notice.message)}
                </span>
              ) : null}
            </li>
          );
        })}
      </ul>
    );
  };
  return (
    <details
      className={styles.section}
      data-testid="inspector-material"
      open={open ? true : undefined}
      onToggle={(e) => onToggle?.(e.currentTarget.open)}
    >
      <summary className={styles.summary}>{t('office.inspector.selections.section')}</summary>
      {body()}
    </details>
  );
}

export type MaterialSectionProps = {
  store: Pick<ModelStore, 'getState' | 'applyEdit'>;
  objects: Objects;
  id: string;
  canEdit: boolean;
  projectId: string;
  /** Tests pass a stub; the page uses the browser's fetch. */
  fetcher?: Fetch;
  /** EZD-3130: tests pass a stub; the page reads through the read-link route and the project channel. */
  linkReader?: LinkReader;
  /** EZD-3132: the zone the Elevation drawing last picked; when it is on this object the section opens at its slot. */
  focus?: MaterialFocusStore;
};

/** EZD-3132: the Elevation's zone pick (editor/elevation/zone-focus.ts), the wall and slot to open the section at. */
export type MaterialFocusStore = Pick<ValueStore<ZoneFocus | null>, 'get' | 'subscribe'>;

const browserFetch: Fetch = (input, init) => fetch(input, init);
const NO_APPROVALS: readonly SlotApproval[] = [];

/** EZD-3135b: the client's surface approvals of the project; none when the read fails. */
export async function readSlotApprovals(fetcher: Fetch, projectId: string): Promise<SlotApproval[]> {
  try {
    const res = await fetcher(`/api/projects/${encodeURIComponent(projectId)}/surface-approvals`, {
      cache: 'no-store',
    });
    if (res.status !== 200) return [];
    const body = (await res.json()) as { approvals?: unknown } | null;
    if (!Array.isArray(body?.approvals)) return [];
    return (body.approvals as Record<string, unknown>[]).flatMap((a) =>
      typeof a?.objectId === 'string' &&
      typeof a.slotKey === 'string' &&
      typeof a.selectionId === 'string' &&
      typeof a.approvedAt === 'string'
        ? [{ objectId: a.objectId, slotKey: a.slotKey, selectionId: a.selectionId, approvedAt: a.approvedAt }]
        : [],
    );
  } catch {
    return [];
  }
}

/** The Material section of the object `id`; null when the object takes no selection. */
export function MaterialSection({
  store,
  objects,
  id,
  canEdit,
  projectId,
  fetcher = browserFetch,
  linkReader,
  focus: focusStore,
}: MaterialSectionProps): ReactElement | null {
  const picked = useStoreValue(focusStore, (v) => v.get(), null);
  const focus = picked !== null && sameId(picked.wallId, id) ? picked : null;
  const picker = useMemo(() => createSelectionPicker(fetcher, projectId), [fetcher, projectId]);
  const readLink = useMemo(
    () => linkReader ?? createLinkReader(projectId, { fetchImpl: fetcher }),
    [linkReader, projectId, fetcher],
  );
  const state = useSyncExternalStore(picker.subscribe, picker.get, picker.get);
  const [error, setError] = useState<{ key: string; message: MessageKey } | null>(null);
  const [notice, setNotice] = useState<{ key: string; message: MessageKey } | null>(null);
  const [busy, setBusy] = useState(false);
  const [colorForm, setColorForm] = useState<{ key: string; mode: 'new' | 'edit' } | null>(null);
  const [productForm, setProductForm] = useState<{ key: string; mode: 'new' | 'edit' } | null>(null);
  const [tileForm, setTileForm] = useState<{ key: string; mode: 'new' | 'edit' } | null>(null);
  const [slabForm, setSlabForm] = useState<{ key: string; mode: 'new' | 'edit' } | null>(null);
  // EZD-3135b: read once each time the section opens; nothing is read while it is folded.
  const [approvals, setApprovals] = useState<readonly SlotApproval[]>(NO_APPROVALS);
  const opened = state.status !== 'closed';
  // EZD-3132: each zone pick opens the section (one read, as a click on it does) and marks its slot.
  const focusSeq = focus?.seq ?? null;
  useEffect(() => {
    if (focusSeq !== null && picker.get().status === 'closed') picker.open();
  }, [focusSeq, picker]);
  useEffect(() => {
    if (!opened) return;
    let live = true;
    void readSlotApprovals(fetcher, projectId).then((list) => {
      if (live) setApprovals(list);
    });
    return () => {
      live = false;
    };
  }, [opened, fetcher, projectId]);
  const slots = objectSlots(objects, id);
  if (slots.length === 0) return null;

  const write = (slot: ObjectSlot, selectionId: string | null) => {
    const change = slotChange(store.getState().objects, id, slot.key, selectionId);
    if (change !== null) store.applyEdit([change]);
  };
  const onPick = (slot: ObjectSlot, value: string) => {
    setError(null);
    setNotice(null);
    if (!value.startsWith(COMPANY)) {
      if (value !== '') write(slot, value);
      return;
    }
    setBusy(true);
    void picker.chooseCompany(value.slice(COMPANY.length)).then((r) => {
      setBusy(false);
      if (r === null) setError({ key: slot.key, message: 'office.inspector.selections.choose_failed' });
      else write(slot, r.selectionId);
    });
  };
  const onSave = (slot: ObjectSlot, selection: MaterialSelection) => {
    setError(null);
    setNotice(null);
    setBusy(true);
    void saveToCatalog(fetcher, { projectId, selectionId: selection.id })
      .catch(() => ({ ok: false as const, status: 0, code: 'db_unavailable' }))
      .then((r) => {
        setBusy(false);
        if (r.ok) setNotice({ key: slot.key, message: 'office.inspector.selections.saved_to_catalog' });
        else
          setError({
            key: slot.key,
            message: r.status === 403 ? 'error.not_authorized' : 'office.inspector.selections.save_failed',
          });
      });
  };
  const onSaveColor = async (
    slot: ObjectSlot,
    mode: 'new' | 'edit',
    input: SelectionInput,
  ): Promise<MessageKey | null> => {
    setError(null);
    setNotice(null);
    const editing = mode === 'edit' ? selectionOf(state, slot.selectionId) : null;
    if (mode === 'edit' && editing === null) return 'office.inspector.selections.color.save_failed';
    const r = await picker.save(input, editing?.id ?? null);
    if (!r.ok) return r.status === 403 ? 'error.not_authorized' : 'office.inspector.selections.color.save_failed';
    if (mode === 'new') write(slot, r.selection.id);
    setColorForm(null);
    return null;
  };
  const onSaveProduct = async (
    slot: ObjectSlot,
    mode: 'new' | 'edit',
    input: SelectionInput,
    file: File | null,
    readId: string | null = null,
  ): Promise<MessageKey | null> => {
    setError(null);
    setNotice(null);
    const editing = mode === 'edit' ? selectionOf(state, slot.selectionId) : null;
    if (mode === 'edit' && editing === null) return 'office.inspector.selections.product_image.save_failed';
    const r = await picker.saveProductImage(input, file, editing?.id ?? null, readId);
    if (!r.ok) return saveFailureOf(r);
    if (mode === 'new') write(slot, r.selection.id);
    setProductForm(null);
    return null;
  };
  const onSaveTile = async (
    slot: ObjectSlot,
    mode: 'new' | 'edit',
    input: SelectionInput,
    file: File | null,
    readId: string | null = null,
  ): Promise<MessageKey | null> => {
    setError(null);
    setNotice(null);
    const editing = mode === 'edit' ? selectionOf(state, slot.selectionId) : null;
    if (mode === 'edit' && editing === null) return 'office.inspector.selections.tile_plank.save_failed';
    const r = await picker.saveProductImage(input, file, editing?.id ?? null, readId);
    if (!r.ok) return tileSaveFailureOf(r);
    if (mode === 'new') write(slot, r.selection.id);
    setTileForm(null);
    return null;
  };
  const onSaveSlab = async (
    slot: ObjectSlot,
    mode: 'new' | 'edit',
    input: SelectionInput,
    file: File | null,
    readId: string | null = null,
  ): Promise<MessageKey | null> => {
    setError(null);
    setNotice(null);
    const editing = mode === 'edit' ? selectionOf(state, slot.selectionId) : null;
    if (mode === 'edit' && editing === null) return 'office.inspector.selections.stone_slab.save_failed';
    const r = await picker.saveProductImage(input, file, editing?.id ?? null, readId);
    if (!r.ok) return slabSaveFailureOf(r);
    if (mode === 'new') write(slot, r.selection.id);
    setSlabForm(null);
    return null;
  };
  // One typed offset is one change, so one undo step; typing equal to the stored value sends nothing.
  const onOffset = (slot: ObjectSlot, axis: 'x' | 'y', text: string): LengthOutcome => {
    const r = offsetOf(text);
    if ('error' in r) return r.error;
    const objectsNow = store.getState().objects;
    const now = objectSlots(objectsNow, id).find((s) => s.key === slot.key);
    if (now === undefined) return 'revert';
    const was = now.placement ?? { x: 0, y: 0 };
    const change = placementChange(objectsNow, id, slot.key, { ...was, [axis]: r.inches });
    if (change !== null) store.applyEdit([change]);
    return null;
  };
  const closeForms = () => {
    setColorForm(null);
    setProductForm(null);
    setTileForm(null);
    setSlabForm(null);
  };
  return (
    <MaterialSectionView
      slots={slots}
      focusKey={focus?.key ?? null}
      objectId={id}
      approvals={approvals}
      state={state}
      canEdit={canEdit}
      error={error}
      notice={notice}
      busy={busy}
      open={state.status !== 'closed'}
      onToggle={(open) => (open ? picker.open() : picker.close())}
      onPick={onPick}
      onClear={(slot) => write(slot, null)}
      onSave={onSave}
      colorForm={colorForm}
      onColorForm={(slot, mode) => {
        closeForms();
        setColorForm(mode === null ? null : { key: slot.key, mode });
      }}
      onSaveColor={onSaveColor}
      productForm={productForm}
      onProductForm={(slot, mode) => {
        closeForms();
        setProductForm(mode === null ? null : { key: slot.key, mode });
      }}
      onSaveProduct={onSaveProduct}
      tileForm={tileForm}
      onTileForm={(slot, mode) => {
        closeForms();
        setTileForm(mode === null ? null : { key: slot.key, mode });
      }}
      onSaveTile={onSaveTile}
      slabForm={slabForm}
      onSlabForm={(slot, mode) => {
        closeForms();
        setSlabForm(mode === null ? null : { key: slot.key, mode });
      }}
      onSaveSlab={onSaveSlab}
      onOffset={onOffset}
      loadPhoto={picker.imageLink}
      readLink={readLink}
    />
  );
}
