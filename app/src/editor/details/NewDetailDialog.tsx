'use client';
// EZD-801 (S10 Decision 10 "New detail opens a dialog with five start tiles (Blank, Cut from model, Parts, Underlay,
// Copy saved detail), plus Title and Scale, and a Create button"; S10 Title "Required"; S10 Scale "Set at creation";
// Q-0771 no board: built in the style of the board's inspector). What each start puts in the detail comes with its
// ticket (Cut from model EZD-811, Parts EZD-80x, Underlay, Copy EZD-814); each starts with an empty drawing here.
// EZD-802 (AC-EZD-802-1 "Blank and Parts starts create a detail."; vault/build/assumptions/EZD-802.md Settled rows):
// the tiles are Blank and Parts (NEW_DETAIL_STARTS; the other three are hidden until their tickets ship); Scale offers
// the company's "Detail scales offered" and starts on 1 1/2" = 1'-0" when offered, else the first offered scale.
// EZD-812 (AC-EZD-812-1; S10 Entry points "photo or PDF underlay"; Settled "Underlay file and scale"): the Underlay
// tile adds a "Photo or PDF" file field; Create needs a file. While the file is read and sent the dialog waits; a file
// that cannot be used shows why under the field and the dialog stays open to pick another.
// EZD-811 (Settled "X on the plan both places a callout (S03) and opens the editor (S10)": a section line opens New
// detail "with Cut from model chosen"): the tiles and the first chosen start may be given (detail-cut.ts startsFor).
// EZD-2133 (a11y audit 2026-12-11 A16; AC-EZD-2133-2): the dialog is the shared inline dialog, so Tab stays inside it
// and closing it puts focus back on what opened it.
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import type { DetailScale, DetailStart } from '@ezdraft/geometry';
import { InlineDialog } from '../../a11y/InlineDialog';
import { useT } from '../../lib/messages';
import type { MessageKey } from '../../server/messages/catalog';
import { NEW_DETAIL_STARTS, newDetailScale, scaleKey } from './detail-model';
import { UNDERLAY_ACCEPT, type UnderlayProblem } from './underlay-file';
import styles from './DetailEditor.module.css';

