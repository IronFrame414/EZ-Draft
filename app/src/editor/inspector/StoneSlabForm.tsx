'use client';
// EZD-3129 (2.5D build spec "Selection types", row Stone or slab: "Slab image, real size, vein direction";
// vault/build/assumptions/EZD-3129.md): the form that creates or edits a stone or slab selection, opened from a slot of
// the inspector's Material section as the tile or plank form is (EZD-3128). Fields Slab photo, Name, Real width, Real
// height and Vein direction, each with its own label; a refusal shows beside its field and nothing is sent
// (stone-slab-form.ts). The photo goes up as a product image's does; nothing here decodes or compresses an image.
// Loaded with the inspector's lazy chunk, never in the editor's first load.
// EZD-3130: a Product link field with a Read button (LinkReadField.tsx) closes the form: a finished read fills the
// name, the image and the real size where the page gave them, and Save sends the read's id so the server keeps a
// copy of that image; the link is kept on the selection. Nothing is saved before Save.
import { useEffect, useId, useState, type ReactElement } from 'react';
import { useT } from '../../lib/messages';
import { TEXTURE_ACCEPT } from '../../lib/catalog/catalog';
import { VEIN_DIRECTIONS, type SelectionInput, type VeinDirection } from '../../lib/selections/kinds';
import type { MessageKey } from '../../server/messages/catalog';
import { PHOTO_HEAD_BYTES, type ChosenPhoto } from './product-image-form';
import {
  stoneSlabFormErrors,
  stoneSlabInputOf,
  type StoneSlabFormErrors,
  type StoneSlabFormField,
  type StoneSlabFormValues,
} from './stone-slab-form';
import type { LinkReader } from './link-read-client';
import { LinkReadFieldView, useLinkRead, type LinkReadStatus } from './LinkReadField';
import styles from './MaterialSection.module.css';

export type StoneSlabFormViewProps = {
  mode: 'new' | 'edit';
  values: StoneSlabFormValues;
  errors?: StoneSlabFormErrors;
  failure?: MessageKey | null;
  busy?: boolean;
  photoUrl?: string | null;
  idBase: string;
  onChange?: (field: keyof StoneSlabFormValues, value: string) => void;
  onPhoto?: (file: File | null) => void;
  onSubmit?: () => void;
  onCancel?: () => void;
  /** EZD-3130: the Product link's Read button state; it shows only when `canRead`. */
  linkStatus?: LinkReadStatus;
  canRead?: boolean;
  onRead?: () => void;
};

const TEXT_FIELDS = ['name', 'width', 'height'] as const;
const FIELD_KEY = { name: 'name', width: 'width', height: 'height', vein: 'vein' } as const;
const PLACEHOLDER: Partial<Record<keyof StoneSlabFormValues, string>> = {
  width: `10' 6"`,
  height: `5' 3"`,
};

