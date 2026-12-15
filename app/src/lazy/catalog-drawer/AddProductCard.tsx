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
// EZD-2117 (S09 Controls "Spec sheet PDF is a file upload", "Texture/photo for rendering"; AC-EZD-2117-1, -2): a picked
// Spec sheet PDF or Texture/photo is checked at once (a file of another kind or too big is refused with a line in its
// row) and sent after the save (add-product-client.ts saveItemFiles). When the item is saved but a file is not kept,
// the card stays open with a line saying so, its Add buttons off, and the host gets the item without placing it.
import { useCallback, useEffect, useRef, useState, type ClipboardEvent } from 'react';
import { Icon } from '../../components/icon/Icon';
import { PHOTO_ACCEPT } from '../../lib/assistant/photo-rules';
import {
  PASTED_TEXT_MAX_CHARS,
  elapsedSeconds,
  linkWords,
  sourceLink,
  supplierOf,
  type CatalogRead,
  type CatalogReadOutput,
} from '../../lib/catalog/catalog-read';
import {
  canAdd,
  initialDraft,
  newItem,
  rowsToConfirm,
  type FieldDraft,
  type MoneyView,
  type NewCatalogItem,
} from '../../components/catalog-drawer/add-product-fields';
import { useT } from '../../lib/messages';
import type { MessageKey } from '../../server/messages/catalog';
import { createPhotoWorkerShrinker, preparePhoto, type PhotoShrinker } from '../../editor/assistant/photo-prepare';
import {
  discardCatalogRead,
  checkItemFile,
  saveCatalogItem,
  type UploadFn,
  startLinkRead,
  startScreenshotRead,
  startTextRead,
  watchLinkRead,
  type Channel,
  type ReadAnswer,
} from '../../components/catalog-drawer/add-product-client';
import { catalogPlaceKind } from '../../editor/catalog/catalog-place';
import {
  SPEC_SHEET_ACCEPT,
  TEXTURE_ACCEPT,
  type DrawerItem,
  type ItemFileKind,
  type ItemFileProblem,
} from '../../lib/catalog/catalog';
import type { PendingRead } from '../../components/catalog-drawer/CatalogDrawer';
import { FieldRows, type FieldRowsProps } from '../../components/catalog-drawer/FieldRows';
import styles from '../../components/catalog-drawer/AddProductCard.module.css';

export type AddMode = 'link' | 'text' | 'screenshot';

// `url` is the link of a link read, or the link kept as source of a text or screenshot read ('' when none).
export type ReadState =
  | { phase: 'idle' }
  | { phase: 'reading'; url: string }
  | { phase: 'done'; url: string; output: CatalogReadOutput; read: CatalogRead }
  | { phase: 'failed'; url: string; code: string };

export type { PendingRead };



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
  // EZD-2117: the item was saved but a chosen file was not kept.
  filesFailed?: boolean;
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
  filesFailed = false,
}: AddProductCardViewProps) {
  const t = useT();
  const [fileProblems, setFileProblems] = useState<Partial<Record<ItemFileKind, ItemFileProblem>>>({});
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
  // EZD-2117: a picked file is kept only when it is the right kind and size; otherwise its row says why.
  const pickedFile = (kind: ItemFileKind, file: File) => {
    void checkItemFile(kind, file).then((problem) => {
      setFileProblems((p) => ({ ...p, [kind]: problem ?? undefined }));
      if (draft !== null) setDraft({ ...draft, [kind]: problem === null ? file : null });
    });
  };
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
                files={{ problems: fileProblems }}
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
          accept={SPEC_SHEET_ACCEPT}
          className={styles.fileInput}
          data-testid="add-product-input-specSheet"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(e) => {
            const file = e.target.files?.[0] ?? null;
            e.target.value = '';
            if (file !== null) pickedFile('specSheet', file);
          }}
        />
        <input
          ref={textureInput}
          type="file"
          accept={TEXTURE_ACCEPT}
          className={styles.fileInput}
          data-testid="add-product-input-texture"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(e) => {
            const file = e.target.files?.[0] ?? null;
            e.target.value = '';
            if (file !== null) pickedFile('texture', file);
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
        filesFailed={filesFailed}
      />
    </section>
  );
}

export { FieldRows, type FieldRowsProps };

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
  filesFailed = false,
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
  filesFailed?: boolean;
}) {
  const t = useT();
  const waiting = draft === null ? 0 : rowsToConfirm(draft, money).length;
  const ready = item !== null && draft !== null && canAdd(draft, money) && !saving && !filesFailed;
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
      {filesFailed ? (
        <p className={styles.footerError} data-testid="add-product-files-failed" role="alert">
          {t('office.add_product.files_failed')}
        </p>
      ) : null}
      <div className={styles.actions}>
        <label className={styles.library}>
          <input
            type="checkbox"
            data-testid="add-product-library"
            checked={library}
            disabled={saving || filesFailed}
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
  // EZD-2117: tests pass the Storage upload of a spec sheet; the app uses lib/storage/upload.ts.
  upload?: UploadFn;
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
  upload,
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
  const [filesFailed, setFilesFailed] = useState(false);
  const add = useCallback(
    (item: NewCatalogItem, place: boolean) => {
      setSaving(true);
      setSaveFailed(false);
      void saveCatalogItem(projectId, library, item, fetchFn, upload).then((answer) => {
        if (!('item' in answer)) {
          setSaving(false);
          setSaveFailed(true);
          return;
        }
        // The save removed the read row with it: nothing left to discard.
        if (readId.current === item.readId) readId.current = null;
        if (answer.filesFailed !== undefined) {
          // EZD-2117: saved, but a file was not kept: say so and leave the card open; no placement.
          setSaving(false);
          setFilesFailed(true);
          onSaved?.(answer.item, false);
          return;
        }
        close();
        onSaved?.(answer.item, place);
      });
    },
    [close, fetchFn, library, onSaved, projectId, upload],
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
      filesFailed={filesFailed}
    />
  );
}
