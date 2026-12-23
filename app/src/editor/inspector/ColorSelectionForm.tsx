'use client';
// EZD-3126 (2.5D build spec "Selection types", row Color; AC-EZD-3126-1..3; vault/build/assumptions/EZD-3126.md): the
// form that creates or edits a color selection, opened from a slot of the inspector's Material section (EZD-3125).
// Fields Name, Brand, Code, Hex value and Sheen, each with its own label; a refusal shows beside its field and
// nothing is sent (color-form.ts). A plain <form>: Tab moves through the fields and buttons, Enter saves, Cancel
// (or Escape) closes it. Loaded with the inspector's lazy chunk, never in the editor's first load.
import { useId, useState, type ReactElement } from 'react';
import { useT } from '../../lib/messages';
import { COLOR_SHEENS } from '../../lib/selections/kinds';
import type { MessageKey } from '../../server/messages/catalog';
import {
  colorFormErrors,
  colorInputOf,
  swatchHex,
  type ColorFormErrors,
  type ColorFormField,
  type ColorFormValues,
} from './color-form';
import type { SelectionInput } from '../../lib/selections/kinds';
import styles from './MaterialSection.module.css';

export type ColorSelectionFormViewProps = {
  mode: 'new' | 'edit';
  values: ColorFormValues;
  errors?: ColorFormErrors;
  /** A refusal from the server, under the buttons. */
  failure?: MessageKey | null;
  busy?: boolean;
  /** The ids prefix, so two forms never share a label target. */
  idBase: string;
  onChange?: (field: ColorFormField, value: string) => void;
  onSubmit?: () => void;
  onCancel?: () => void;
};

const TEXT_FIELDS = ['name', 'brand', 'code', 'hex'] as const;

/** The form's markup for a set of values and errors; no state, so static markup renders it. */
export function ColorSelectionFormView({
  mode,
  values,
  errors = {},
  failure = null,
  busy = false,
  idBase,
  onChange,
  onSubmit,
  onCancel,
}: ColorSelectionFormViewProps): ReactElement {
  const t = useT();
  const fieldId = (f: ColorFormField) => `${idBase}-${f}`;
  const errorId = (f: ColorFormField) => `${idBase}-${f}-error`;
  const describe = (f: ColorFormField) =>
    errors[f] === undefined
      ? {}
      : { 'aria-invalid': true as const, 'aria-describedby': errorId(f) };
  const errorOf = (f: ColorFormField) =>
    errors[f] === undefined ? null : (
      <span id={errorId(f)} className={styles.error} role="alert" data-testid={`color-form-error-${f}`}>
        {t(errors[f])}
      </span>
    );
  return (
    <form
      className={styles.form}
      data-testid="color-form"
      data-mode={mode}
      aria-label={t(mode === 'new' ? 'office.inspector.selections.color.new' : 'office.inspector.selections.color.edit')}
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
      {TEXT_FIELDS.map((f) => (
        <span key={f} className={styles.field}>
          <label htmlFor={fieldId(f)} className={styles.label}>
            {t(`office.inspector.selections.color.field.${f}` as MessageKey)}
          </label>
          <input
            id={fieldId(f)}
            name={f}
            type="text"
            className={styles.input}
            data-testid={`color-form-${f}`}
            value={values[f]}
            disabled={busy}
            {...(f === 'hex' ? { placeholder: '#RRGGBB', spellCheck: false, autoComplete: 'off' } : {})}
            {...describe(f)}
            onChange={(e) => onChange?.(f, e.target.value)}
          />
          {errorOf(f)}
        </span>
      ))}
      <span className={styles.field}>
        <label htmlFor={fieldId('sheen')} className={styles.label}>
          {t('office.inspector.selections.color.field.sheen')}
        </label>
        <select
          id={fieldId('sheen')}
          name="sheen"
          className={styles.picker}
          data-testid="color-form-sheen"
          value={values.sheen}
          disabled={busy}
          {...describe('sheen')}
          onChange={(e) => onChange?.('sheen', e.target.value)}
        >
          <option value="">{t('office.inspector.selections.color.sheen.none')}</option>
          {COLOR_SHEENS.map((s) => (
            <option key={s} value={s}>
              {t(`office.inspector.selections.color.sheen.${s}` as MessageKey)}
            </option>
          ))}
        </select>
        {errorOf('sheen')}
      </span>
      <span className={styles.controls}>
        <button type="submit" className={styles.button} data-testid="color-form-save" disabled={busy}>
          {t('office.inspector.selections.color.save')}
        </button>
        <button
          type="button"
          className={styles.button}
          data-testid="color-form-cancel"
          disabled={busy}
          onClick={() => onCancel?.()}
        >
          {t('office.inspector.selections.color.cancel')}
        </button>
      </span>
      {failure === null ? null : (
        <span className={styles.error} role="alert" data-testid="color-form-failure">
          {t(failure)}
        </span>
      )}
    </form>
  );
}

export type ColorSelectionFormProps = {
  mode: 'new' | 'edit';
  initial: ColorFormValues;
  /** Sends the checked record; answers the server's refusal, or null when it saved. */
  onSave: (input: SelectionInput) => Promise<MessageKey | null>;
  onCancel: () => void;
};

/** The form with its own values: the check runs on Save, and nothing is sent while a field is refused. */
export function ColorSelectionForm({ mode, initial, onSave, onCancel }: ColorSelectionFormProps): ReactElement {
  const idBase = useId();
  const [values, setValues] = useState<ColorFormValues>(initial);
  const [errors, setErrors] = useState<ColorFormErrors>({});
  const [failure, setFailure] = useState<MessageKey | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <ColorSelectionFormView
      mode={mode}
      values={values}
      errors={errors}
      failure={failure}
      busy={busy}
      idBase={idBase}
      onChange={(f, v) => {
        setValues((prev) => ({ ...prev, [f]: v }));
        if (errors[f] !== undefined) setErrors((prev) => ({ ...prev, [f]: undefined }));
      }}
      onCancel={onCancel}
      onSubmit={() => {
        const found = colorFormErrors(values);
        setErrors(found);
        setFailure(null);
        const input = colorInputOf(values);
        if (input === null) return;
        setBusy(true);
        void onSave(input).then((refused) => {
          setBusy(false);
          setFailure(refused);
        });
      }}
    />
  );
}

/** The flat square of a color selection's hex, with a text alternative naming the color; none for other kinds. */
export function ColorSwatch({
  selection,
}: {
  selection: Parameters<typeof swatchHex>[0];
}): ReactElement | null {
  const t = useT();
  const hex = swatchHex(selection);
  if (hex === null || selection === null) return null;
  return (
    <span
      className={styles.swatch}
      role="img"
      aria-label={t('office.inspector.selections.color.swatch', { name: selection.name, hex })}
      data-testid="inspector-material-swatch"
      data-hex={hex}
      // The stored color itself: a value of the row, not a design color (tokens cover the rest, C10).
      style={{ backgroundColor: hex }}
    />
  );
}
