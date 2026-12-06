'use client';

// EZD-1603 (S09 Layout "Add product card: floats over the right side of the canvas"; Controls "Mode toggle: Link",
// "Product page URL", "Image found on page", "Field row", "Confidence dot", "Chip: Paste text", "Chip: Upload
// screenshot"; States "Loading", "Read error / blocked site"; board S09Catalog; vault/build/assumptions/EZD-1603.md):
// the Add product card in Link mode. Pasting a link (or Enter in the field) starts the read; the status line shows
// "Reading page...", then "Reading page... done", the fields filled count and the seconds; the found image and the
// eight field rows follow, each with its confidence dot (hover: the reason) and the legend. A page that cannot be read
// shows the error and the fallback chips. Field confirmation is EZD-1605; Save to company library and the Add buttons
// are EZD-1606. Closing discards the read.
// EZD-1604 (S09 Controls "Mode toggle: Paste text", "Mode toggle: Screenshot", "Chip: Paste text ... keeps the URL as
// source", "Chip: Upload screenshot"; Decision 2; vault/build/assumptions/EZD-1604.md): the Paste text mode (a text
// area and Read text), the Screenshot mode (a target that takes a clipboard paste, or a file chosen), and the chips.
// The link last read in this card stays the source of a text or screenshot read. A screenshot is checked and shrunk
// in the browser first (editor/assistant/photo-prepare.ts, the EZD-5603b photo path).
// EZD-1605 (AC-EZD-1605-1; S09 Controls "Field row ... Each value is editable inline", "Confidence dot", "Field rows:
// SKU, Cost, Sell price, Markup, Supplier, Rough-in, Cutout size, Spec sheet PDF, Allowance category, Texture/photo
// for rendering, Source URL", "Field rows for appliances", "Add to catalog ... Disabled until all fields are
// confirmed"; Decisions 3 and 4; vault/build/assumptions/EZD-1605.md): each row is an input; an amber or red dot is a
// button that confirms its row, and an edit confirms it too; the rows below the legend take the other catalog fields;
// Add to catalog and Add and place stay disabled until every amber and red row is confirmed (add-product-fields.ts).
// EZD-1606 (S09 Controls "Checkbox: Save to company library | When on, item saves to the tenant catalog. Default on. |
// When off, item is saved to this project only", "Add to catalog | Saves the item; card closes; item appears in grid",
// "Add and place | Saves the item and starts placement on the plan at the cursor | Requires Edit model and edit lock";
// Decision 5; vault/build/assumptions/EZD-1606.md): the footer's Save to company library box (on at the start), and the
// save: POST /api/catalog, then the card closes and hands the saved item to the host (`onSaved`), which shows it in the
// grid and, for Add and place, starts the placement. Add and place also needs the host's `canPlace` and an item whose
// group places on the plan (as a card drag). A save that fails keeps the card open with a Try again line.
import { useCallback, useEffect, useRef, useState, type ClipboardEvent, type ReactNode } from 'react';
import { Icon } from '../../components/icon/Icon';
import { CATALOG_CATEGORIES, CATEGORY_LABELS, isCatalogCategory } from '../../lib/catalog/catalog';
import { PHOTO_ACCEPT } from '../../lib/assistant/photo-rules';
import {
  PASTED_TEXT_MAX_CHARS,
  elapsedSeconds,
  linkWords,
  sourceLink,
  supplierOf,
  type CatalogRead,
  type CatalogReadOutput,
  type ConfidenceLevel,
  type FieldConfidence,
  type ReadRow,
} from '../../lib/catalog/catalog-read';
import {
  UTILITIES,
  canAdd,
  confirmRow,
  draftSellCents,
  editCategory,
  editField,
  fieldProblem,
  hasApplianceRows,
  initialDraft,
  moneyText,
  newItem,
  rowConfirmed,
  rowLevel,
  rowsToConfirm,
  visibleRows,
  type FieldDraft,
  type FieldProblem,
  type MoneyView,
  type NewCatalogItem,
  type TextField,
  type Utility,
  type Volts,
} from './add-product-fields';
import { useT } from '../../lib/messages';
import type { MessageKey } from '../../server/messages/catalog';
import { createPhotoWorkerShrinker, preparePhoto, type PhotoShrinker } from '../../editor/assistant/photo-prepare';
import {
  discardCatalogRead,
  saveCatalogItem,
  startLinkRead,
  startScreenshotRead,
  startTextRead,
  watchLinkRead,
  type Channel,
  type ReadAnswer,
} from './add-product-client';
import { FIXED_SUBCATEGORIES } from './drawer-filter';
import { catalogPlaceKind } from '../../editor/catalog/catalog-place';
import type { DrawerItem } from '../../lib/catalog/catalog';
import styles from './AddProductCard.module.css';

export type AddMode = 'link' | 'text' | 'screenshot';

