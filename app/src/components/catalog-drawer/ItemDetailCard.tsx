'use client';

// EZD-1607 (S09 Controls "Product card | Click: opens item detail/edit", "Collection row: Standard spec | Flagged with a
// star toggle on the item detail (Edit catalog; Decision 11)"; Decisions 8 and 11; Permissions; AC-EZD-1607-1 "Starring
// an item lists it under Standard spec"; vault/build/assumptions/EZD-1607.md Settled rows): the item detail card. It is
// the Add product card's layout filled in from the saved item (GET /api/catalog/[id]): the image, the field rows with
// their saved dots, the other rows. With Edit catalog the rows edit and Save changes saves them; the star in the header
// toggles Standard spec at once; Delete asks first, then hides the item. Without Edit catalog every row, the star and
// the footer are read-only (the footer is not shown). Money rows follow what the route sent (EZD-1605). Refresh prices and
// the price snapshot line are EZD-1608.
// EZD-1608 (S09 Controls "Refresh prices | Item detail", "Price snapshot indicator | ... item detail in project context";
// States "Offline ... Refresh prices disabled with a 'Needs connection' note"; vault/build/assumptions/EZD-1608.md Settled
// rows): with `prices` (the open project's) the card shows the item's snapshot line under the image and, under the rows,
// Refresh prices (Edit catalog) with the item's pending changes to accept or reject.
// EZD-2117 (S09 Controls "Spec sheet PDF is a file upload", "Texture/photo for rendering"; AC-EZD-2117-1, -2): the Spec
// sheet row shows an Open link to the stored file; a picked Spec sheet PDF or Texture/photo is checked at once (its row
// says why one is refused) and sent with Save changes; a file not kept leaves a line saying so.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from '../../components/icon/Icon';
import {
  drawerItemOf,
  SPEC_SHEET_ACCEPT,
  TEXTURE_ACCEPT,
  type DrawerItem,
  type ItemDetail,
  type ItemFileKind,
  type ItemFileProblem,
} from '../../lib/catalog/catalog';
import { useT } from '../../lib/messages';
import { useOnline } from '../../lib/network';
import {
  checkItemFile,
  deleteItem,
  fetchItemDetail,
  saveItemDetail,
  saveItemFiles,
  type ItemFiles,
  type UploadFn,
} from './add-product-client';
import { canAdd, changedEdit, detailDraft, detailMoney, type FieldDraft } from './add-product-fields';
import { FieldRows } from './FieldRows';
import { RefreshPrices, SnapshotLine, type PriceChecksState } from './PriceChecks';
import styles from './AddProductCard.module.css';

export type ItemDetailCardViewProps = {
  item: ItemDetail;
  // Edit catalog: the rows, the star, Save changes and Delete.
  canEdit: boolean;
  onClose: () => void;
  onSave: (draft: FieldDraft) => void;
  onStar: (on: boolean) => void;
  onDelete: () => void;
  // A save or Delete running, and the last one that failed.
  busy?: boolean;
  // EZD-2117: `files`: the fields saved but a chosen file was not kept.
  failed?: 'save' | 'delete' | 'files' | null;
  // EZD-1608: the open project's snapshots and checks, and the browser's connection.
  prices?: PriceChecksState | null;
  online?: boolean;
};

