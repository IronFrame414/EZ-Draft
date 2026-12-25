'use client';
// EZD-3128 (2.5D build spec "Selection types", row Tile or plank: "One tile or plank image, size, layout pattern
// (stack, offset, herringbone, diagonal), grout width and color"; AC-EZD-3128-4; vault/build/assumptions/EZD-3128.md):
// the form that creates or edits a tile or plank selection, opened from a slot of the inspector's Material section as
// the product image form is (EZD-3127). Fields Photo (one tile), Name, Tile width, Tile length, Pattern, Grout width
// and Grout color, each with its own label; a refusal shows beside its field and nothing is sent (tile-plank-form.ts).
// The photo goes up as a product image's does; nothing here decodes or compresses an image. Loaded with the
// inspector's lazy chunk, never in the editor's first load.
// EZD-3130: a Product link field with a Read button (LinkReadField.tsx) closes the form: a finished read fills the
// name, the image and the real size where the page gave them, and Save sends the read's id so the server keeps a
// copy of that image; the link is kept on the selection. Nothing is saved before Save.
import { useEffect, useId, useState, type ReactElement } from 'react';
import { useT } from '../../lib/messages';
import { TEXTURE_ACCEPT } from '../../lib/catalog/catalog';
import {
  TILE_LAYOUT_PATTERNS,
  type SelectionInput,
  type TileLayoutPattern,
} from '../../lib/selections/kinds';
import type { MessageKey } from '../../server/messages/catalog';
import { PHOTO_HEAD_BYTES, type ChosenPhoto } from './product-image-form';
import {
  tilePlankFormErrors,
  tilePlankInputOf,
  type TilePlankFormErrors,
  type TilePlankFormField,
  type TilePlankFormValues,
} from './tile-plank-form';
import type { LinkReader } from './link-read-client';
import { LinkReadFieldView, useLinkRead, type LinkReadStatus } from './LinkReadField';
import styles from './MaterialSection.module.css';

export type TilePlankFormViewProps = {
  mode: 'new' | 'edit';
  values: TilePlankFormValues;
  errors?: TilePlankFormErrors;
  failure?: MessageKey | null;
  busy?: boolean;
  photoUrl?: string | null;
  idBase: string;
  onChange?: (field: keyof TilePlankFormValues, value: string) => void;
  onPhoto?: (file: File | null) => void;
  onSubmit?: () => void;
  onCancel?: () => void;
  /** EZD-3130: the Product link's Read button state; it shows only when `canRead`. */
  linkStatus?: LinkReadStatus;
  canRead?: boolean;
  onRead?: () => void;
};

const TEXT_FIELDS = ['name', 'width', 'length'] as const;
const FIELD_KEY = {
  name: 'name',
  width: 'width',
  length: 'length',
  pattern: 'pattern',
  groutWidth: 'grout_width',
  groutColor: 'grout_color',
} as const;
const PLACEHOLDER: Partial<Record<keyof TilePlankFormValues, string>> = {
  width: '12"',
  length: '24"',
  groutWidth: '1/8"',
};