// `url` is the link of a link read, or the link kept as source of a text or screenshot read ('' when none).
export type ReadState =
  | { phase: 'idle' }
  | { phase: 'reading'; url: string }
  | { phase: 'done'; url: string; output: CatalogReadOutput; read: CatalogRead }
  | { phase: 'failed'; url: string; code: string };

// The drawer's pending card (S09 "Pending product card"): the supplier and the product being read.
export type PendingRead = { supplier: string; product: string };


const LEVEL_LABELS: Readonly<Record<ConfidenceLevel, MessageKey>> = {
  high: 'office.add_product.confidence.high',
  check: 'office.add_product.confidence.check',
  guess: 'office.add_product.confidence.guess',
};

type T = ReturnType<typeof useT>;

// S09 Image found on page note: "3D uses a generic [type]": the sub-category, singular and lower case, else "item".
function genericType(t: T, read: CatalogRead): string {
  const sub = read.fields.subcategory;
  return sub === null ? t('office.add_product.image_type_default') : sub.replace(/_/g, ' ').toLowerCase();
}

export type AddProductCardViewProps = {
  url: string;
  state: ReadState;
  onUrl: (url: string) => void;
  onRead: (url: string) => void;
  onClose: () => void;
  mode?: AddMode;
  onMode?: (mode: AddMode) => void;
  text?: string;
  onText?: (text: string) => void;
  onReadText?: (text: string) => void;
  onScreenshot?: (file: File) => void;
  // The link kept as source of a text or screenshot read, or null.
  source?: string | null;
  // EZD-1605: See sell prices shows Sell price and Markup (cost rows follow `pageCost`, sent only with See company
  // costs). Tests may pass a draft; the card keeps its own otherwise.
  seeSellPrices?: boolean;
  draft?: FieldDraft | null;
  onDraft?: (draft: FieldDraft) => void;
  // EZD-1606 saves; `place` is Add and place. `canPlace` adds its own gates (Edit model, the lock).
  onAdd?: (item: NewCatalogItem, place: boolean) => void;
  canPlace?: boolean;
  // EZD-1606: Save to company library, the save running, and a save that failed.
  library?: boolean;
  onLibrary?: (library: boolean) => void;
  saving?: boolean;
  saveFailed?: boolean;
};

// The first image file of a paste, or null.
function pastedImage(e: ClipboardEvent): File | null {
  for (const file of Array.from(e.clipboardData?.files ?? [])) {
    if (file.type.startsWith('image/') || file.type === '') return file;
  }
  for (const item of Array.from(e.clipboardData?.items ?? [])) {
    if (item.kind === 'file' && item.type.startsWith('image/')) return item.getAsFile();
  }
  return null;
}

const noop = () => {};