export function ItemDetailCardView({
  item,
  canEdit,
  onClose,
  onSave,
  onStar,
  onDelete,
  busy = false,
  failed = null,
  prices = null,
  online = true,
}: ItemDetailCardViewProps) {
  const t = useT();
  const specInput = useRef<HTMLInputElement>(null);
  const textureInput = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<FieldDraft>(() => detailDraft(item));
  const [dirty, setDirty] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [fileProblems, setFileProblems] = useState<Partial<Record<ItemFileKind, ItemFileProblem>>>({});
  // Save changes pressed: its answer starts the fields again. A star's answer keeps edits not saved yet.
  const [saving, setSaving] = useState(false);
  const [shown, setShown] = useState(item);
  if (shown !== item) {
    setShown(item);
    if (saving || !dirty) {
      setDraft(detailDraft(item));
      setDirty(false);
      setSaving(false);
    }
  }
  // A save that failed leaves the edits in place.
  if (saving && failed !== null && !busy) setSaving(false);
  const money = detailMoney(item);
  const edit = (next: FieldDraft) => {
    setDraft(next);
    setDirty(true);
  };
  const pickedFile = (kind: ItemFileKind, file: File) => {
    void checkItemFile(kind, file).then((problem) => {
      setFileProblems((p) => ({ ...p, [kind]: problem ?? undefined }));
      if (problem === null) edit({ ...draft, [kind]: file });
    });
  };
  const ready = canEdit && dirty && !busy && canAdd(draft, money);
  const sub = item.subcategory;
  return (
    <section className={styles.card} data-testid="item-detail-card" data-item={item.id} aria-label={t('office.catalog_drawer.detail.region')}>
      <header className={styles.header}>
        <div className={styles.heading}>
          <h2 className={styles.title} data-testid="item-detail-name">
            {item.name}
          </h2>
        </div>
        <button
          type="button"
          className={item.isStandardSpec ? `${styles.star} ${styles.starOn}` : styles.star}
          data-testid="item-detail-star"
          aria-pressed={item.isStandardSpec}
          aria-label={t('office.catalog_drawer.detail.standard_spec')}
          title={t('office.catalog_drawer.detail.standard_spec')}
          disabled={!canEdit || busy}
          onClick={() => onStar(!item.isStandardSpec)}
        >
          <Icon name="star" size={20} />
        </button>
        <button
          type="button"
          className={styles.close}
          data-testid="item-detail-close"
          aria-label={t('office.add_product.close')}
          title={t('office.add_product.close')}
          onClick={onClose}
        >
          <Icon name="close" size={20} />
        </button>
      </header>
      <div className={styles.body}>
        {item.thumbUrl !== null ? (
          <div className={styles.image} data-testid="item-detail-image">
            <div className={styles.imageBox}>
              {/* eslint-disable-next-line @next/next/no-img-element -- a signed Storage link, not a static asset */}
              <img src={item.thumbUrl} alt="" width={72} height={72} />
            </div>
            <div>
              <p className={styles.imageNote}>
                {t('office.add_product.image_note', {
                  type: sub === null ? t('office.add_product.image_type_default') : sub.replace(/_/g, ' ').toLowerCase(),
                })}
              </p>
            </div>
          </div>
        ) : null}
        {prices !== null ? <SnapshotLine snapshot={prices.snapshots.get(item.id)} /> : null}
        <fieldset className={styles.fieldset} disabled={!canEdit || busy} data-testid="item-detail-fields">
          <FieldRows
            confidence={item.aiConfidence}
            draft={draft}
            money={money}
            onDraft={edit}
            pickSpecSheet={() => specInput.current?.click()}
            pickTexture={() => textureInput.current?.click()}
            files={{ specSheetUrl: item.specSheetUrl ?? null, problems: fileProblems }}
          />
        </fieldset>
        <input
          ref={specInput}
          type="file"
          accept={SPEC_SHEET_ACCEPT}
          className={styles.fileInput}
          data-testid="item-detail-input-specSheet"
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
          data-testid="item-detail-input-texture"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(e) => {
            const file = e.target.files?.[0] ?? null;
            e.target.value = '';
            if (file !== null) pickedFile('texture', file);
          }}
        />
        {prices !== null ? (
          <RefreshPrices
            state={prices}
            target={{ itemId: item.id, name: item.name, sourceUrl: item.sourceUrl }}
            canEdit={canEdit}
            online={online}
          />
        ) : null}
      </div>
      {canEdit ? (
        <footer className={styles.footer} data-testid="item-detail-footer">
          {failed !== null ? (
            <p className={styles.footerError} data-testid="item-detail-failed" role="alert">
              {t(
                failed === 'save'
                  ? 'office.add_product.save_failed'
                  : failed === 'files'
                    ? 'office.catalog_drawer.detail.files_failed'
                    : 'office.catalog_drawer.detail.delete_failed',
              )}
            </p>
          ) : null}
          {confirming ? (
            <>
              <p className={styles.footerNote} data-testid="item-detail-delete-confirm" role="alert">
                {t('office.catalog_drawer.detail.delete_confirm', { name: item.name })}
              </p>
              <div className={styles.actions}>
                <button
                  type="button"
                  className={styles.add}
                  data-testid="item-detail-delete-cancel"
                  onClick={() => setConfirming(false)}
                >
                  {t('office.catalog_drawer.detail.cancel')}
                </button>
                <button
                  type="button"
                  className={styles.deleteConfirm}
                  data-testid="item-detail-delete-yes"
                  disabled={busy}
                  onClick={() => {
                    setConfirming(false);
                    onDelete();
                  }}
                >
                  {t('office.catalog_drawer.detail.delete')}
                </button>
              </div>
            </>
          ) : (
            <div className={styles.actions}>
              <button
                type="button"
                className={`${styles.add} ${styles.deleteButton}`}
                data-testid="item-detail-delete"
                disabled={busy}
                onClick={() => setConfirming(true)}
              >
                <Icon name="delete" size={18} />
                {t('office.catalog_drawer.detail.delete')}
              </button>
              <button
                type="button"
                className={styles.addPlace}
                data-testid="item-detail-save"
                disabled={!ready}
                onClick={() => {
                  setSaving(true);
                  onSave(draft);
                }}
              >
                {t('office.catalog_drawer.detail.save')}
              </button>
            </div>
          )}
        </footer>
      ) : null}
    </section>
  );
}

