'use client';

// EZD-1609 (S15e Open catalog; vault/build/assumptions/EZD-1609.md Settled "'Open catalog' at company scope": "Add
// product and item detail work as in the editor", and its Open row "Add product at company scope"): Add product on the
// company catalog page (Settings > Catalog > Open catalog). The editor's card reads a link, pasted text or a screenshot
// through a job and a live channel that belong to a project; this page has no project, so the item is typed by hand
// into the same field rows and saved to the company library (POST /api/catalog with no project and no read). Add to
// catalog needs a name and a category and every typed value readable (add-product-fields `canAdd`); there is nothing
// to confirm, no Save to company library box (the item can only go to the library) and no Add and place (no plan).
// EZD-2117 (AC-EZD-2117-1, -2): a picked Spec sheet PDF or Texture/photo is checked at once and sent after the save, as
// in the editor's card; an item saved without a chosen file keeps the card open with a line saying so.
import { useRef, useState } from 'react';
import { Icon } from '../icon/Icon';
import {
  SPEC_SHEET_ACCEPT,
  TEXTURE_ACCEPT,
  type DrawerItem,
  type ItemFileKind,
  type ItemFileProblem,
} from '../../lib/catalog/catalog';
import { useT } from '../../lib/messages';
import { checkItemFile, saveCatalogItem, type UploadFn } from './add-product-client';
import { blankDraft, newItem, type FieldDraft, type MoneyView, type NewCatalogItem } from './add-product-fields';
import { FieldRows } from './FieldRows';
import styles from './AddProductCard.module.css';

export type CompanyAddProductCardViewProps = {
  money: MoneyView;
  onClose: () => void;
  onAdd: (item: NewCatalogItem) => void;
  saving?: boolean;
  saveFailed?: boolean;
  // EZD-2117: the item was saved but a chosen file was not kept.
  filesFailed?: boolean;
  // Tests pass a draft; the card keeps its own otherwise.
  draft?: FieldDraft;
};

const NO_CONFIDENCE = {};

export function CompanyAddProductCardView({
  money,
  onClose,
  onAdd,
  saving = false,
  saveFailed = false,
  filesFailed = false,
  draft: draftProp,
}: CompanyAddProductCardViewProps) {
  const t = useT();
  const specInput = useRef<HTMLInputElement>(null);
  const textureInput = useRef<HTMLInputElement>(null);
  const [ownDraft, setDraft] = useState<FieldDraft>(blankDraft);
  const draft = draftProp ?? ownDraft;
  const [fileProblems, setFileProblems] = useState<Partial<Record<ItemFileKind, ItemFileProblem>>>({});
  const pickedFile = (kind: ItemFileKind, file: File) => {
    void checkItemFile(kind, file).then((problem) => {
      setFileProblems((p) => ({ ...p, [kind]: problem ?? undefined }));
      setDraft({ ...draft, [kind]: problem === null ? file : null });
    });
  };
  const item = newItem(draft, money, NO_CONFIDENCE);
  const needs = draft.values.name.trim() === '' || draft.category === null;
  return (
    <section className={styles.card} data-testid="add-product-card" aria-label={t('office.add_product.title')}>
      <header className={styles.header}>
        <div className={styles.heading}>
          <h2 className={styles.title}>{t('office.add_product.title')}</h2>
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
        <fieldset className={styles.fieldset} disabled={saving}>
          <FieldRows
            confidence={NO_CONFIDENCE}
            draft={draft}
            money={money}
            onDraft={setDraft}
            pickSpecSheet={() => specInput.current?.click()}
            pickTexture={() => textureInput.current?.click()}
            files={{ problems: fileProblems }}
          />
        </fieldset>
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
      <footer className={styles.footer} data-testid="add-product-footer">
        {needs ? (
          <p className={styles.footerNote} data-testid="add-product-note" role="status">
            {t('office.add_product.needs_name_category')}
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
          <button
            type="button"
            className={styles.add}
            data-testid="add-product-add"
            disabled={item === null || saving || filesFailed}
            onClick={() => item !== null && onAdd(item)}
          >
            {t('office.add_product.add')}
          </button>
        </div>
      </footer>
    </section>
  );
}

export type CompanyAddProductCardProps = {
  money: MoneyView;
  onClose: () => void;
  // The saved item, once the card has closed.
  onSaved: (item: DrawerItem) => void;
  // Tests pass a fetch; the app uses the browser's.
  fetchFn?: typeof fetch;
  // EZD-2117: tests pass the Storage upload of a spec sheet; the app uses lib/storage/upload.ts.
  upload?: UploadFn;
};

export function CompanyAddProductCard({ money, onClose, onSaved, fetchFn, upload }: CompanyAddProductCardProps) {
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [filesFailed, setFilesFailed] = useState(false);
  const add = (item: NewCatalogItem) => {
    setSaving(true);
    setSaveFailed(false);
    void saveCatalogItem(null, true, item, fetchFn, upload).then((answer) => {
      if (!('item' in answer)) {
        setSaving(false);
        setSaveFailed(true);
        return;
      }
      if (answer.filesFailed !== undefined) {
        setSaving(false);
        setFilesFailed(true);
        onSaved(answer.item);
        return;
      }
      onClose();
      onSaved(answer.item);
    });
  };
  return (
    <CompanyAddProductCardView
      money={money}
      onClose={onClose}
      onAdd={add}
      saving={saving}
      saveFailed={saveFailed}
      filesFailed={filesFailed}
    />
  );
}