export function AddProductCardView({
  url,
  state,
  onUrl,
  onRead,
  onClose,
  mode = 'link',
  onMode = noop,
  text = '',
  onText = noop,
  onReadText = noop,
  onScreenshot = noop,
  source = null,
  seeSellPrices = false,
  draft: draftProp,
  onDraft,
  onAdd = noop,
  canPlace = false,
  library = true,
  onLibrary = noop,
  saving = false,
  saveFailed = false,
}: AddProductCardViewProps) {
  const t = useT();
  const fileInput = useRef<HTMLInputElement>(null);
  const specInput = useRef<HTMLInputElement>(null);
  const textureInput = useRef<HTMLInputElement>(null);
  const [ownDraft, setOwnDraft] = useState<FieldDraft | null>(null);
  const reading = state.phase === 'reading';
  const pickFile = () => fileInput.current?.click();
  const pasteScreenshot = (e: ClipboardEvent) => {
    if (mode !== 'screenshot') return;
    const file = pastedImage(e);
    if (file === null) return;
    e.preventDefault();
    if (!reading) onScreenshot(file);
  };
  const read = state.phase === 'done' ? state.read : null;
  // Price is a company cost: without See company costs the route sends no pageCost and the row is hidden.
  const money: MoneyView = { cost: read !== null && read.pageCost !== undefined, sell: seeSellPrices };
  // The fields of this read: a new read starts from its own values.
  const base = draftProp !== undefined ? draftProp : ownDraft;
  const draft = read === null ? null : base !== null && base.readId === read.id ? base : initialDraft(read);
  const setDraft = (next: FieldDraft) => (onDraft ? onDraft(next) : setOwnDraft(next));
  const item = draft !== null && read !== null ? newItem(draft, money, read.confidence) : null;
  return (
    <section
      className={styles.card}
      data-testid="add-product-card"
      aria-label={t('office.add_product.title')}
      onPaste={pasteScreenshot}
    >
      <header className={styles.header}>
        <div className={styles.heading}>
          <h2 className={styles.title}>{t('office.add_product.title')}</h2>
          <p className={styles.subtitle}>{t('office.add_product.subtitle')}</p>
        </div>
        <button
          type="button"
          className={styles.close}
          data-testid="add-product-close"
          aria-label={t('office.add_product.close')}
          title={t('office.add_product.close')}
          onClick={onClose}
        >
          <Icon name="close" size={20} />
        </button>
      </header>
      <div className={styles.body}>
        <div className={styles.modes} role="group" aria-label={t('office.add_product.modes')}>
          {(
            [
              ['link', 'add_link', 'office.add_product.mode_link'],
              ['text', 'content_paste', 'office.add_product.mode_text'],
              ['screenshot', 'select_all', 'office.add_product.mode_screenshot'],
            ] as const
          ).map(([m, icon, label]) => (
            <button
              key={m}
              type="button"
              className={m === mode ? `${styles.mode} ${styles.modeOn}` : styles.mode}
              aria-pressed={m === mode}
              data-testid={`add-product-mode-${m}`}
              onClick={() => onMode(m)}
            >
              <Icon name={icon} size={16} />
              {t(label)}
            </button>
          ))}
        </div>
        {mode === 'link' ? (
          <>
        <label className={styles.label} htmlFor="add-product-url">
          {t('office.add_product.url_label')}
        </label>
        <div className={styles.urlRow}>
          <Icon name="add_link" size={16} />
          <input
            id="add-product-url"
            type="url"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            className={styles.url}
            data-testid="add-product-url"
            value={url}
            onChange={(e) => onUrl(e.target.value)}
            onPaste={(e) => {
              const pasted = e.clipboardData.getData('text').trim();
              if (pasted === '') return;
              e.preventDefault();
              onUrl(pasted);
              onRead(pasted);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && url.trim() !== '') {
                e.preventDefault();
                onRead(url.trim());
              }
            }}
          />
        </div>
          </>
        ) : null}
        {mode !== 'link' && source !== null ? (
          <p className={styles.source} data-testid="add-product-source" title={source}>
            {t('office.add_product.source', { url: source })}
          </p>
        ) : null}
        {mode === 'text' ? (
          <>
            <label className={styles.label} htmlFor="add-product-text">
              {t('office.add_product.text_label')}
            </label>
            <textarea
              id="add-product-text"
              className={styles.text}
              data-testid="add-product-text"
              maxLength={PASTED_TEXT_MAX_CHARS}
              placeholder={t('office.add_product.text_placeholder')}
              value={text}
              onChange={(e) => onText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && text.trim() !== '' && !reading) {
                  e.preventDefault();
                  onReadText(text);
                }
              }}
            />
            <button
              type="button"
              className={styles.read}
              data-testid="add-product-read-text"
              disabled={text.trim() === '' || reading}
              onClick={() => onReadText(text)}
            >
              {t('office.add_product.text_read')}
            </button>
          </>
        ) : null}
        {mode === 'screenshot' ? (
          <div
            className={styles.target}
            data-testid="add-product-screenshot-target"
            role="group"
            tabIndex={0}
            aria-label={t('office.add_product.screenshot_label')}
          >
            <Icon name="select_all" size={20} />
            <span>{t('office.add_product.screenshot_target')}</span>
            <button
              type="button"
              className={styles.chip}
              data-testid="add-product-screenshot-choose"
              disabled={reading}
              onClick={pickFile}
            >
              <Icon name="upload" size={16} />
              {t('office.add_product.screenshot_choose')}
            </button>
          </div>
        ) : null}
        <input
          ref={fileInput}
          type="file"
          accept={PHOTO_ACCEPT}
          className={styles.fileInput}
          data-testid="add-product-screenshot-file"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) onScreenshot(file);
          }}
        />
        <StatusLine state={state} />
        {read !== null ? (
          <>
            {read.thumbUrl !== null ? (
            <div className={styles.image} data-testid="add-product-image">
              <div className={styles.imageBox}>
                {/* eslint-disable-next-line @next/next/no-img-element -- a signed Storage link, not a static asset */}
                <img src={read.thumbUrl} alt="" width={72} height={72} data-testid="add-product-thumb" />
              </div>
              <div>
                <p className={styles.imageTitle}>{t('office.add_product.image_title')}</p>
                <p className={styles.imageNote}>
                  {t('office.add_product.image_note', { type: genericType(t, read) })}
                </p>
              </div>
            </div>
            ) : null}
            {draft !== null ? (
              <FieldRows
                confidence={read.confidence}
                draft={draft}
                money={money}
                onDraft={setDraft}
                pickSpecSheet={() => specInput.current?.click()}
                pickTexture={() => textureInput.current?.click()}
              />
            ) : null}
          </>
        ) : null}
        {state.phase === 'done' || state.phase === 'failed' ? (
          <div className={styles.fallback} data-testid="add-product-fallback">
            <span>{t('office.add_product.fallback')}</span>
            <button
              type="button"
              className={styles.chip}
              data-testid="add-product-fallback-text"
              onClick={() => onMode('text')}
            >
              <Icon name="content_paste" size={16} />
              {t('office.add_product.fallback_text')}
            </button>
            <button
              type="button"
              className={styles.chip}
              data-testid="add-product-fallback-screenshot"
              onClick={() => {
                onMode('screenshot');
                pickFile();
              }}
            >
              <Icon name="upload" size={16} />
              {t('office.add_product.fallback_screenshot')}
            </button>
          </div>
        ) : null}
        <input
          ref={specInput}
          type="file"
          accept="application/pdf"
          className={styles.fileInput}
          data-testid="add-product-input-specSheet"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(e) => {
            const file = e.target.files?.[0] ?? null;
            e.target.value = '';
            if (file !== null && draft !== null) setDraft({ ...draft, specSheet: file });
          }}
        />
        <input
          ref={textureInput}
          type="file"
          accept={PHOTO_ACCEPT}
          className={styles.fileInput}
          data-testid="add-product-input-texture"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(e) => {
            const file = e.target.files?.[0] ?? null;
            e.target.value = '';
            if (file !== null && draft !== null) setDraft({ ...draft, texture: file });
          }}
        />
      </div>
      <AddFooter
        draft={draft}
        money={money}
        item={item}
        canPlace={canPlace}
        onAdd={onAdd}
        library={library}
        onLibrary={onLibrary}
        saving={saving}
        saveFailed={saveFailed}
      />
    </section>
  );
}

