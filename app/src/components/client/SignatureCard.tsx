'use client';
// EZD-1210 (S18 Signature card: "Verify email input + Verify", "Printed name input", "Signature pad", "Clear", "Open
// items note"; States "Not verified: signature pad locked"; R24 #32, #34; board S18Client; AC-EZD-1210-1;
// vault/build/assumptions/EZD-1210.md Settled rows): the card the client signs on. The client types the email on
// their customer profile and presses Verify; only a match from the server unlocks the pad (a wrong email shows the
// spec text and the pad stays locked). After a match the card shows "Verified: j••••@domain". The pad is a canvas
// drawn with pointer events (finger or stylus), with Clear. The caption under it reads "{name} · {date} · approving
// Version N". The open-items note lists the offers still without a choice. Approve is EZD-1211: the verify answer
// only unlocks the page, and Approve sends the email again for the server to check.
// EZD-1211: `signaturePng` draws the strokes once more on a canvas of the pad's size and gives the PNG Approve sends.
// EZD-734 (Q-0782 "1 signature"; assumptions EZD-734 Settled "One signature or two"): when the send's shared sheets
// include the tile layout sheet (A7.0, or A7.1 ... for further floors), the one signature also signs off the tile layout,
// and the card says so under the pad: "Includes the tile layout (sheet A7.0)."
import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore, type PointerEvent } from 'react';
import { Icon } from '../icon/Icon';
import { useT } from '../../lib/messages';
import { isTileSheet } from '../../lib/sheets/tile-signoff';
import { openItems, signatureCaption, type ClientPageView } from './client-page-model';
import styles from './SignatureCard.module.css';

export type Point = { x: number; y: number };

export type Verify =
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'verified'; maskedEmail: string; name: string }
  | { kind: 'error'; key: 'error.client_email_mismatch' | 'error.client_verify_throttled' | 'client.verify_failed' };

const noSubscribe = () => () => {};

function useHydrated(): boolean {
  return useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false,
  );
}