export type ItemDetailCardProps = {
  itemId: string;
  canEdit: boolean;
  onClose: () => void;
  // The item as the drawer lists it, after a save or a star.
  onChanged?: (item: DrawerItem) => void;
  // The item was deleted; the card has closed.
  onDeleted?: (id: string) => void;
  // Tests pass a fetch; the app uses the browser's.
  fetchFn?: typeof fetch;
  // EZD-1608: the open project's snapshots and checks; the browser's connection (tests pass it).
  prices?: PriceChecksState | null;
  online?: boolean;
  // EZD-2117: tests pass the Storage upload of a spec sheet; the app uses lib/storage/upload.ts.
  upload?: UploadFn;
};

export function ItemDetailCard({
  itemId,
  canEdit,
  onClose,
  onChanged,
  onDeleted,
  fetchFn,
  prices = null,
  online: onlineProp,
  upload,
}: ItemDetailCardProps) {
  const browserOnline = useOnline();
  const online = onlineProp ?? browserOnline;
  const t = useT();
  const [state, setState] = useState<{ itemId: string; item: ItemDetail } | { itemId: string; failed: true } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<'save' | 'delete' | 'files' | null>(null);
  useEffect(() => {
    let live = true;
    void fetchItemDetail(itemId, fetchFn).then((answer) => {
      if (!live) return;
      setState('item' in answer ? { itemId, item: answer.item } : { itemId, failed: true });
    });
    return () => {
      live = false;
    };
  }, [itemId, fetchFn]);
  const save = useCallback(
    (edit: Parameters<typeof saveItemDetail>[1], files?: ItemFiles) => {
      setBusy(true);
      setFailed(null);
      void saveItemDetail(itemId, edit, fetchFn).then(async (answer) => {
        if (!('item' in answer)) {
          setBusy(false);
          setFailed('save');
          return;
        }
        let item = answer.item;
        let filesFailed = false;
        // EZD-2117: then the chosen files.
        if (files !== undefined && (files.specSheet !== null || files.texture !== null)) {
          const sent = await saveItemFiles(itemId, files, fetchFn, upload);
          if (sent.item !== null) item = sent.item;
          filesFailed = sent.failed.length > 0;
        }
        setBusy(false);
        setState({ itemId, item });
        if (filesFailed) setFailed('files');
        onChanged?.(drawerItemOf(item));
      });
    },
    [itemId, fetchFn, onChanged, upload],
  );
  const remove = useCallback(() => {
    setBusy(true);
    setFailed(null);
    void deleteItem(itemId, fetchFn).then((answer) => {
      setBusy(false);
      if (answer !== true) {
        setFailed('delete');
        return;
      }
      onClose();
      onDeleted?.(itemId);
    });
  }, [itemId, fetchFn, onClose, onDeleted]);
  const current = state !== null && state.itemId === itemId ? state : null;
  if (current === null || 'failed' in current) {
    return (
      <section className={styles.card} data-testid="item-detail-card" aria-label={t('office.catalog_drawer.detail.region')} aria-busy={current === null}>
        <header className={styles.header}>
          <div className={styles.heading} />
          <button
            type="button"
            className={styles.close}
            data-testid="item-detail-close"
            aria-label={t('office.add_product.close')}
            title={t('office.add_product.close')}
            onClick={onClose}
          >
            <Icon name="close" size={20} />
          </button>
        </header>
        {current !== null ? (
          <p className={styles.footerError} data-testid="item-detail-load-failed" role="alert">
            {t('office.catalog.load_failed')}
          </p>
        ) : null}
      </section>
    );
  }
  return (
    <ItemDetailCardView
      key={current.itemId}
      item={current.item}
      canEdit={canEdit}
      onClose={onClose}
      busy={busy}
      failed={failed}
      onStar={(on) => save({ isStandardSpec: on })}
      onSave={(draft) => {
        // Only the fields the user changed (changedEdit); untouched columns are never written back.
        const edit = changedEdit(current.item, draft);
        if (edit !== null) save(edit, { specSheet: draft.specSheet, texture: draft.texture });
      }}
      onDelete={remove}
      prices={prices}
      online={online}
    />
  );
}