const ROW_LABELS: Readonly<Record<ReadRow, MessageKey>> = {
  name: 'office.add_product.field.name',
  brand: 'office.add_product.field.brand',
  model: 'office.add_product.field.model',
  size: 'office.add_product.field.size',
  finish: 'office.add_product.field.finish',
  price: 'office.add_product.field.price',
  leadTime: 'office.add_product.field.lead_time',
  category: 'office.add_product.field.category',
};

const PROBLEM_TEXT: Readonly<Record<FieldProblem, MessageKey>> = {
  length: 'office.add_product.problem.length',
  money: 'office.add_product.problem.money',
  markup: 'office.add_product.problem.markup',
  amps: 'office.add_product.problem.amps',
};

// The dot's hover text: green says where it was read; amber and red give the read's reason.
function dotReason(t: T, level: ConfidenceLevel, reason: string | null | undefined): string {
  if (level === 'high') return t('office.add_product.confidence.high');
  if (reason) {
    return t(level === 'check' ? 'office.add_product.reason.check' : 'office.add_product.reason.guess', { reason });
  }
  return t(LEVEL_LABELS[level]);
}

function Problem({ draft, field }: { draft: FieldDraft; field: TextField }) {
  const t = useT();
  const problem = fieldProblem(draft, field);
  if (problem === null) return null;
  return (
    <dd className={styles.problem} data-testid={`add-product-problem-${field}`} role="alert">
      {t(PROBLEM_TEXT[problem])}
    </dd>
  );
}

// EZD-1607: the item detail card shows the same rows, filled from the saved item (its saved confidence).
export type FieldRowsProps = {
  confidence: Partial<Record<ReadRow, FieldConfidence>>;
  draft: FieldDraft;
  money: MoneyView;
  onDraft: (draft: FieldDraft) => void;
  pickSpecSheet: () => void;
  pickTexture: () => void;
};