export function NewDetailDialog({
  onCreate,
  onCancel,
  scales,
  starts = NEW_DETAIL_STARTS,
  initialStart = 'blank',
  library = [],
}: {
  /** EZD-814: the company library, for the Copy saved detail tile. */
  library?: readonly { id: string; title: string; scale: string }[];
  /** EZD-811: the start tiles offered, and the one chosen at first. */
  starts?: readonly DetailStart[];
  initialStart?: DetailStart;
  /** The scales the company offers (detail-model.ts offeredScales). */
  scales: readonly DetailScale[];
  /**
   * Makes the detail. EZD-812: with the Underlay start `file` is the picked photo or PDF, and the answer is a promise
   * of why it could not be used (null once it is on its way to the set-scale step).
   */
  onCreate: (o: {
    title: string;
    scale: DetailScale;
    start: DetailStart;
    file: File | null;
    /** EZD-814: the library detail the Copy saved detail start copies; null for every other start. */
    libraryId?: string | null;
  }) => void | Promise<UnderlayProblem | null>;
  onCancel: () => void;
}) {
  const t = useT();
  const titleId = useId();
  const [start, setStart] = useState<DetailStart>(initialStart);
  const [title, setTitle] = useState('');
  const [scale, setScale] = useState<DetailScale>(() => newDetailScale(scales));
  const [error, setError] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<MessageKey | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  const underlay = start === 'underlay';
  const copying = start === 'copy';
  const [libraryId, setLibraryId] = useState('');
  const [pickError, setPickError] = useState(false);
  const pickSaved = (id: string) => {
    setLibraryId(id);
    setPickError(false);
    const row = library.find((l) => l.id === id);
    if (row === undefined) return;
    setTitle(row.title);
    if (error) setError(false);
    const offered = scales.find((s) => s === row.scale);
    if (offered !== undefined) setScale(offered);
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const name = title.trim();
    if (name === '') {
      setError(true);
      input.current?.focus();
      return;
    }
    if (copying && libraryId === '') {
      setPickError(true);
      return;
    }
    if (underlay && file === null) {
      setFileError('office.detail.new.file_required');
      return;
    }
    const answer = onCreate({
      title: name,
      scale,
      start,
      file: underlay ? file : null,
      libraryId: copying ? libraryId : null,
    });
    if (answer === undefined) return;
    setBusy(true);
    setFileError(null);
    void answer.then(
      (problem) => {
        setBusy(false);
        if (problem !== null) setFileError(`office.detail.new.file_problem.${problem}`);
      },
      () => {
        setBusy(false);
        setFileError('office.detail.new.file_problem.upload_failed');
      },
    );
  };
  return (
    <div className={styles.overlay}>
      <InlineDialog
        asChild
        onClose={() => {
          if (!busy) onCancel();
        }}
        aria-labelledby={titleId}
      >
        <form className={styles.dialog} onSubmit={submit} noValidate>
          <h2 id={titleId} className={styles.dialogTitle}>
            {t('office.detail.new.title')}
          </h2>
          <div className={styles.tiles} role="radiogroup" aria-labelledby={titleId}>
            {starts.map((s) => (
              <button
                key={s}
                type="button"
                role="radio"
                aria-checked={start === s}
                className={start === s ? `${styles.tile} ${styles.tileOn}` : styles.tile}
                onClick={() => setStart(s)}
              >
                {t(`office.detail.new.start.${s}` as MessageKey)}
              </button>
            ))}
          </div>
          {copying ? (
            <label className={styles.field}>
              <span className={styles.fieldLabel}>{t('office.detail.new.saved_detail')}</span>
              <select
                className={styles.input}
                value={libraryId}
                aria-invalid={pickError || undefined}
                data-testid="new-detail-saved"
                onChange={(e) => pickSaved(e.target.value)}
              >
                <option value="">
                  {library.length === 0
                    ? t('office.detail.new.saved_none')
                    : t('office.detail.new.saved_pick')}
                </option>
                {library.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.title}
                  </option>
                ))}
              </select>
              {pickError ? (
                <span className={styles.fieldError} role="alert">
                  {t('office.detail.new.saved_required')}
                </span>
              ) : null}
            </label>
          ) : null}
          <label className={styles.field}>
            <span className={styles.fieldLabel}>{t('office.detail.title')}</span>
            <input
              ref={input}
              className={styles.input}
              value={title}
              required
              maxLength={120}
              aria-invalid={error || undefined}
              data-testid="new-detail-title"
              onChange={(e) => {
                setTitle(e.target.value);
                if (error) setError(false);
              }}
            />
            {error ? (
              <span className={styles.fieldError} role="alert">
                {t('office.detail.title_required')}
              </span>
            ) : null}
          </label>
          {underlay ? (
            <label className={styles.field}>
              <span className={styles.fieldLabel}>{t('office.detail.new.file')}</span>
              <input
                type="file"
                className={styles.input}
                accept={UNDERLAY_ACCEPT}
                disabled={busy}
                aria-invalid={fileError !== null || undefined}
                data-testid="new-detail-file"
                onChange={(e) => {
                  setFile(e.target.files?.[0] ?? null);
                  setFileError(null);
                }}
              />
              {fileError !== null ? (
                <span
                  className={styles.fieldError}
                  role="alert"
                  data-testid="new-detail-file-error"
                >
                  {t(fileError)}
                </span>
              ) : null}
            </label>
          ) : null}
          <div className={styles.field}>
            <span className={styles.fieldLabel} id={`${titleId}-scale`}>
              {t('office.detail.scale')}
            </span>
            <div className={styles.segment} role="radiogroup" aria-labelledby={`${titleId}-scale`}>
              {scales.map((s) => (
                <button
                  key={s}
                  type="button"
                  role="radio"
                  aria-checked={scale === s}
                  className={scale === s ? `${styles.segBtn} ${styles.segBtnOn}` : styles.segBtn}
                  onClick={() => setScale(s)}
                >
                  {t(scaleKey(s))}
                </button>
              ))}
            </div>
          </div>
          <div className={styles.dialogFoot}>
            {busy ? (
              <span className={styles.fieldLabel} role="status" data-testid="new-detail-busy">
                {t('office.detail.new.preparing')}
              </span>
            ) : null}
            <button type="button" className={styles.secondary} onClick={onCancel} disabled={busy}>
              {t('common.cancel')}
            </button>
            <button type="submit" className={styles.primary} disabled={busy}>
              {t('office.detail.new.create')}
            </button>
          </div>
        </form>
      </InlineDialog>
    </div>
  );
}
