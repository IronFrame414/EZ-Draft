'use client';
// EZD-3130 (2.5D build spec "Selections and materials > Sources": "Supplier links: the image and size are pulled from
// the product page where the page allows it, else entered by hand"; AC-EZD-3130-1, -2; vault/build/assumptions/
// EZD-3130.md): the Product link field with its Read button, shared by the product image, tile or plank and stone or
// slab forms. Read checks the link (link-read-fill.ts), starts the read (link-read-client.ts) and, when it finishes,
// hands the form only the values the page gave; the form keeps them in its own fields, so every one stays editable,
// and nothing is saved until the form is saved. A read that fails, or a page that cannot be read, shows a message
// under the field and leaves every field for the user to type. Without a reader (no Edit model, or a test that
// passes none) the field is a plain link box.
import { useRef, useState, type ReactElement, type ReactNode } from 'react';
import { useT } from '../../lib/messages';
import type { MessageKey } from '../../server/messages/catalog';
import type { LinkReader } from './link-read-client';
import { readFillText, readLinkError, type ReadFillText } from './link-read-fill';
import styles from './MaterialSection.module.css';

/** The kept outcome of the last finished read: its id (sent on Save) and its image link, when it found one. */
export type ReadResult = { readId: string; imageUrl: string | null };

export type LinkReadStatus =
  | { kind: 'idle' }
  | { kind: 'reading' }
  | { kind: 'done' }
  | { kind: 'failed'; message: MessageKey };

export type LinkReadFieldProps = {
  id: string;
  label: string;
  value: string;
  testIdBase: string;
  disabled: boolean;
  status: LinkReadStatus;
  canRead: boolean;
  describe: { 'aria-invalid'?: true; 'aria-describedby'?: string };
  error: ReactNode;
  onChange: (value: string) => void;
  onRead: () => void;
};

/** The field's markup; no state, so static markup renders it. */
export function LinkReadFieldView({
  id,
  label,
  value,
  testIdBase,
  disabled,
  status,
  canRead,
  describe,
  error,
  onChange,
  onRead,
}: LinkReadFieldProps): ReactElement {
  const t = useT();
  const reading = status.kind === 'reading';
  return (
    <span className={styles.field}>
      <label htmlFor={id} className={styles.label}>
        {label}
      </label>
      <span className={styles.controls}>
        <input
          id={id}
          name="link"
          type="url"
          className={styles.input}
          data-testid={`${testIdBase}-link`}
          value={value}
          disabled={disabled}
          placeholder="https://"
          autoComplete="off"
          {...describe}
          onChange={(e) => onChange(e.target.value)}
        />
        {canRead ? (
          <button
            type="button"
            className={styles.button}
            data-testid={`${testIdBase}-read`}
            disabled={disabled || reading}
            onClick={() => onRead()}
          >
            {t('office.inspector.selections.link_read.read')}
          </button>
        ) : null}
      </span>
      {error}
      {status.kind === 'reading' ? (
        <span className={styles.note} role="status" data-testid={`${testIdBase}-read-status`}>
          {t('office.inspector.selections.link_read.reading')}
        </span>
      ) : null}
      {status.kind === 'done' ? (
        <span className={styles.note} role="status" data-testid={`${testIdBase}-read-status`}>
          {t('office.inspector.selections.link_read.done')}
        </span>
      ) : null}
      {status.kind === 'failed' ? (
        <span className={styles.error} role="alert" data-testid={`${testIdBase}-read-failure`}>
          {t(status.message)}
        </span>
      ) : null}
    </span>
  );
}

/**
 * A form's Read state. `run(link)` checks and reads the link; `onFill` receives only the values the page gave. The
 * kept result (read id and image link) is dropped when another read starts.
 */
export function useLinkRead(
  readLink: LinkReader | undefined,
  onFill: (text: ReadFillText) => void,
): { status: LinkReadStatus; result: ReadResult | null; run: (link: string) => void } {
  const [status, setStatus] = useState<LinkReadStatus>({ kind: 'idle' });
  const [result, setResult] = useState<ReadResult | null>(null);
  const turn = useRef(0);
  const run = (link: string) => {
    if (readLink === undefined) return;
    const refused = readLinkError(link);
    if (refused !== null) {
      setStatus({ kind: 'failed', message: refused });
      return;
    }
    const mine = ++turn.current;
    setResult(null);
    setStatus({ kind: 'reading' });
    void readLink(link.trim()).then(
      (answer) => {
        if (mine !== turn.current) return;
        if (answer.status === 'done') {
          setResult({ readId: answer.read.readId, imageUrl: answer.read.imageUrl });
          onFill(readFillText(answer.read));
          setStatus({ kind: 'done' });
        } else
          setStatus({
            kind: 'failed',
            message:
              answer.reason === 'invalid_url'
                ? 'office.inspector.selections.product_image.error.link'
                : answer.reason === 'denied'
                  ? 'error.not_authorized'
                  : 'office.inspector.selections.link_read.failed',
          });
      },
      () => {
        if (mine === turn.current)
          setStatus({ kind: 'failed', message: 'office.inspector.selections.link_read.failed' });
      },
    );
  };
  return { status, result, run };
}