export function FieldRows({ confidence, draft, money, onDraft, pickSpecSheet, pickTexture }: FieldRowsProps) {
  const t = useT();
  const edit = (field: TextField) => (e: { target: { value: string } }) => onDraft(editField(draft, field, e.target.value));
  const fixedSubs = draft.category === null ? undefined : FIXED_SUBCATEGORIES[draft.category];
  return (
    <>
      <dl className={styles.fields} data-testid="add-product-fields">
        {visibleRows(money).map((row) => {
          const level = rowLevel(draft, row);
          const confirmed = rowConfirmed(draft, row);
          const reason = level === null ? undefined : dotReason(t, level, confidence[row]?.reason);
          const tint = level === 'check' || level === 'guess' ? (confirmed ? '' : ` ${styles[level]}`) : '';
          const label = t(ROW_LABELS[row]);
          return (
            <div
              key={row}
              className={styles.row}
              data-testid={`add-product-row-${row}`}
              data-level={level ?? 'none'}
              data-confirmed={confirmed ? 'true' : 'false'}
            >
              <dt className={styles.rowLabel}>
                <label htmlFor={`add-product-value-${row}`}>{label}</label>
              </dt>
              <dd className={`${styles.value}${tint}`}>
                {row === 'category' ? (
                  <span className={styles.categoryCell}>
                    <select
                      id="add-product-value-category"
                      className={styles.input}
                      data-testid="add-product-value-category"
                      value={draft.category ?? ''}
                      onChange={(e) =>
                        onDraft(editCategory(draft, isCatalogCategory(e.target.value) ? e.target.value : null))
                      }
                    >
                      <option value="">—</option>
                      {CATALOG_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {t(CATEGORY_LABELS[c])}
                        </option>
                      ))}
                    </select>
                    <span aria-hidden="true">›</span>
                    {fixedSubs !== undefined ? (
                      <select
                        className={styles.input}
                        data-testid="add-product-value-subcategory"
                        aria-label={t('office.add_product.field.subcategory')}
                        value={draft.values.subcategory}
                        onChange={edit('subcategory')}
                      >
                        <option value="">—</option>
                        {fixedSubs.map(([key, labelKey]) => (
                          <option key={key} value={key}>
                            {t(labelKey)}
                          </option>
                        ))}
                        {draft.values.subcategory !== '' &&
                        !fixedSubs.some(([key]) => key === draft.values.subcategory) ? (
                          <option value={draft.values.subcategory}>{draft.values.subcategory}</option>
                        ) : null}
                      </select>
                    ) : (
                      <input
                        className={styles.input}
                        data-testid="add-product-value-subcategory"
                        aria-label={t('office.add_product.field.subcategory')}
                        value={draft.values.subcategory}
                        onChange={edit('subcategory')}
                      />
                    )}
                  </span>
                ) : (
                  <>
                    <input
                      id={`add-product-value-${row}`}
                      className={styles.input}
                      data-testid={`add-product-value-${row}`}
                      value={draft.values[row]}
                      aria-invalid={fieldProblem(draft, row) !== null}
                      inputMode={row === 'price' ? 'decimal' : undefined}
                      autoComplete="off"
                      onChange={edit(row)}
                    />
                    {row === 'price' && level !== null && !draft.edited.includes('price') ? (
                      <span className={styles.list} data-testid="add-product-price-list">
                        {t('office.add_product.price_list')}
                      </span>
                    ) : null}
                  </>
                )}
              </dd>
              <dd className={styles.dotCell}>
                {level === 'high' ? (
                  <span
                    className={`${styles.dot} ${styles.dot_high}`}
                    data-testid={`add-product-dot-${row}`}
                    data-level={level}
                    title={reason}
                    aria-label={reason}
                    role="img"
                  />
                ) : level !== null ? (
                  <button
                    type="button"
                    className={`${styles.dot} ${styles.dotButton} ${styles[`dot_${level}`]}`}
                    data-testid={`add-product-dot-${row}`}
                    data-level={level}
                    data-confirmed={confirmed ? 'true' : 'false'}
                    title={reason}
                    aria-label={t('office.add_product.confirm_row', { field: label, reason: reason ?? '' })}
                    aria-pressed={confirmed}
                    onClick={() => onDraft(confirmRow(draft, row))}
                  />
                ) : null}
              </dd>
              {row !== 'category' ? <Problem draft={draft} field={row} /> : null}
            </div>
          );
        })}
      </dl>
      <ul className={styles.legend} data-testid="add-product-legend">
        {(['high', 'check', 'guess'] as const).map((l) => (
          <li key={l}>
            <span className={`${styles.dot} ${styles[`dot_${l}`]}`} aria-hidden="true" />
            {t(LEVEL_LABELS[l])}
          </li>
        ))}
      </ul>
      <MoreRows draft={draft} money={money} onDraft={onDraft} pickSpecSheet={pickSpecSheet} pickTexture={pickTexture} />
    </>
  );
}

type MoreRow =
  | { kind: 'text'; field: TextField; label: MessageKey; placeholder?: MessageKey; mode?: 'decimal' | 'url' }
  | { kind: 'sell' }
  | { kind: 'file'; file: 'specSheet' | 'texture'; label: MessageKey }
  | { kind: 'volts' }
  | { kind: 'utility'; utility: Utility; label: MessageKey };

const UTILITY_LABELS: Readonly<Record<Utility, MessageKey>> = {
  gas: 'office.add_product.field.gas',
  water: 'office.add_product.field.water',
  drain: 'office.add_product.field.drain',
};

// S09 "Field rows: SKU, Cost, Sell price, Markup, Supplier, Rough-in, Cutout size, Spec sheet PDF, Allowance category,
// Texture/photo for rendering, Source URL", in that order (Cost is the Price row above, Settled "One row labelled
// Price"), then the appliance rows.
function moreRows(draft: FieldDraft, money: MoneyView): MoreRow[] {
  const rows: MoreRow[] = [{ kind: 'text', field: 'sku', label: 'office.add_product.field.sku' }];
  if (money.sell) {
    rows.push({ kind: 'sell' });
    rows.push({
      kind: 'text',
      field: 'markup',
      label: 'office.add_product.field.markup',
      placeholder: 'office.add_product.markup_placeholder',
      mode: 'decimal',
    });
  }
  rows.push(
    { kind: 'text', field: 'supplier', label: 'office.add_product.field.supplier' },
    {
      kind: 'text',
      field: 'roughIn',
      label: 'office.add_product.field.rough_in',
      placeholder: 'office.add_product.two_placeholder',
    },
    {
      kind: 'text',
      field: 'cutout',
      label: 'office.add_product.field.cutout',
      placeholder: 'office.add_product.two_placeholder',
    },
    { kind: 'file', file: 'specSheet', label: 'office.add_product.field.spec_sheet' },
    { kind: 'text', field: 'allowanceCategory', label: 'office.add_product.field.allowance_category' },
    { kind: 'file', file: 'texture', label: 'office.add_product.field.texture' },
    { kind: 'text', field: 'sourceUrl', label: 'office.add_product.field.source_url', mode: 'url' },
  );
  if (hasApplianceRows(draft.category, draft.values.subcategory)) {
    rows.push(
      { kind: 'volts' },
      { kind: 'text', field: 'amps', label: 'office.add_product.field.amps', mode: 'decimal' },
      ...UTILITIES.map((utility): MoreRow => ({ kind: 'utility', utility, label: UTILITY_LABELS[utility] })),
    );
  }
  return rows;
}

