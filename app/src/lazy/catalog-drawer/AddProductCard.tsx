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
import { useCallback, useEffect, useRef, useState, type ClipboardEvent } from 'react';
import { Icon } from '../../components/icon/Icon';
import { CATEGORY_LABELS, formatInches } from '../../lib/catalog/catalog';
import { PHOTO_ACCEPT } from '../../lib/assistant/photo-rules';
import {
  PASTED_TEXT_MAX_CHARS,
  READ_ROWS,
  elapsedSeconds,
  linkWords,
  sourceLink,
  supplierOf,
  type CatalogRead,
  type CatalogReadOutput,
  type ConfidenceLevel,
  type ReadRow,
} from '../../lib/catalog/catalog-read';
import { useT } from '../../lib/messages';
import type { MessageKey } from '../../server/messages/catalog';
import { createPhotoWorkerShrinker, preparePhoto, type PhotoShrinker } from '../../editor/assistant/photo-prepare';
import {
  discardCatalogRead,
  startLinkRead,
  startScreenshotRead,
  startTextRead,
  watchLinkRead,
  type Channel,
  type ReadAnswer,
} from './add-product-client';
import { FIXED_SUBCATEGORIES } from './drawer-filter';
import { formatPrice } from './ProductCard';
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

const LEVEL_LABELS: Readonly<Record<ConfidenceLevel, MessageKey>> = {
  high: 'office.add_product.confidence.high',
  check: 'office.add_product.confidence.check',
  guess: 'office.add_product.confidence.guess',
};

type T = ReturnType<typeof useT>;

function subLabel(t: T, read: CatalogRead): string | null {
  const { category, subcategory } = read.fields;
  if (category === null || subcategory === null) return null;
  const fixed = FIXED_SUBCATEGORIES[category]?.find(([key]) => key === subcategory);
  return fixed ? t(fixed[1]) : subcategory;
}

/** The value a row shows, or null when the read found none. */
export function rowValue(t: T, row: ReadRow, read: CatalogRead): string | null {
  const f = read.fields;
  switch (row) {
    case 'size': {
      if (f.width === null && f.depth === null && f.height === null) return null;
      return [f.width, f.depth, f.height].map((v) => (v === null ? '—' : formatInches(v))).join(' × ');
    }
    case 'price':
      return read.pageCost === undefined || read.pageCost === null ? null : formatPrice(read.pageCost);
    case 'category': {
      if (f.category === null) return null;
      const sub = subLabel(t, read);
      const label = t(CATEGORY_LABELS[f.category]);
      return sub === null ? label : `${label} › ${sub}`;
    }
    default:
      return f[row];
  }
}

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
}: AddProductCardViewProps) {
  const t = useT();
  const fileInput = useRef<HTMLInputElement>(null);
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
  const rows = READ_ROWS.filter((row) => row !== 'price' || (read !== null && read.pageCost !== undefined));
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
            <dl className={styles.fields} data-testid="add-product-fields">
              {rows.map((row) => {
                const value = rowValue(t, row, read);
                const c = read.confidence[row];
                const level: ConfidenceLevel | null = value === null ? null : (c?.level ?? 'guess');
                const reason =
                  level === null
                    ? undefined
                    : level === 'high'
                      ? t('office.add_product.confidence.high')
                      : c?.reason
                        ? t(level === 'check' ? 'office.add_product.reason.check' : 'office.add_product.reason.guess', {
                            reason: c.reason,
                          })
                        : t(LEVEL_LABELS[level]);
                return (
                  <div key={row} className={styles.row} data-testid={`add-product-row-${row}`} data-level={level ?? 'none'}>
                    <dt className={styles.rowLabel}>{t(ROW_LABELS[row])}</dt>
                    <dd className={level === 'check' || level === 'guess' ? `${styles.value} ${styles[level]}` : styles.value} data-testid={`add-product-value-${row}`}>
                      {value ?? ''}
                    </dd>
                    <dd className={styles.dotCell}>
                      {level !== null ? (
                        <span
                          className={`${styles.dot} ${styles[`dot_${level}`]}`}
                          data-testid={`add-product-dot-${row}`}
                          data-level={level}
                          title={reason}
                          aria-label={reason}
                          role="img"
                        />
                      ) : null}
                    </dd>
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
      </div>
    </section>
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
};

const hubChannel = (projectId: string) => async () => {
  const { getRealtimeHub } = await import('../../lib/realtime');
  const handle = getRealtimeHub().project(projectId);
  return { handle, release: () => handle.release() };
};

type Started = { jobId: string } | { status: 'failed'; code: string };

export function AddProductCard({ projectId, onClose, onPending, channel, shrinker }: AddProductCardProps) {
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
    />
  );
}
