'use client';
// EZD-3127 (2.5D build spec "Selection types", row Product image; "Sources": "Uploaded photos, with real size
// entered"; AC-EZD-3127-1, -2; vault/build/assumptions/EZD-3127.md): the form that creates or edits a product image
// selection, opened from a slot of the inspector's Material section (EZD-3125), as the color form (EZD-3126). Fields
// Photo, Product name, Real width, Real height and Link, each with its own label; a refusal shows beside its field and
// nothing is sent (product-image-form.ts). Editing shows the stored photo through its short signed link. Choosing a
// photo reads only its first bytes for the type check; nothing here decodes or compresses an image (the server
// makes the stored copy). Loaded with the inspector's lazy chunk, never in the editor's first load.
// EZD-3130: the Link field has a Read button (LinkReadField.tsx): a finished read fills the product name, the image and
// the real width and height where the page gave them; the read's image stands in for the photo until one is chosen,
// and Save sends the read's id so the server keeps a copy of that image. Nothing is saved before Save.
import { useEffect, useId, useState, type ReactElement } from 'react';
import { useT } from '../../lib/messages';
import { TEXTURE_ACCEPT } from '../../lib/catalog/catalog';
import type { SelectionInput } from '../../lib/selections/kinds';
import type { MessageKey } from '../../server/messages/catalog';
import {
  PHOTO_HEAD_BYTES,
  productImageFormErrors,
  productImageInputOf,
  type ChosenPhoto,
  type ProductImageFormErrors,
  type ProductImageFormField,
  type ProductImageFormValues,
} from './product-image-form';
import type { LinkReader } from './link-read-client';
import { LinkReadFieldView, useLinkRead, type LinkReadStatus } from './LinkReadField';
import styles from './MaterialSection.module.css';

export type ProductImageFormViewProps = {
  mode: 'new' | 'edit';
  values: ProductImageFormValues;
  errors?: ProductImageFormErrors;
  failure?: MessageKey | null;
  busy?: boolean;
  /** The stored photo's signed link while editing, when it has been read. */
  photoUrl?: string | null;
  idBase: string;
  onChange?: (field: keyof ProductImageFormValues, value: string) => void;
  onPhoto?: (file: File | null) => void;
  onSubmit?: () => void;
  onCancel?: () => void;
  /** EZD-3130: the Read button's state; it shows only when `canRead`. */
  linkStatus?: LinkReadStatus;
  canRead?: boolean;
  onRead?: () => void;
};

// EZD-3130: the Link field is LinkReadFieldView, after these.
const TEXT_FIELDS = ['productName', 'width', 'height'] as const;
const FIELD_KEY = {
  productName: 'product_name',
  width: 'width',
  height: 'height',
  link: 'link',
} as const;
const PLACEHOLDER: Partial<Record<(typeof TEXT_FIELDS)[number], string>> = {
  width: `2' 0"`,
  height: `2' 0"`,
};

/** The form's markup for a set of values and errors; no state, so static markup renders it. */
export function ProductImageFormView({
  mode,
  values,
  errors = {},
  failure = null,
  busy = false,
  photoUrl = null,
  idBase,
  onChange,
  onPhoto,
  onSubmit,
  onCancel,
  linkStatus = { kind: 'idle' },
  canRead = false,
  onRead,
}: ProductImageFormViewProps): ReactElement {
  const t = useT();
  const fieldId = (f: ProductImageFormField) => `${idBase}-${f}`;
  const errorId = (f: ProductImageFormField) => `${idBase}-${f}-error`;
  const describe = (f: ProductImageFormField) =>
    errors[f] === undefined ? {} : { 'aria-invalid': true as const, 'aria-describedby': errorId(f) };
  const errorOf = (f: ProductImageFormField) =>
    errors[f] === undefined ? null : (
      <span id={errorId(f)} className={styles.error} role="alert" data-testid={`product-image-form-error-${f}`}>
        {t(errors[f])}
      </span>
    );
  return (
    <form
      className={styles.form}
      data-testid="product-image-form"
      data-mode={mode}
      aria-label={t(
        mode === 'new'
          ? 'office.inspector.selections.product_image.new'
          : 'office.inspector.selections.product_image.edit',
      )}
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit?.();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          onCancel?.();
        }
      }}
    >
      <span className={styles.field}>
        <label htmlFor={fieldId('photo')} className={styles.label}>
          {t('office.inspector.selections.product_image.field.photo')}
        </label>
        {photoUrl === null ? null : (
          // The stored copy through its short signed link; a user photo, not a design asset.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            className={styles.photo}
            src={photoUrl}
            alt={t('office.inspector.selections.product_image.photo_alt', { name: values.productName })}
            data-testid="product-image-form-photo"
          />
        )}
        <input
          id={fieldId('photo')}
          name="photo"
          type="file"
          accept={TEXTURE_ACCEPT}
          className={styles.input}
          data-testid="product-image-form-file"
          disabled={busy}
          {...describe('photo')}
          onChange={(e) => onPhoto?.(e.target.files?.[0] ?? null)}
        />
        {errorOf('photo')}
      </span>
      {TEXT_FIELDS.map((f) => (
        <span key={f} className={styles.field}>
          <label htmlFor={fieldId(f)} className={styles.label}>
            {t(`office.inspector.selections.product_image.field.${FIELD_KEY[f]}` as MessageKey)}
          </label>
          <input
            id={fieldId(f)}
            name={f}
            type="text"
            className={styles.input}
            data-testid={`product-image-form-${f}`}
            value={values[f]}
            disabled={busy}
            placeholder={PLACEHOLDER[f]}
            autoComplete="off"
            {...describe(f)}
            onChange={(e) => onChange?.(f, e.target.value)}
          />
          {errorOf(f)}
        </span>
      ))}
      <LinkReadFieldView
        id={fieldId('link')}
        label={t('office.inspector.selections.product_image.field.link')}
        value={values.link}
        testIdBase="product-image-form"
        disabled={busy}
        status={linkStatus}
        canRead={canRead}
        describe={describe('link')}
        error={errorOf('link')}
        onChange={(v) => onChange?.('link', v)}
        onRead={() => onRead?.()}
      />
      <span className={styles.controls}>
        <button type="submit" className={styles.button} data-testid="product-image-form-save" disabled={busy}>
          {t('office.inspector.selections.product_image.save')}
        </button>
        <button
          type="button"
          className={styles.button}
          data-testid="product-image-form-cancel"
          disabled={busy}
          onClick={() => onCancel?.()}
        >
          {t('office.inspector.selections.product_image.cancel')}
        </button>
      </span>
      {failure === null ? null : (
        <span className={styles.error} role="alert" data-testid="product-image-form-failure">
          {t(failure)}
        </span>
      )}
    </form>
  );
}