function moreKey(row: MoreRow): string {
  switch (row.kind) {
    case 'text':
      return row.field;
    case 'file':
      return row.file;
    case 'utility':
      return row.utility;
    default:
      return row.kind;
  }
}

function MoreRows({ draft, money, onDraft, pickSpecSheet, pickTexture }: Omit<FieldRowsProps, 'confidence'>) {
  const t = useT();
  const sell = draftSellCents(draft);
  return (
    <dl className={styles.fields} data-testid="add-product-more">
      {moreRows(draft, money).map((row) => {
        const key = moreKey(row);
        const id = `add-product-input-${key}`;
        let label: MessageKey;
        let cell: ReactNode;
        switch (row.kind) {
          case 'text':
            label = row.label;
            cell = (
              <input
                id={id}
                className={styles.input}
                data-testid={id}
                value={draft.values[row.field]}
                placeholder={row.placeholder ? t(row.placeholder) : undefined}
                inputMode={row.mode}
                aria-invalid={fieldProblem(draft, row.field) !== null}
                autoComplete="off"
                spellCheck={row.mode === 'url' ? false : undefined}
                onChange={(e) => onDraft(editField(draft, row.field, e.target.value))}
              />
            );
            break;
          case 'sell':
            label = 'office.add_product.field.sell';
            cell = (
              <output id={id} data-testid="add-product-sell">
                {sell === null || !money.cost ? '—' : moneyText(sell / 100)}
              </output>
            );
            break;
          case 'file': {
            label = row.label;
            const chosen = draft[row.file];
            cell = (
              <span className={styles.fileCell}>
                <button
                  id={id}
                  type="button"
                  className={styles.chip}
                  data-testid={`add-product-choose-${row.file}`}
                  onClick={row.file === 'specSheet' ? pickSpecSheet : pickTexture}
                >
                  <Icon name="upload" size={16} />
                  {t('office.add_product.choose_file')}
                </button>
                {chosen !== null ? (
                  <span className={styles.fileName} data-testid={`add-product-file-${row.file}`} title={chosen.name}>
                    {chosen.name}
                  </span>
                ) : null}
              </span>
            );
            break;
          }
          case 'volts':
            label = 'office.add_product.field.volts';
            cell = (
              <select
                id={id}
                className={styles.input}
                data-testid={id}
                value={draft.volts}
                onChange={(e) => onDraft({ ...draft, volts: e.target.value as Volts })}
              >
                <option value="">—</option>
                <option value="120">{t('office.add_product.volts', { volts: 120 })}</option>
                <option value="240">{t('office.add_product.volts', { volts: 240 })}</option>
              </select>
            );
            break;
          case 'utility':
            label = row.label;
            cell = (
              <input
                id={id}
                type="checkbox"
                data-testid={id}
                checked={draft.utilities[row.utility]}
                onChange={(e) =>
                  onDraft({ ...draft, utilities: { ...draft.utilities, [row.utility]: e.target.checked } })
                }
              />
            );
            break;
        }
        const boxed = row.kind === 'text' || row.kind === 'volts';
        return (
          <div key={key} className={styles.row} data-testid={`add-product-extra-${key}`}>
            <dt className={styles.rowLabel}>
              <label htmlFor={id}>{t(label)}</label>
            </dt>
            <dd className={boxed ? styles.value : styles.plain}>{cell}</dd>
            <dd className={styles.dotCell} />
            {row.kind === 'text' ? <Problem draft={draft} field={row.field} /> : null}
          </div>
        );
      })}
    </dl>
  );
}

