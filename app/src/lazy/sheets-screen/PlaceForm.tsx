'use client';
// EZD-704 (S13 Rail controls Keynote "Places keynote", Text (T) "Places text", Callout "Places a section / elevation /
// detail callout"; vault/build/assumptions/EZD-704.md Settled "Keynote (number + typed text ...)", "Callout (section /
// elevation / detail marker naming any sheet of the set)"): the small form a press on the sheet opens with Text,
// Keynote or Callout, at the press. Place adds the note there; Cancel or Escape closes it. A note takes the characters
// the sheet prints (TEXT_CHARS); a keynote is one line.
import { useEffect, useRef, useState, type ReactElement } from 'react';
import {
  CALLOUT_KINDS,
  KEYNOTE_TEXT_MAX,
  TEXT_MAX_CHARS,
  textCharsOk,
  type CalloutKind,
  type Point,
} from '@ezdraft/geometry';
import { useT } from '../../lib/messages';
import type { MessageKey } from '../../server/messages/catalog';
import type { Sheet } from '../../lib/sheets/sheet-set';
import type { AnnotationInput } from './sheets-screen-store';
import styles from './SheetsScreen.module.css';

export type PlaceRequest = { kind: 'text' | 'keynote' | 'callout'; at: Point; left: number; top: number };

const CALLOUT_KEYS: Record<CalloutKind, MessageKey> = {
  section: 'office.sheets.callout.section',
  elevation: 'office.sheets.callout.elevation',
  detail: 'office.sheets.callout.detail',
};
const TITLE_KEYS: Record<PlaceRequest['kind'], MessageKey> = {
  text: 'office.sheets.place.text',
  keynote: 'office.sheets.place.keynote',
  callout: 'office.sheets.place.callout',
};
// A detail callout points at the details sheet by default (S13 Decision 1: A5.0 Details).
const DETAILS_SHEET = 'A5.0';

/** The typed note as stored, or null when it cannot be placed (empty, too long, a character the sheet cannot print). */
export function noteText(kind: 'text' | 'keynote', typed: string): string | null {
  const text = kind === 'keynote' ? typed.trim() : typed.replace(/\r\n?/g, '\n').replace(/^\n+|\s+$/g, '');
  if (!/[^\s]/.test(text)) return null;
  const max = kind === 'keynote' ? KEYNOTE_TEXT_MAX : TEXT_MAX_CHARS;
  if ([...text].length > max) return null;
  return textCharsOk(text, kind === 'text') ? text : null;
}

export function PlaceForm({
  request,
  sheets,
  sheet,
  onPlace,
  onCancel,
}: {
  request: PlaceRequest;
  sheets: readonly Sheet[];
  sheet: string;
  onPlace: (input: AnnotationInput) => void;
  onCancel: () => void;
}): ReactElement {
  const t = useT();
  const [typed, setTyped] = useState('');
  const [callout, setCallout] = useState<CalloutKind>('detail');
  const defaultTarget = sheets.some((s) => s.number === DETAILS_SHEET) ? DETAILS_SHEET : sheet;
  const [target, setTarget] = useState(defaultTarget);
  const first = useRef<HTMLTextAreaElement & HTMLInputElement & HTMLSelectElement>(null);
  useEffect(() => {
    first.current?.focus();
  }, []);
  const kind = request.kind;
  const text = kind === 'callout' ? null : noteText(kind, typed);
  const bad = kind !== 'callout' && typed.trim() !== '' && text === null;
  const ready = kind === 'callout' ? sheets.some((s) => s.number === target) : text !== null;
  const submit = () => {
    if (!ready) return;
    if (kind === 'callout') onPlace({ kind: 'callout', at: request.at, callout, target });
    else onPlace({ kind, at: request.at, text: text! });
  };
  return (
    <form
      className={styles.placeForm}
      style={{ left: request.left, top: request.top }}
      data-place-form=""
      data-testid="sheet-place-form"
      aria-label={t(TITLE_KEYS[kind])}
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          onCancel();
        }
      }}
    >
      <p className={styles.placeTitle}>{t(TITLE_KEYS[kind])}</p>
      {kind === 'text' ? (
        <textarea
          ref={first}
          rows={3}
          value={typed}
          aria-label={t('office.sheets.place.text_label')}
          data-testid="sheet-place-text"
          onChange={(e) => setTyped(e.target.value)}
        />
      ) : kind === 'keynote' ? (
        <input
          ref={first}
          type="text"
          value={typed}
          maxLength={KEYNOTE_TEXT_MAX}
          aria-label={t('office.sheets.place.keynote_label')}
          data-testid="sheet-place-text"
          onChange={(e) => setTyped(e.target.value)}
        />
      ) : (
        <>
          <label className={styles.viewportField}>
            <span>{t('office.sheets.place.callout_kind')}</span>
            <select
              ref={first}
              value={callout}
              data-testid="sheet-place-callout"
              onChange={(e) => setCallout(e.target.value as CalloutKind)}
            >
              {CALLOUT_KINDS.map((k) => (
                <option key={k} value={k}>
                  {t(CALLOUT_KEYS[k])}
                </option>
              ))}
            </select>
          </label>
          <label className={styles.viewportField}>
            <span>{t('office.sheets.place.callout_target')}</span>
            <select value={target} data-testid="sheet-place-target" onChange={(e) => setTarget(e.target.value)}>
              {sheets.map((s) => (
                <option key={s.number} value={s.number}>
                  {`${s.number} ${s.title}`}
                </option>
              ))}
            </select>
          </label>
        </>
      )}
      {bad ? (
        <p className={styles.placeError} role="alert">
          {t('office.sheets.place.bad_text')}
        </p>
      ) : null}
      <div className={styles.placeActions}>
        <button type="button" className={styles.placeCancel} data-testid="sheet-place-cancel" onClick={onCancel}>
          {t('office.sheets.place.cancel')}
        </button>
        <button type="submit" className={styles.placeOk} data-testid="sheet-place-ok" disabled={!ready}>
          {t('office.sheets.place.ok')}
        </button>
      </div>
    </form>
  );
}