/** The form's markup for a set of values and errors; no state, so static markup renders it. */
export function TilePlankFormView({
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
}: TilePlankFormViewProps): ReactElement {
  const t = useT();
  const fieldId = (f: TilePlankFormField) => `${idBase}-${f}`;
  const errorId = (f: TilePlankFormField) => `${idBase}-${f}-error`;
  const describe = (f: TilePlankFormField) =>
    errors[f] === undefined
      ? {}
      : { 'aria-invalid': true as const, 'aria-describedby': errorId(f) };
  const errorOf = (f: TilePlankFormField) =>
    errors[f] === undefined ? null : (
      <span
        id={errorId(f)}
        className={styles.error}
        role="alert"
        data-testid={`tile-plank-form-error-${f}`}
      >
        {t(errors[f])}
      </span>
    );
  const label = (f: Exclude<keyof TilePlankFormValues, 'link'>) => (
    <label htmlFor={fieldId(f)} className={styles.label}>
      {t(`office.inspector.selections.tile_plank.field.${FIELD_KEY[f]}` as MessageKey)}
    </label>
  );
  const text = (f: 'name' | 'width' | 'length' | 'groutWidth') => (
    <span key={f} className={styles.field}>
      {label(f)}
      <input
        id={fieldId(f)}
        name={f}
        type="text"
        className={styles.input}
        data-testid={`tile-plank-form-${f}`}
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
      data-testid="tile-plank-form"
      data-mode={mode}
      aria-label={t(
        mode === 'new'
          ? 'office.inspector.selections.tile_plank.new'
          : 'office.inspector.selections.tile_plank.edit',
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
          {t('office.inspector.selections.tile_plank.field.photo')}
        </label>
        {photoUrl === null ? null : (
          // The stored copy through its short signed link; a user photo, not a design asset.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            className={styles.photo}
            src={photoUrl}
            alt={t('office.inspector.selections.tile_plank.photo_alt', { name: values.name })}
            data-testid="tile-plank-form-photo"
          />
        )}
        <input
          id={fieldId('photo')}
          name="photo"
          type="file"
          accept={TEXTURE_ACCEPT}
          className={styles.input}
          data-testid="tile-plank-form-file"
          disabled={busy}
          {...describe('photo')}
          onChange={(e) => onPhoto?.(e.target.files?.[0] ?? null)}
        />
        {errorOf('photo')}
      </span>
      {TEXT_FIELDS.map(text)}
      <span className={styles.field}>
        {label('pattern')}
        <select
          id={fieldId('pattern')}
          name="pattern"
          className={styles.input}
          data-testid="tile-plank-form-pattern"
          value={values.pattern}
          disabled={busy}
          {...describe('pattern')}
          onChange={(e) => onChange?.('pattern', e.target.value)}
        >
          {TILE_LAYOUT_PATTERNS.map((p: TileLayoutPattern) => (
            <option key={p} value={p}>
              {t(`office.inspector.selections.tile_plank.pattern.${p}` as MessageKey)}
            </option>
          ))}
        </select>
        {errorOf('pattern')}
      </span>
      {text('groutWidth')}
      <span className={styles.field}>
        {label('groutColor')}
        <input
          id={fieldId('groutColor')}
          name="groutColor"
          type="color"
          className={styles.input}
          data-testid="tile-plank-form-groutColor"
          value={values.groutColor}
          disabled={busy}
          {...describe('groutColor')}
          onChange={(e) => onChange?.('groutColor', e.target.value)}
        />
        {errorOf('groutColor')}
      </span>
      <LinkReadFieldView
        id={fieldId('link')}
        label={t('office.inspector.selections.link_read.field')}
        value={values.link ?? ''}
        testIdBase="tile-plank-form"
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
          data-testid="tile-plank-form-save"
          disabled={busy}
        >
          {t('office.inspector.selections.tile_plank.save')}
        </button>
        <button
          type="button"
          className={styles.button}
          data-testid="tile-plank-form-cancel"
          disabled={busy}
          onClick={() => onCancel?.()}
        >
          {t('office.inspector.selections.tile_plank.cancel')}
        </button>
      </span>
      {failure === null ? null : (
        <span className={styles.error} role="alert" data-testid="tile-plank-form-failure">
          {t(failure)}
        </span>
      )}
    </form>
  );
}

export type TilePlankFormProps = {
  mode: 'new' | 'edit';
  initial: TilePlankFormValues;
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
export function TilePlankForm({
  mode,
  initial,
  onSave,
  onCancel,
  loadPhoto,
  readLink,
}: TilePlankFormProps): ReactElement {
  const idBase = useId();
  const [values, setValues] = useState<TilePlankFormValues>(initial);
  const [file, setFile] = useState<File | null>(null);
  const [errors, setErrors] = useState<TilePlankFormErrors>({});
  const [failure, setFailure] = useState<MessageKey | null>(null);
  const [busy, setBusy] = useState(false);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const read = useLinkRead(readLink, (fill) => {
    setValues((prev) => ({
      ...prev,
      ...(fill.name === undefined ? {} : { name: fill.name }),
      ...(fill.width === undefined ? {} : { width: fill.width }),
      // The page's height is the tile's long side (vault/build/assumptions/EZD-3130.md).
      ...(fill.height === undefined ? {} : { length: fill.height }),
    }));
    setErrors((prev) => ({ ...prev, name: undefined, width: undefined, length: undefined, photo: undefined }));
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
    <TilePlankFormView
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
          const found = tilePlankFormErrors(values, chosen, readImage !== null ? 'edit' : mode);
          setErrors(found);
          const input = tilePlankInputOf(values);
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