export type ProductImageFormProps = {
  mode: 'new' | 'edit';
  initial: ProductImageFormValues;
  /**
   * Sends the checked record and photo (null keeps the stored one, or EZD-3130 the read's image when `readId` names a
   * read that found one); answers the refusal, or null when it saved.
   */
  onSave: (input: SelectionInput, file: File | null, readId: string | null) => Promise<MessageKey | null>;
  onCancel: () => void;
  /** Editing: reads the stored photo's signed link. */
  loadPhoto?: () => Promise<string | null>;
  /** EZD-3130: reads the Link's product page; absent, the field has no Read button. */
  readLink?: LinkReader;
};

async function headOf(file: File): Promise<Uint8Array> {
  return new Uint8Array(await file.slice(0, PHOTO_HEAD_BYTES).arrayBuffer());
}

/** The form with its own values: the check runs on Save, and nothing is sent while a field is refused. */
export function ProductImageForm({
  mode,
  initial,
  onSave,
  onCancel,
  loadPhoto,
  readLink,
}: ProductImageFormProps): ReactElement {
  const idBase = useId();
  const [values, setValues] = useState<ProductImageFormValues>(initial);
  const [file, setFile] = useState<File | null>(null);
  const [errors, setErrors] = useState<ProductImageFormErrors>({});
  const [failure, setFailure] = useState<MessageKey | null>(null);
  const [busy, setBusy] = useState(false);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const read = useLinkRead(readLink, (fill) => {
    setValues((prev) => ({
      ...prev,
      ...(fill.name === undefined ? {} : { productName: fill.name }),
      ...(fill.width === undefined ? {} : { width: fill.width }),
      ...(fill.height === undefined ? {} : { height: fill.height }),
    }));
    setErrors((prev) => ({ ...prev, productName: undefined, width: undefined, height: undefined, photo: undefined }));
  });
  const readImage = read.result?.imageUrl ?? null;
  // The stored photo's link is read once when the edit form opens (the form is remade for another selection).
  const [load] = useState(() => (mode === 'edit' ? loadPhoto : undefined));
  useEffect(() => {
    if (load === undefined) return;
    let live = true;
    void load().then((url) => {
      if (live) setPhotoUrl(url);
    });
    return () => {
      live = false;
    };
  }, [load]);
  return (
    <ProductImageFormView
      mode={mode}
      values={values}
      errors={errors}
      failure={failure}
      busy={busy}
      photoUrl={file === null ? (readImage ?? photoUrl) : null}
      linkStatus={read.status}
      canRead={readLink !== undefined}
      onRead={() => read.run(values.link)}
      idBase={idBase}
      onChange={(f, v) => {
        setValues((prev) => ({ ...prev, [f]: v }));
        if (errors[f] !== undefined) setErrors((prev) => ({ ...prev, [f]: undefined }));
      }}
      onPhoto={(chosen) => {
        setFile(chosen);
        if (errors.photo !== undefined) setErrors((prev) => ({ ...prev, photo: undefined }));
      }}
      onCancel={onCancel}
      onSubmit={() => {
        if (busy) return;
        setBusy(true);
        setFailure(null);
        // Only the photo's first bytes are read, for its type; the server checks it again.
        void (file === null ? Promise.resolve(null) : headOf(file)).then(async (head) => {
          const chosen: ChosenPhoto | null = file === null || head === null ? null : { size: file.size, head };
          // EZD-3130: a read's image stands in for the photo a new product image needs.
          const found = productImageFormErrors(values, chosen, readImage !== null ? 'edit' : mode);
          setErrors(found);
          const input = productImageInputOf(values);
          if (input === null || Object.keys(found).length > 0) {
            setBusy(false);
            return;
          }
          const refused = await onSave(input, file, file === null && readImage !== null ? (read.result?.readId ?? null) : null);
          setBusy(false);
          setFailure(refused);
        });
      }}
    />
  );
}
