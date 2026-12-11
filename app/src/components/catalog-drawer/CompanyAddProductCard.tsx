'use client';

// EZD-1609 (S15e Open catalog; vault/build/assumptions/EZD-1609.md Settled "'Open catalog' at company scope": "Add
// product and item detail work as in the editor", and its Open row "Add product at company scope"): Add product on the
// company catalog page (Settings > Catalog > Open catalog). The editor's card reads a link, pasted text or a screenshot
// through a job and a live channel that belong to a project; this page has no project, so the item is typed by hand
// into the same field rows and saved to the company library (POST /api/catalog with no project and no read). Add to
// catalog needs a name and a category and every typed value readable (add-product-fields `canAdd`); there is nothing
// to confirm, no Save to company library box (the item can only go to the library) and no Add and place (no plan).
import { useRef, useState } from 'react';
import { Icon } from '../icon/Icon';
import { PHOTO_ACCEPT } from '../../lib/assistant/photo-rules';
import type { DrawerItem } from '../../lib/catalog/catalog';
import { useT } from '../../lib/messages';
import { saveCatalogItem } from './add-product-client';
import { blankDraft, newItem, type FieldDraft, type MoneyView, type NewCatalogItem } from './add-product-fields';
import { FieldRows } from './FieldRows';
import styles from './AddProductCard.module.css';

export type CompanyAddProductCardViewProps = {
  money: MoneyView;
  onClose: () => void;
  onAdd: (item: NewCatalogItem) => void;
  saving?: boolean;
  saveFailed?: boolean;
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
  draft: draftProp,
}: CompanyAddProductCardViewProps) {
  const t = useT();
  const specInput = useRef<HTMLInputElement>(null);
  const textureInput = useRef<HTMLInputElement>(null);
  const [ownDraft, setDraft] = useState<FieldDraft>(blankDraft);
  const draft = draftProp ?? ownDraft;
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
          />
        </fieldset>
        <input
          ref={specInput}
          type="file"
          accept="application/pdf"
          className={styles.fileInput}
          tabIndex={-1}
          aria-hidden="true"
          onChange={(e) => {
            const file = e.target.files?.[0] ?? null;
            e.target.value = '';
            if (file !== null) setDraft({ ...draft, specSheet: file });
          }}
        />
        <input
          ref={textureInput}
          type="file"
          accept={PHOTO_ACCEPT}
          className={styles.fileInput}
          tabIndex={-1}
          aria-hidden="true"
          onChange={(e) => {
            const file = e.target.files?.[0] ?? null;
            e.target.value = '';
            if (file !== null) setDraft({ ...draft, texture: file });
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
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.add}
            data-testid="add-product-add"
            disabled={item === null || saving}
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
};

export function CompanyAddProductCard({ money, onClose, onSaved, fetchFn }: CompanyAddProductCardProps) {
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const add = (item: NewCatalogItem) => {
    setSaving(true);
    setSaveFailed(false);
    void saveCatalogItem(null, true, item, fetchFn).then((answer) => {
      if (!('item' in answer)) {
        setSaving(false);
        setSaveFailed(true);
        return;
      }
      onClose();
      onSaved(answer.item);
    });
  };
  return (
    <CompanyAddProductCardView money={money} onClose={onClose} onAdd={add} saving={saving} saveFailed={saveFailed} />
  );
}
