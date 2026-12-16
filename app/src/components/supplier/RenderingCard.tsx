'use client';

// EZD-917 (S12 Controls "Tags on / Off", "Fit", "Rendering canvas: click tag | Selects tag", "Rendering canvas: click
// untagged cabinet (Tag tool) | Opens code entry at that point", "Amber Not in plan tag", "View chips ... Switch the
// view within the supplier file", "Opacity | Slider 0–100%, rendering image only"; Decisions 4 "A click is enough to
// place a tag"; Decisions 7; board S12 rendering card; vault/build/assumptions/EZD-917.md Settled "Views in file"): the
// rendering card. Tags sit at fractions of the image, so they stay on their cabinet at any card size.
// EZD-918 (S12 Decisions 3 "they show as dashed suggested tags and each needs Confirm"): Read codes suggestions are drawn
// dashed on view 1 of an image, "Suggested · {code}"; a click selects the suggestion (Confirm and Skip are in its row).
import { useEffect, useState, type FormEvent, type MouseEvent, type ReactElement } from 'react';
import { lazyModule } from '../../lib/lazy/lazy-module';
import { useT } from '../../lib/messages';
import { isFlagged, type SuggestedTag, type SupplierTag } from '../../lib/supplier/tags';
import type { MessageKey } from '../../server/messages/catalog';
import type { SupplierPdf } from '../../lazy/supplier-pdf';
import { Icon } from '../icon/Icon';
import touch from '../../styles/touch.module.css';
import styles from './SupplierTags.module.css';

export type RenderingFile = {
  id: string;
  name: string;
  supplierName: string | null;
  kind: 'image' | 'supplier_pdf';
  // One for an image; null for a supplier PDF, whose pages are counted when it opens.
  views: number | null;
  // The signed link to the image or the PDF.
  url: string;
};

// pdf.js loads only when a supplier PDF is opened (CLAUDE.md rule 11).
const supplierPdfModule = lazyModule(() => import('../../lazy/supplier-pdf'));

type PdfState =
  | { url: string; state: 'failed' }
  | { url: string; state: 'open'; pdf: SupplierPdf };

// A supplier PDF's page count and the page of `view` drawn as an image (Settled "Views in file": one view per page).
function usePdfPage(
  url: string | null,
  view: number,
): { pages: number | null; src: string | null; failed: boolean } {
  const [doc, setDoc] = useState<PdfState | null>(null);
  const [page, setPage] = useState<{ url: string; view: number; src: string } | null>(null);
  useEffect(() => {
    if (url === null) return;
    let live = true;
    let opened: SupplierPdf | null = null;
    void supplierPdfModule
      .load()
      .then((m) => m.openSupplierPdf(url))
      .then(
        (pdf) => {
          opened = pdf;
          if (live) setDoc({ url, state: 'open', pdf });
          else void pdf.close();
        },
        () => {
          if (live) setDoc({ url, state: 'failed' });
        },
      );
    return () => {
      live = false;
      void opened?.close();
    };
  }, [url]);
  const current = doc !== null && doc.url === url ? doc : null;
  useEffect(() => {
    if (current === null || current.state !== 'open' || url === null) return;
    let live = true;
    void current.pdf.drawPage(Math.min(Math.max(1, view), current.pdf.pages)).then(
      (src) => {
        if (live) setPage({ url, view, src });
      },
      () => {
        if (live) setDoc({ url, state: 'failed' });
      },
    );
    return () => {
      live = false;
    };
  }, [current, url, view]);
  if (url === null) return { pages: null, src: null, failed: false };
  return {
    pages: current?.state === 'open' ? current.pdf.pages : null,
    src: page !== null && page.url === url && page.view === view ? page.src : null,
    failed: current?.state === 'failed',
  };
}

export type RenderingCardProps = {
  file: RenderingFile;
  tags: readonly SupplierTag[];
  view: number;
  onView: (view: number) => void;
  selectedId: string | null;
  onSelectTag: (id: string) => void;
  // Set while the Tag tool is on and the viewer may tag: a click on the image opens the code entry there.
  onPlace: ((at: { x: number; y: number }, code: string) => Promise<MessageKey | null>) | null;
  // Read codes suggestions still to decide (image files only, view 1), drawn dashed.
  suggestions?: readonly SuggestedTag[];
  selectedSuggestion?: number | null;
  onSelectSuggestion?: (index: number) => void;
};

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