// S09 footer: Save to company library, then Add to catalog and Add and place, disabled until every amber and red row is
// confirmed and the fields can be saved (Decision 3), and while a save runs. Add and place also needs the host's gate
// and an item whose group places on the plan (EZD-1606 Settled "Add and place").
function AddFooter({
  draft,
  money,
  item,
  canPlace,
  onAdd,
  library,
  onLibrary,
  saving,
  saveFailed,
}: {
  draft: FieldDraft | null;
  money: MoneyView;
  item: NewCatalogItem | null;
  canPlace: boolean;
  onAdd: (item: NewCatalogItem, place: boolean) => void;
  library: boolean;
  onLibrary: (library: boolean) => void;
  saving: boolean;
  saveFailed: boolean;
}) {
  const t = useT();
  const waiting = draft === null ? 0 : rowsToConfirm(draft, money).length;
  const ready = item !== null && draft !== null && canAdd(draft, money) && !saving;
  const places = item !== null && catalogPlaceKind(item) !== null;
  let note: string | null = null;
  if (draft !== null && waiting > 0) {
    note = waiting === 1 ? t('office.add_product.to_confirm_one') : t('office.add_product.to_confirm', { count: waiting });
  } else if (draft !== null && (draft.values.name.trim() === '' || draft.category === null)) {
    note = t('office.add_product.needs_name_category');
  }
  return (
    <footer className={styles.footer} data-testid="add-product-footer">
      {note !== null ? (
        <p className={styles.footerNote} data-testid="add-product-note" role="status">
          {note}
        </p>
      ) : null}
      {saveFailed ? (
        <p className={styles.footerError} data-testid="add-product-save-failed" role="alert">
          {t('office.add_product.save_failed')}
        </p>
      ) : null}
      <div className={styles.actions}>
        <label className={styles.library}>
          <input
            type="checkbox"
            data-testid="add-product-library"
            checked={library}
            disabled={saving}
            onChange={(e) => onLibrary(e.target.checked)}
          />
          <span>{t('office.add_product.library')}</span>
        </label>
        <button
          type="button"
          className={styles.add}
          data-testid="add-product-add"
          disabled={!ready}
          onClick={() => item !== null && onAdd(item, false)}
        >
          {t('office.add_product.add')}
        </button>
        <button
          type="button"
          className={styles.addPlace}
          data-testid="add-product-add-place"
          disabled={!ready || !canPlace || !places}
          onClick={() => item !== null && onAdd(item, true)}
        >
          <Icon name="add" size={18} />
          {t('office.add_product.add_place')}
        </button>
      </div>
    </footer>
  );
}

// The failed line: a screenshot the browser or the server could not use says why; any other failure is the read's.
function failureText(code: string): MessageKey {
  switch (code) {
    case 'photo_type':
      return 'office.add_product.screenshot_type';
    case 'photo_size':
      return 'office.add_product.screenshot_size';
    case 'photo_unreadable':
    case 'screenshot_unreadable':
      return 'office.add_product.screenshot_unreadable';
    default:
      return 'office.add_product.read_failed';
  }
}

function StatusLine({ state }: { state: ReadState }) {
  const t = useT();
  if (state.phase === 'idle') return null;
  if (state.phase === 'reading') {
    return (
      <p className={styles.status} data-testid="add-product-status" data-state="reading" role="status">
        <Icon name="autorenew" size={16} />
        <span>{t('office.add_product.reading')}</span>
      </p>
    );
  }
  if (state.phase === 'failed') {
    return (
      <p className={`${styles.status} ${styles.statusFailed}`} data-testid="add-product-status" data-state="failed" role="alert">
        <Icon name="error" size={16} />
        <span data-testid="add-product-error">{t(failureText(state.code))}</span>
      </p>
    );
  }
  const { filled, elapsedMs } = state.output;
  return (
    <p className={`${styles.status} ${styles.statusDone}`} data-testid="add-product-status" data-state="done" role="status">
      <Icon name="check_circle" size={16} />
      <span className={styles.statusDoneText}>{t('office.add_product.reading_done')}</span>
      <span data-testid="add-product-filled">
        {filled === 1 ? t('office.add_product.filled_one') : t('office.add_product.filled', { count: filled })}
      </span>
      <span className={styles.seconds} data-testid="add-product-seconds">
        {t('office.add_product.seconds', { seconds: elapsedSeconds(elapsedMs) })}
      </span>
    </p>
  );
}

export type AddProductCardProps = {
  projectId: string;
  onClose: () => void;
  // The drawer's pending card while a read runs or until the card closes (S09 "replaced by the new card when saved").
  onPending?: (pending: PendingRead | null) => void;
  // Tests pass a channel; the app takes the project channel from the realtime hub.
  channel?: () => Promise<{ handle: Channel; release: () => void }>;
  // Tests pass a shrinker; the app shrinks a screenshot in the photo worker.
  shrinker?: PhotoShrinker;
  // EZD-1605: Sell price and Markup rows (See sell prices).
  seeSellPrices?: boolean;
  // EZD-1606: Add and place's own gates (Edit model, the lock, the plan shown), and the saved item, with whether it is
  // to be placed, once the card has closed.
  canPlace?: boolean;
  onSaved?: (item: DrawerItem, place: boolean) => void;
  // Tests pass a fetch; the app uses the browser's.
  fetchFn?: typeof fetch;
};

const hubChannel = (projectId: string) => async () => {
  const { getRealtimeHub } = await import('../../lib/realtime');
  const handle = getRealtimeHub().project(projectId);
  return { handle, release: () => handle.release() };
};

type Started = { jobId: string } | { status: 'failed'; code: string };