/** The form's markup for a set of values and errors; no state, so static markup renders it. */
export function StoneSlabFormView({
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
}: StoneSlabFormViewProps): ReactElement {
  const t = useT();
  const fieldId = (f: StoneSlabFormField) => `${idBase}-${f}`;
  const errorId = (f: StoneSlabFormField) => `${idBase}-${f}-error`;
  const describe = (f: StoneSlabFormField) =>
    errors[f] === undefined
      ? {}
      : { 'aria-invalid': true as const, 'aria-describedby': errorId(f) };
  const errorOf = (f: StoneSlabFormField) =>
    errors[f] === undefined ? null : (
      <span
        id={errorId(f)}
        className={styles.error}
        role="alert"
        data-testid={`stone-slab-form-error-${f}`}
      >
        {t(errors[f])}
      </span>
    );
  const label = (f: Exclude<keyof StoneSlabFormValues, 'link'>) => (
    <label htmlFor={fieldId(f)} className={styles.label}>
      {t(`office.inspector.selections.stone_slab.field.${FIELD_KEY[f]}` as MessageKey)}
    </label>
  );
  const text = (f: 'name' | 'width' | 'height') => (
    <span key={f} className={styles.field}>
      {label(f)}
      <input
        id={fieldId(f)}
        name={f}
        type="text"
        className={styles.input}
        data-testid={`stone-slab-form-${f}`}
        value={values[f]}
        disabled={busy}
        placeholder={PLACEHOLDER[f]}
        autoComplete="off"
        {...describe(f)}
        onChange={(e) => onChange?.(f, e.target.value)}
      />
      {errorOf(f)}
    </span>
  );
  return (
    <form
      className={styles.form}
      data-testid="stone-slab-form"
      data-mode={mode}
      aria-label={t(
        mode === 'new'
          ? 'office.inspector.selections.stone_slab.new'
          : 'office.inspector.selections.stone_slab.edit',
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
          {t('office.inspector.selections.stone_slab.field.photo')}
        </label>
        {photoUrl === null ? null : (
          // The stored copy through its short signed link; a user photo, not a design asset.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            className={styles.photo}
            src={photoUrl}
            alt={t('office.inspector.selections.stone_slab.photo_alt', { name: values.name })}
            data-testid="stone-slab-form-photo"
          />
        )}
        <input
          id={fieldId('photo')}
          name="photo"
          type="file"
          accept={TEXTURE_ACCEPT}
          className={styles.input}
          data-testid="stone-slab-form-file"
          disabled={busy}
          {...describe('photo')}
          onChange={(e) => onPhoto?.(e.target.files?.[0] ?? null)}
        />
        {errorOf('photo')}
      </span>
      {TEXT_FIELDS.map(text)}
      <span className={styles.field}>
        {label('vein')}
        <select
          id={fieldId('vein')}
          name="vein"
          className={styles.input}
          data-testid="stone-slab-form-vein"
          value={values.vein}
          disabled={busy}
          {...describe('vein')}
          onChange={(e) => onChange?.('vein', e.target.value)}
        >
          {VEIN_DIRECTIONS.map((v: VeinDirection) => (
            <option key={v} value={v}>
              {t(`office.inspector.selections.stone_slab.vein.${v}` as MessageKey)}
            </option>
          ))}
        </select>
        {errorOf('vein')}
      </span>
      <LinkReadFieldView
        id={fieldId('link')}
        label={t('office.inspector.selections.link_read.field')}
        value={values.link ?? ''}
        testIdBase="stone-slab-form"
        disabled={busy}
        status={linkStatus}
        canRead={canRead}
        describe={describe('link')}
        error={errorOf('link')}
        onChange={(v) => onChange?.('link', v)}
        onRead={() => onRead?.()}
      />
      <span className={styles.controls}>
        <button
          type="submit"
          className={styles.button}
          data-testid="stone-slab-form-save"
          disabled={busy}
        >
          {t('office.inspector.selections.stone_slab.save')}
        </button>
        <button
          type="button"
          className={styles.button}
          data-testid="stone-slab-form-cancel"
          disabled={busy}
          onClick={() => onCancel?.()}
        >
          {t('office.inspector.selections.stone_slab.cancel')}
        </button>
      </span>
      {failure === null ? null : (
        <span className={styles.error} role="alert" data-testid="stone-slab-form-failure">
          {t(failure)}
        </span>
      )}
    </form>
  );
}

export type StoneSlabFormProps = {
  mode: 'new' | 'edit';
  initial: StoneSlabFormValues;
  /**
   * Sends the checked record and photo (null keeps the stored one, or EZD-3130 the read's image when `readId` names a
   * read that found one); answers the refusal, or null when it saved.
   */
  onSave: (input: SelectionInput, file: File | null, readId: string | null) => Promise<MessageKey | null>;
  onCancel: () => void;
  loadPhoto?: () => Promise<string | null>;
  /** EZD-3130: reads the Product link's page; absent, the field has no Read button. */
  readLink?: LinkReader;
};

async function headOf(file: File): Promise<Uint8Array> {
  return new Uint8Array(await file.slice(0, PHOTO_HEAD_BYTES).arrayBuffer());
}

/** The form with its own values: the check runs on Save, and nothing is sent while a field is refused. */
export function StoneSlabForm({
  mode,
  initial,
  onSave,
  onCancel,
  loadPhoto,
  readLink,
}: StoneSlabFormProps): ReactElement {
  const idBase = useId();
  const [values, setValues] = useState<StoneSlabFormValues>(initial);
  const [file, setFile] = useState<File | null>(null);
  const [errors, setErrors] = useState<StoneSlabFormErrors>({});
  const [failure, setFailure] = useState<MessageKey | null>(null);
  const [busy, setBusy] = useState(false);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const read = useLinkRead(readLink, (fill) => {
    setValues((prev) => ({
      ...prev,
      ...(fill.name === undefined ? {} : { name: fill.name }),
      ...(fill.width === undefined ? {} : { width: fill.width }),
      ...(fill.height === undefined ? {} : { height: fill.height }),
    }));
    setErrors((prev) => ({ ...prev, name: undefined, width: undefined, height: undefined, photo: undefined }));
  });
  const readImage = read.result?.imageUrl ?? null;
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
    <StoneSlabFormView
      mode={mode}
      values={values}
      errors={errors}
      failure={failure}
      busy={busy}
      photoUrl={file === null ? (readImage ?? photoUrl) : null}
      linkStatus={read.status}
      canRead={readLink !== undefined}
      onRead={() => read.run(values.link ?? '')}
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
        void (file === null ? Promise.resolve(null) : headOf(file)).then(async (head) => {
          const chosen: ChosenPhoto | null =
            file === null || head === null ? null : { size: file.size, head };
          // EZD-3130: a read's image stands in for the photo a new selection needs.
          const found = stoneSlabFormErrors(values, chosen, readImage !== null ? 'edit' : mode);
          setErrors(found);
          const input = stoneSlabInputOf(values);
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