export function RenderingCard({
  file,
  tags,
  view,
  onView,
  selectedId,
  onSelectTag,
  onPlace,
  suggestions = [],
  selectedSuggestion = null,
  onSelectSuggestion,
}: RenderingCardProps): ReactElement {
  const t = useT();
  const [tagsOn, setTagsOn] = useState(true);
  const [opacity, setOpacity] = useState(100);
  const [entry, setEntry] = useState<{ x: number; y: number } | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState<MessageKey | null>(null);
  const [saving, setSaving] = useState(false);
  const [fitKey, setFitKey] = useState(0);

  const pdf = usePdfPage(file.kind === 'supplier_pdf' ? file.url : null, view);
  const views = file.kind === 'image' ? (file.views ?? 1) : (pdf.pages ?? 1);
  const src = file.kind === 'image' ? file.url : pdf.src;
  const shownTags = tags.filter((tag) => tag.view === view);

  const placeAt = (e: MouseEvent<HTMLDivElement>) => {
    if (onPlace === null) return;
    const box = e.currentTarget.getBoundingClientRect();
    if (box.width === 0 || box.height === 0) return;
    setEntry({
      x: clamp01((e.clientX - box.left) / box.width),
      y: clamp01((e.clientY - box.top) / box.height),
    });
    setCode('');
    setError(null);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (entry === null || onPlace === null || saving) return;
    if (code.trim() === '') return;
    setSaving(true);
    const refused = await onPlace(entry, code.trim());
    setSaving(false);
    if (refused !== null) {
      setError(refused);
      return;
    }
    setEntry(null);
    setCode('');
  };

  return (
    <section className={styles.card} data-testid="supplier-rendering-card">
      <header className={styles.cardHeader}>
        <Icon name="photo_library" size={16} />
        <span className={styles.cardName} title={file.name}>
          {file.name}
        </span>
        {file.supplierName ? <span className={styles.cardMeta}>{file.supplierName}</span> : null}
        <span className={styles.cardSpacer} />
        <div className={styles.segment} role="group">
          <button
            type="button"
            className={styles.segmentItem}
            aria-pressed={tagsOn}
            data-testid="supplier-tags-on"
            onClick={() => setTagsOn(true)}
          >
            {t('office.supplier.tags_on')}
          </button>
          <button
            type="button"
            className={styles.segmentItem}
            aria-pressed={!tagsOn}
            data-testid="supplier-tags-off"
            onClick={() => setTagsOn(false)}
          >
            {t('office.supplier.tags_off')}
          </button>
        </div>
        <button
          type="button"
          className={styles.textButton}
          data-testid="supplier-fit"
          onClick={() => setFitKey((k) => k + 1)}
        >
          {t('office.supplier.fit')}
        </button>
      </header>

      <div className={styles.renderingBody} key={fitKey}>
        {pdf.failed ? (
          <p className={styles.muted} role="alert" data-testid="supplier-pdf-failed">
            {t('office.supplier.pdf_failed')}
          </p>
        ) : src === null ? (
          <div className={styles.muted} aria-busy="true" data-testid="supplier-rendering-loading" />
        ) : (
          <div className={styles.imageFrame}>
            {/* The supplier's own image (a signed link) or a PDF page drawn here, shown as is. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={src}
              alt={file.name}
              className={styles.image}
              style={{ opacity: opacity / 100 }}
              data-testid="supplier-rendering-image"
              draggable={false}
            />
            <div
              className={styles.overlay}
              data-testid="supplier-rendering-canvas"
              data-placing={onPlace !== null ? 'true' : undefined}
              onClick={placeAt}
            >
              {tagsOn
                ? shownTags.map((tag) => (
                    <button
                      key={tag.id}
                      type="button"
                      className={`${styles.tag} ${touch.hitArea}`}
                      style={{ left: `${tag.x * 100}%`, top: `${tag.y * 100}%` }}
                      data-testid="supplier-tag"
                      data-tag-id={tag.id}
                      data-status={tag.status}
                      data-flagged={isFlagged(tag) ? 'true' : undefined}
                      data-selected={tag.id === selectedId ? 'true' : undefined}
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectTag(tag.id);
                      }}
                    >
                      {tag.status === 'not_in_plan'
                        ? t('office.supplier.not_in_plan', { code: tag.code })
                        : tag.code}
                    </button>
                  ))
                : null}
              {tagsOn && file.kind === 'image' && view === 1
                ? suggestions.map((s) => (
                    <button
                      key={`s${s.index}`}
                      type="button"
                      className={`${styles.suggestedTag} ${touch.hitArea}`}
                      style={{ left: `${s.x * 100}%`, top: `${s.y * 100}%` }}
                      data-testid="supplier-suggested-tag"
                      data-index={s.index}
                      data-selected={s.index === selectedSuggestion ? 'true' : undefined}
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectSuggestion?.(s.index);
                      }}
                    >
                      {t('office.supplier.suggested', { code: s.code })}
                    </button>
                  ))
                : null}
              {entry !== null ? (
                <form
                  className={styles.codeEntry}
                  style={{ left: `${entry.x * 100}%`, top: `${entry.y * 100}%` }}
                  data-testid="supplier-code-entry"
                  onClick={(e) => e.stopPropagation()}
                  onSubmit={(e) => void submit(e)}
                >
                  <input
                    // The entry opens on the user's click, so it takes the focus at once.
                    autoFocus
                    className={styles.codeInput}
                    data-testid="supplier-code-input"
                    aria-label={t('office.supplier.code_label')}
                    placeholder={t('office.supplier.code_placeholder')}
                    value={code}
                    maxLength={64}
                    disabled={saving}
                    onChange={(e) => {
                      setCode(e.target.value);
                      setError(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') setEntry(null);
                    }}
                  />
                  {error !== null ? (
                    <p className={styles.codeError} role="alert" data-testid="supplier-code-error">
                      {t(error)}
                    </p>
                  ) : null}
                </form>
              ) : null}
            </div>
          </div>
        )}
      </div>

      <footer className={styles.cardFooter}>
        {views > 1 ? (
          <div className={styles.views} data-testid="supplier-views">
            <span className={styles.footLabel}>{t('office.supplier.views_label')}</span>
            {Array.from({ length: views }, (_, i) => i + 1).map((n) => (
              <button
                key={n}
                type="button"
                className={styles.viewChip}
                aria-pressed={n === view}
                data-testid="supplier-view-chip"
                onClick={() => onView(n)}
              >
                {t('office.supplier.view_n', { n })}
              </button>
            ))}
          </div>
        ) : null}
        <span className={styles.cardSpacer} />
        <label className={styles.opacity}>
          <span className={styles.footLabel}>{t('office.supplier.opacity')}</span>
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={opacity}
            data-testid="supplier-opacity"
            onChange={(e) => setOpacity(Number(e.target.value))}
          />
          <span className={styles.opacityValue}>{opacity}%</span>
        </label>
      </footer>
    </section>
  );
}