export async function postVerify(token: string, email: string): Promise<Verify> {
  try {
    const res = await fetch(`/api/c/${encodeURIComponent(token)}/verify-email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email }),
      cache: 'no-store',
      credentials: 'omit',
    });
    const body = (await res.json()) as {
      verified?: { maskedEmail?: unknown; name?: unknown };
      error?: { code?: string };
    } | null;
    if (res.status === 200 && typeof body?.verified?.maskedEmail === 'string') {
      return {
        kind: 'verified',
        maskedEmail: body.verified.maskedEmail,
        name: typeof body.verified.name === 'string' ? body.verified.name : '',
      };
    }
    if (body?.error?.code === 'client_email_mismatch') return { kind: 'error', key: 'error.client_email_mismatch' };
    if (body?.error?.code === 'client_verify_throttled') return { kind: 'error', key: 'error.client_verify_throttled' };
  } catch {
    // Offline or a failed read: the generic line below.
  }
  return { kind: 'error', key: 'client.verify_failed' };
}

/**
 * The card's state, held by the page so it survives opening a choice step (the step replaces the page) and so the
 * Approve footer (EZD-1211) can read the printed name, the strokes and the email to send again.
 */
export type SignatureState = {
  email: string;
  setEmail: (v: string) => void;
  verify: Verify;
  setVerify: (v: Verify) => void;
  printedName: string;
  setPrintedName: (v: string) => void;
  strokes: Point[][];
  setStrokes: (v: Point[][] | ((prev: Point[][]) => Point[][])) => void;
};

export function useSignatureState(): SignatureState {
  const [email, setEmail] = useState('');
  const [verify, setVerify] = useState<Verify>({ kind: 'idle' });
  const [printedName, setPrintedName] = useState('');
  const [strokes, setStrokes] = useState<Point[][]>([]);
  return { email, setEmail, verify, setVerify, printedName, setPrintedName, strokes, setStrokes };
}

export function SignatureCard({
  token,
  page,
  selections,
  state,
}: {
  token: string;
  page: Pick<ClientPageView, 'company' | 'version' | 'offers' | 'sheets'>;
  selections: Record<string, string>;
  state: SignatureState;
}) {
  const t = useT();
  const id = useId();
  const hydrated = useHydrated();
  const { email, setEmail, verify, setVerify, printedName, setPrintedName, strokes, setStrokes } = state;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawing = useRef<Point[] | null>(null);
  const verified = verify.kind === 'verified';
  const locked = !verified;

  const onVerify = useCallback(async () => {
    if (email.trim() === '' || verify.kind === 'checking') return;
    setVerify({ kind: 'checking' });
    setVerify(await postVerify(token, email));
  }, [email, token, verify.kind, setVerify]);

  // Redraw every stroke whenever they change (Clear empties them).
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext?.('2d') ?? null;
    if (!canvas || !ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = getComputedStyle(canvas).color;
    for (const s of strokes) drawStroke(ctx, s);
  }, [strokes]);

  const pointAt = (e: PointerEvent<HTMLCanvasElement>): Point => {
    const r = e.currentTarget.getBoundingClientRect();
    const sx = r.width > 0 ? e.currentTarget.width / r.width : 1;
    const sy = r.height > 0 ? e.currentTarget.height / r.height : 1;
    return { x: (e.clientX - r.left) * sx, y: (e.clientY - r.top) * sy };
  };

  const onDown = (e: PointerEvent<HTMLCanvasElement>) => {
    if (locked) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    drawing.current = [pointAt(e)];
  };
  const onMove = (e: PointerEvent<HTMLCanvasElement>) => {
    const s = drawing.current;
    if (locked || !s) return;
    s.push(pointAt(e));
    const ctx = e.currentTarget.getContext?.('2d') ?? null;
    if (ctx && s.length > 1) drawStroke(ctx, s.slice(-2));
  };
  const onUp = () => {
    const s = drawing.current;
    drawing.current = null;
    if (locked || !s) return;
    setStrokes((prev) => [...prev, s]);
  };

  const open = openItems(page.offers, selections);
  const caption = hydrated
    ? signatureCaption(printedName, verified ? verify.name : '', page.version, new Date().toISOString())
    : null;
  const error = verify.kind === 'error' ? verify : null;
  const signsTile = (page.sheets ?? []).some(isTileSheet);

  return (
    <section className={styles.card} aria-labelledby={`${id}-title`} data-testid="client-signature">
      <div className={styles.head}>
        <h2 className={styles.title} id={`${id}-title`}>
          {t('client.sign_title')}
        </h2>
        {verified ? (
          <p className={styles.verified} data-testid="client-verified">
            <Icon name="check_circle" size={14} />
            {t('client.verified_email', { email: verify.maskedEmail })}
          </p>
        ) : null}
      </div>
      {verified ? null : (
        <form
          className={styles.row}
          onSubmit={(e) => {
            e.preventDefault();
            void onVerify();
          }}
        >
          <label className={styles.label} htmlFor={`${id}-email`}>
            {t('client.your_email')}
          </label>
          <input
            id={`${id}-email`}
            className={styles.input}
            type="email"
            inputMode="email"
            autoComplete="email"
            maxLength={320}
            value={email}
            aria-invalid={error?.key === 'error.client_email_mismatch' ? true : undefined}
            aria-describedby={error ? `${id}-error` : undefined}
            onChange={(e) => setEmail(e.target.value)}
          />
          <button
            type="submit"
            className={styles.verifyButton}
            disabled={email.trim() === '' || verify.kind === 'checking'}
          >
            {t('client.verify')}
          </button>
        </form>
      )}
      {error ? (
        <p role="alert" id={`${id}-error`} className={styles.error} data-testid="client-verify-error">
          {t(error.key, { company: page.company })}
        </p>
      ) : null}
      <div className={styles.row}>
        <label className={styles.label} htmlFor={`${id}-name`}>
          {t('client.printed_name')}
        </label>
        <input
          id={`${id}-name`}
          className={styles.input}
          type="text"
          autoComplete="name"
          maxLength={200}
          placeholder={t('client.printed_name_placeholder')}
          value={printedName}
          onChange={(e) => setPrintedName(e.target.value)}
        />
      </div>
      <div className={styles.padHead}>
        <span className={styles.padLabel}>{t('client.signature')}</span>
        <button
          type="button"
          className={styles.clear}
          disabled={locked || strokes.length === 0}
          onClick={() => setStrokes([])}
        >
          {t('client.clear')}
        </button>
      </div>
      <canvas
        ref={canvasRef}
        className={styles.pad}
        width={680}
        height={160}
        role="img"
        aria-label={t('client.signature_pad')}
        data-testid="client-signature-pad"
        data-locked={locked ? 'true' : 'false'}
        data-strokes={strokes.length}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
      />
      {caption ? (
        <p className={styles.caption} data-testid="client-signature-caption">
          {t(caption.key, caption.params)}
        </p>
      ) : null}
      {signsTile ? (
        <p className={styles.caption} data-testid="client-signature-tile">
          {t('client.includes_tile_layout')}
        </p>
      ) : null}
      {open.length > 0 ? (
        <div className={styles.open} data-testid="client-open-items">
          <p className={styles.openLine}>{t('client.still_open', { items: open.join(', ') })}</p>
          <p className={styles.openLine}>{t('client.approve_later')}</p>
        </div>
      ) : null}
    </section>
  );
}

function drawStroke(ctx: CanvasRenderingContext2D, s: readonly Point[]) {
  if (s.length === 0) return;
  ctx.beginPath();
  ctx.moveTo(s[0].x, s[0].y);
  if (s.length === 1) ctx.lineTo(s[0].x + 0.5, s[0].y + 0.5);
  for (let i = 1; i < s.length; i++) ctx.lineTo(s[i].x, s[i].y);
  ctx.stroke();
}

/** The pad's pixel size (the canvas attributes above). */
const PAD = { width: 680, height: 160 } as const;
// The ink of the stored signature: the board's ink colour, fixed so the file reads the same from any theme.
const SIGNATURE_INK = '#14171c';

/**
 * EZD-1211: the strokes as a PNG data URL on a clear background, for Approve; null with no stroke or no canvas
 * (assumptions EZD-1211 Settled "Signature image": the browser sends the pad as PNG).
 */
export function signaturePng(strokes: readonly Point[][]): string | null {
  if (strokes.length === 0 || typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = PAD.width;
  canvas.height = PAD.height;
  const ctx = canvas.getContext?.('2d') ?? null;
  if (!ctx) return null;
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = SIGNATURE_INK;
  for (const s of strokes) drawStroke(ctx, s);
  try {
    const url = canvas.toDataURL('image/png');
    return url.startsWith('data:image/png;base64,') ? url : null;
  } catch {
    return null;
  }
}