export function AddProductCard({
  projectId,
  onClose,
  onPending,
  channel,
  shrinker,
  seeSellPrices = false,
  canPlace = false,
  onSaved,
  fetchFn,
}: AddProductCardProps) {
  const [url, setUrl] = useState('');
  const [mode, setMode] = useState<AddMode>('link');
  const [text, setText] = useState('');
  // The link last read in this card: the source of a later text or screenshot read (Settled "Keep the URL as source").
  const [source, setSource] = useState<string | null>(null);
  const [state, setState] = useState<ReadState>({ phase: 'idle' });
  // The finished read's row, discarded when the card closes or a new read starts. A read still running then keeps its
  // watcher until the job ends and discards the row the job wrote (Settled "A row is deleted when its card saves or
  // closes").
  const readId = useRef<string | null>(null);
  const attempt = useRef(0);
  // The photo worker, made on the first screenshot and ended with the card.
  const worker = useRef<{ shrink: PhotoShrinker; dispose(): void } | null>(null);

  const drop = useCallback(() => {
    if (readId.current !== null) void discardCatalogRead(readId.current);
    readId.current = null;
  }, []);

  useEffect(
    () => () => {
      attempt.current += 1;
      drop();
      worker.current?.dispose();
      worker.current = null;
    },
    [drop],
  );

  // One read: `begin` starts it at its route; `link` is the link read or kept as source ('' when none). The pending
  // card names the link's supplier; a read with no link has none (nothing to name).
  const run = useCallback(
    async (link: string, begin: () => Promise<Started>) => {
      drop();
      const mine = ++attempt.current;
      const current = () => attempt.current === mine;
      setState({ phase: 'reading', url: link });
      if (link !== '') onPending?.({ supplier: supplierOf(link), product: linkWords(link) });
      const fail = (code: string) => {
        if (!current()) return;
        setState({ phase: 'failed', url: link, code });
        onPending?.(null);
      };
      const started = await begin();
      if ('status' in started) return fail(started.code);
      let ch: { handle: Channel; release: () => void };
      try {
        ch = await (channel ?? hubChannel(projectId))();
      } catch {
        return fail('failed');
      }
      const off = watchLinkRead(ch.handle, started.jobId, (answer: ReadAnswer) => {
        off();
        ch.release();
        if (!current()) {
          // The card closed or moved on while this read ran: its row goes.
          if (answer.status === 'done') void discardCatalogRead(answer.read.id);
          return;
        }
        if (answer.status === 'failed') return fail(answer.code);
        readId.current = answer.read.id;
        setState({ phase: 'done', url: link, output: answer.output, read: answer.read });
        if (link !== '' && answer.read.fields.name !== null) {
          onPending?.({ supplier: supplierOf(link), product: answer.read.fields.name });
        }
      });
    },
    [channel, drop, onPending, projectId],
  );

  const readLink = useCallback(
    (link: string) => {
      // Only a link the server takes is kept; a refused string (invalid_url) leaves no source.
      setSource(sourceLink(link));
      void run(link, () => startLinkRead(projectId, link));
    },
    [projectId, run],
  );

  const readText = useCallback(
    (pasted: string) => {
      void run(source ?? '', () => startTextRead(projectId, pasted, source));
    },
    [projectId, run, source],
  );

  const readScreenshot = useCallback(
    (file: File) => {
      setMode('screenshot');
      void run(source ?? '', async () => {
        if (shrinker === undefined && worker.current === null) worker.current = createPhotoWorkerShrinker();
        const prepared = await preparePhoto(file, shrinker ?? worker.current!.shrink);
        if (!prepared.ok) return { status: 'failed', code: `photo_${prepared.problem}` };
        return startScreenshotRead(projectId, prepared.photo.jpeg, source);
      });
    },
    [projectId, run, shrinker, source],
  );

  const close = useCallback(() => {
    attempt.current += 1;
    drop();
    onPending?.(null);
    onClose();
  }, [drop, onClose, onPending]);

  const [library, setLibrary] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const add = useCallback(
    (item: NewCatalogItem, place: boolean) => {
      setSaving(true);
      setSaveFailed(false);
      void saveCatalogItem(projectId, library, item, fetchFn).then((answer) => {
        if (!('item' in answer)) {
          setSaving(false);
          setSaveFailed(true);
          return;
        }
        // The save removed the read row with it: nothing left to discard.
        if (readId.current === item.readId) readId.current = null;
        close();
        onSaved?.(answer.item, place);
      });
    },
    [close, fetchFn, library, onSaved, projectId],
  );

  return (
    <AddProductCardView
      url={url}
      state={state}
      onUrl={setUrl}
      onRead={readLink}
      onClose={close}
      mode={mode}
      onMode={setMode}
      text={text}
      onText={setText}
      onReadText={readText}
      onScreenshot={readScreenshot}
      source={source}
      seeSellPrices={seeSellPrices}
      onAdd={add}
      canPlace={canPlace}
      library={library}
      onLibrary={setLibrary}
      saving={saving}
      saveFailed={saveFailed}
    />
  );
}
