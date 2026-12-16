'use client';
// EZD-1204 (S18 Comment "Enters comment mode (next tap on image or plan drops a pin)", Render image tap (comment mode)
// "Drops a numbered pin and opens a comment input", Comment pin (numbered) "Tap scrolls to and highlights its
// comment", Comment list item "Pin number, author ("You", "Josh"), text; Reply", Decision 7 "Clients can reply in a
// thread"; S18 States offline; board S18Client (pins on the render; the list under it: number, bold name, text; the
// footer Comment button); vault/build/assumptions/EZD-1204.md Settled "What the client sees", "Pin numbers on the client
// page", "Comment mode", "Offline"): the client page's comments. ClientCommentsProvider reads GET
// /api/c/<token>/comments once and holds comment mode; CommentPins draws a target's numbered pins over its image and,
// in comment mode, drops the new pin on the next tap; CommentList shows the target's threads, the new pin's input and
// Reply. Nothing is queued offline: Comment, Post and Reply are disabled. No library: the client entry stays within
// its budget.
// EZD-1216 (Q-0782 "simple pen is all they need": freehand strokes in one colour and width with Undo and Clear, plus a
// typed note, on a shared sheet or rendering; AC-EZD-1216-1 to -4; vault/build/assumptions/EZD-1216.md Settled "The pen
// on the phone"): Mark up (MarkupButton, beside Comment) turns the pen on. One finger or a stylus draws on the image
// (PenCanvas, pointer events, no library); a second finger drops the stroke in progress so pinch and two-finger pan
// still move the page or the sheet. The first stroke fixes the target. Under the image (PenPanel): Undo (the last
// stroke only), Clear (all), the note and Post, or Cancel. One colour (--ez-red) and one width (3 px), no shapes,
// colours or eraser. The pen is off offline ("Connect to mark up") and once the send is approved. Posted strokes are
// drawn on their image in the pen colour.
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { Icon } from '../icon/Icon';
import { useT } from '../../lib/messages';
import type { MessageKey } from '../../server/messages/catalog';
import {
  CLIENT_COMMENT_MAX,
  PEN_COLOR,
  STROKE_MAX,
  STROKE_STEP_PX,
  penClear,
  penExtend,
  penStart,
  penUndo,
  pinAt,
  strokePoint,
  threadsFor,
  type ClientComment,
  type CommentTarget,
  type PenDraft,
} from './client-page-model';
import { PenStrokes } from './PenStrokes';
import styles from './ClientComments.module.css';
import touch from '../../styles/touch.module.css';

// The inputs' placeholder keys (passed as props, so kept here as keys, never typed words).
const HINTS = {
  comment: 'client.comments.placeholder',
  reply: 'client.comments.reply_placeholder',
} as const satisfies Record<string, MessageKey>;

type Draft = { target: CommentTarget; x: number; y: number };

/** The pen's state while it is on: the target (fixed by the first stroke) and the strokes so far. */
type Pen = { target: CommentTarget | null } & PenDraft;

type Ctx = {
  comments: ClientComment[];
  online: boolean;
  mode: boolean;
  setMode: (on: boolean) => void;
  draft: Draft | null;
  setDraft: (d: Draft | null) => void;
  highlight: string | null;
  setHighlight: (id: string | null) => void;
  post: (body: Record<string, unknown>) => Promise<MessageKey | null>;
  /** EZD-1216: the send is approved (the pen is off). */
  approved: boolean;
  /** EZD-1216: the pen while it is on (online, not approved), else null. */
  pen: Pen | null;
  setPenOn: (on: boolean) => void;
  /** Changes the pen's strokes on `target` (refused when the pen has strokes on another target). */
  updatePen: (target: CommentTarget, change: (d: PenDraft) => PenDraft) => void;
};

const CommentsContext = createContext<Ctx | null>(null);

export async function fetchClientComments(token: string): Promise<ClientComment[] | null> {
  try {
    const res = await fetch(`/api/c/${encodeURIComponent(token)}/comments`, {
      cache: 'no-store',
      credentials: 'omit',
    });
    if (res.status !== 200) return null;
    const body = (await res.json()) as { comments?: ClientComment[] } | null;
    return Array.isArray(body?.comments) ? body.comments : null;
  } catch {
    return null;
  }
}

const sameTarget = (a: CommentTarget, b: CommentTarget): boolean =>
  'renderId' in a
    ? 'renderId' in b && a.renderId === b.renderId
    : 'sheet' in b && a.sheet === b.sheet;

// `initial` (tests): the comments as already read; they are still read again on open.
export function ClientCommentsProvider({
  token,
  online,
  approved = false,
  initial,
  children,
}: {
  token: string;
  online: boolean;
  /** EZD-1216: the send is approved (Mark up is disabled). */
  approved?: boolean;
  initial?: ClientComment[];
  children: ReactNode;
}) {
  const [comments, setComments] = useState<ClientComment[]>(initial ?? []);
  const [mode, setModeState] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [highlight, setHighlight] = useState<string | null>(null);
  const [pen, setPen] = useState<Pen | null>(null);

  useEffect(() => {
    void fetchClientComments(token).then((c) => {
      if (c !== null) setComments(c);
    });
  }, [token]);

  const setMode = useCallback((on: boolean) => {
    setModeState(on);
    if (!on) setDraft(null);
    if (on) setPen(null);
  }, []);

  // Comment mode and the pen are never on together.
  const setPenOn = useCallback((on: boolean) => {
    setPen(on ? { target: null, strokes: [] } : null);
    if (on) {
      setModeState(false);
      setDraft(null);
    }
  }, []);

  const updatePen = useCallback((target: CommentTarget, change: (d: PenDraft) => PenDraft) => {
    setPen((p) => {
      if (p === null || (p.target !== null && !sameTarget(p.target, target))) return p;
      const next = change({ strokes: p.strokes });
      return { target: next.strokes.length > 0 ? target : null, strokes: next.strokes };
    });
  }, []);

  const post = useCallback(
    async (body: Record<string, unknown>): Promise<MessageKey | null> => {
      try {
        const res = await fetch(`/api/c/${encodeURIComponent(token)}/comments`, {
          method: 'POST',
          cache: 'no-store',
          credentials: 'omit',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        if (res.status === 429) return 'client.comments.throttled';
        if (res.status !== 201) return 'client.comments.failed';
        const out = (await res.json()) as { comments?: ClientComment[] } | null;
        if (Array.isArray(out?.comments)) setComments(out.comments);
        return null;
      } catch {
        return 'client.comments.failed';
      }
    },
    [token],
  );

  // Offline leaves comment mode and drops the unsent pin (S18 States offline: nothing is queued). The pen is off
  // offline and once approved (EZD-1216).
  const penOn = pen !== null && online && !approved;
  const value = useMemo(
    () => ({
      comments,
      online,
      mode: mode && online,
      setMode,
      draft: online ? draft : null,
      setDraft,
      highlight,
      setHighlight,
      post,
      approved,
      pen: penOn ? pen : null,
      setPenOn,
      updatePen,
    }),
    [comments, online, mode, setMode, draft, highlight, post, approved, penOn, pen, setPenOn, updatePen],
  );
  return <CommentsContext.Provider value={value}>{children}</CommentsContext.Provider>;
}

function useComments(): Ctx | null {
  return useContext(CommentsContext);
}

/** The footer's Comment button: enters comment mode; a second tap leaves it. */
export function CommentButton({ className }: { className?: string }) {
  const t = useT();
  const c = useComments();
  if (c === null) return null;
  return (
    <button
      type="button"
      className={className}
      aria-pressed={c.mode}
      disabled={!c.online}
      onClick={() => c.setMode(!c.mode)}
      data-testid="client-comment"
    >
      <Icon name="chat_bubble" size={19} />
      {t('client.comments.comment')}
    </button>
  );
}

/** EZD-1216: Mark up, beside Comment: turns the pen on; a second tap turns it off. Disabled offline and once approved. */
export function MarkupButton({ className }: { className?: string }) {
  const t = useT();
  const c = useComments();
  if (c === null) return null;
  const on = c.pen !== null;
  return (
    <button
      type="button"
      className={className}
      aria-pressed={on}
      disabled={!c.online || c.approved}
      onClick={() => c.setPenOn(!on)}
      data-testid="client-markup"
    >
      <Icon name="draw" size={19} />
      {t(c.online ? 'client.markup.button' : 'client.markup.offline')}
    </button>
  );
}

/** EZD-1216: whether the pen is on (the gallery's swipe and the sheet viewer's one-finger pan give way to it). */
export function usePenOn(): boolean {
  return useComments()?.pen != null;
}

/** EZD-1216: the pen's drawing surface over a target's image. One pointer draws; a second drops the stroke in
 * progress and leaves the gesture to the page (pinch and two-finger pan). */
function PenCanvas({ target }: { target: CommentTarget }) {
  const c = useComments();
  const down = useRef(new Set<number>());
  const drawing = useRef<number | null>(null);
  const last = useRef<{ x: number; y: number } | null>(null);
  if (c === null) return null;
  const update = c.updatePen;
  const at = (e: ReactPointerEvent<HTMLDivElement>) =>
    strokePoint({ x: e.clientX, y: e.clientY }, e.currentTarget.getBoundingClientRect());
  const end = (e: ReactPointerEvent<HTMLDivElement>) => {
    down.current.delete(e.pointerId);
    if (drawing.current === e.pointerId) {
      drawing.current = null;
      last.current = null;
    }
  };
  return (
    <div
      className={styles.pen}
      onPointerDown={(e) => {
        down.current.add(e.pointerId);
        // At 50 strokes a new touch starts nothing (and so a second finger undoes nothing).
        if (down.current.size === 1 && (c.pen?.strokes.length ?? 0) < STROKE_MAX) {
          const p = at(e);
          if (p === null) return;
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            // A pointer the browser no longer tracks: its moves still arrive here.
          }
          drawing.current = e.pointerId;
          last.current = { x: e.clientX, y: e.clientY };
          update(target, (d) => penStart(d, p));
        } else if (drawing.current !== null) {
          // A second finger: the stroke in progress was the start of a pinch, not a line.
          drawing.current = null;
          last.current = null;
          update(target, penUndo);
        }
      }}
      onPointerMove={(e) => {
        if (drawing.current !== e.pointerId || last.current === null) return;
        if (Math.hypot(e.clientX - last.current.x, e.clientY - last.current.y) < STROKE_STEP_PX) return;
        const p = at(e);
        if (p === null) return;
        last.current = { x: e.clientX, y: e.clientY };
        update(target, (d) => penExtend(d, p));
      }}
      onPointerUp={end}
      onPointerCancel={end}
      data-testid="client-pen"
    />
  );
}

const itemId = (id: string) => `client-comment-${id}`;

/** A target's numbered pins over its image; in comment mode the next tap drops the new pin. */
export function CommentPins({ target }: { target: CommentTarget }) {
  const t = useT();
  const c = useComments();
  if (c === null) return null;
  const threads = threadsFor(c.comments, target);
  const draft = c.draft !== null && sameTarget(c.draft.target, target) ? c.draft : null;
  const pen = c.pen;
  const penHere = pen !== null && (pen.target === null || sameTarget(pen.target, target));
  const onTap = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (!c.mode || e.target !== e.currentTarget) return;
    const r = e.currentTarget.getBoundingClientRect();
    const at = pinAt({ x: e.clientX, y: e.clientY }, r);
    if (at !== null) c.setDraft({ target, ...at });
  };
  return (
    <div
      className={styles.layer}
      data-mode={c.mode ? '' : undefined}
      onClick={onTap}
      data-testid="client-comment-layer"
    >
      {threads.map((th) =>
        th.pin.strokes && th.pin.strokes.length > 0 ? (
          <PenStrokes
            key={`strokes-${th.pin.id}`}
            strokes={th.pin.strokes}
            color={PEN_COLOR}
            testId="client-comment-strokes"
          />
        ) : null,
      )}
      {penHere && pen.strokes.length > 0 ? (
        <PenStrokes strokes={pen.strokes} color={PEN_COLOR} testId="client-pen-strokes" />
      ) : null}
      {penHere ? <PenCanvas target={target} /> : null}
      {threads.map((th) => (
        <button
          key={th.pin.id}
          type="button"
          // EZD-2125: on a touch screen the pin keeps its drawn 22 px and gets an invisible 44 px tap area.
          className={`${styles.pin} ${touch.hitArea}`}
          style={{ left: `${th.pin.x * 100}%`, top: `${th.pin.y * 100}%` }}
          data-active={c.highlight === th.pin.id ? '' : undefined}
          aria-label={t('client.comments.pin', { n: th.n })}
          onClick={() => {
            c.setHighlight(th.pin.id);
            document
              .getElementById(itemId(th.pin.id))
              ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
          }}
          data-testid="client-comment-pin"
        >
          {th.n}
        </button>
      ))}
      {draft !== null ? (
        <span
          className={styles.pin}
          style={{ left: `${draft.x * 100}%`, top: `${draft.y * 100}%` }}
          data-active=""
          data-testid="client-comment-pin-draft"
        >
          {threads.length + 1}
        </span>
      ) : null}
    </div>
  );
}

function Input({
  hint,
  onPost,
  onCancel,
}: {
  hint: MessageKey;
  onPost: (text: string) => Promise<MessageKey | null>;
  onCancel: () => void;
}) {
  const t = useT();
  const c = useComments();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => ref.current?.focus(), []);
  const online = c?.online ?? false;
  return (
    <form
      className={styles.input}
      onSubmit={(e) => {
        e.preventDefault();
        if (text.trim() === '' || busy) return;
        setBusy(true);
        setError(null);
        void onPost(text.trim()).then((err) => {
          setBusy(false);
          setError(err);
          if (err === null) setText('');
        });
      }}
      data-testid="client-comment-input"
    >
      <textarea
        ref={ref}
        className={styles.textarea}
        value={text}
        maxLength={CLIENT_COMMENT_MAX}
        rows={2}
        aria-label={t(hint)}
        placeholder={t(hint)}
        onChange={(e) => setText(e.target.value)}
      />
      {error !== null ? (
        <p role="alert" className={styles.error} data-testid="client-comment-error">
          {t(error)}
        </p>
      ) : null}
      <div className={styles.actions}>
        <button type="button" className={styles.secondary} onClick={onCancel}>
          {t('client.comments.cancel')}
        </button>
        <button
          type="submit"
          className={styles.primary}
          disabled={busy || !online || text.trim() === ''}
          data-testid="client-comment-post"
        >
          {t('client.comments.post')}
        </button>
      </div>
    </form>
  );
}

/** A target's threads under its image: number, name ("You" for the client), text, replies and Reply. */
export function CommentList({ target }: { target: CommentTarget }) {
  const t = useT();
  const c = useComments();
  const [replyTo, setReplyTo] = useState<string | null>(null);
  if (c === null) return null;
  const threads = threadsFor(c.comments, target);
  const draft = c.draft !== null && sameTarget(c.draft.target, target) ? c.draft : null;
  if (threads.length === 0 && draft === null && !c.mode && c.pen === null) return null;
  const who = (x: ClientComment) => (x.byClient ? t('client.comments.you') : x.name);
  return (
    <div className={styles.list} data-testid="client-comment-list">
      {c.mode && draft === null ? (
        <p className={styles.hint} role="status">
          {t('client.comments.mode')}
        </p>
      ) : null}
      {threads.length > 0 ? (
        <ol className={styles.threads}>
          {threads.map((th) => (
            <li
              key={th.pin.id}
              id={itemId(th.pin.id)}
              className={styles.thread}
              data-active={c.highlight === th.pin.id ? '' : undefined}
              data-testid="client-comment-item"
            >
              <button
                type="button"
                className={styles.item}
                onClick={() => c.setHighlight(th.pin.id)}
              >
                <span className={styles.badge} aria-hidden="true">
                  {th.n}
                </span>
                <span className={styles.body}>
                  <span className={styles.name}>{who(th.pin)}</span> {th.pin.text}
                </span>
              </button>
              {th.replies.length > 0 ? (
                <ul className={styles.replies}>
                  {th.replies.map((r) => (
                    <li key={r.id} className={styles.reply} data-testid="client-comment-reply">
                      <span className={styles.name}>{who(r)}</span> {r.text}
                    </li>
                  ))}
                </ul>
              ) : null}
              {replyTo === th.pin.id ? (
                <Input
                  hint={HINTS.reply}
                  onPost={async (text) => {
                    const err = await c.post({ parentId: th.pin.id, text });
                    if (err === null) setReplyTo(null);
                    return err;
                  }}
                  onCancel={() => setReplyTo(null)}
                />
              ) : (
                <button
                  type="button"
                  className={styles.replyButton}
                  disabled={!c.online}
                  onClick={() => setReplyTo(th.pin.id)}
                  data-testid="client-comment-reply-open"
                >
                  {t('client.comments.reply')}
                </button>
              )}
            </li>
          ))}
        </ol>
      ) : null}
      {c.pen !== null ? <PenPanel /> : null}
      {draft !== null ? (
        <Input
          hint={HINTS.comment}
          onPost={async (text) => {
            const where =
              'renderId' in draft.target
                ? { renderId: draft.target.renderId }
                : { sheet: draft.target.sheet };
            const err = await c.post({ ...where, x: draft.x, y: draft.y, text });
            if (err === null) c.setMode(false);
            return err;
          }}
          onCancel={() => c.setMode(false)}
        />
      ) : null}
    </div>
  );
}

/** EZD-1216: the pen's controls under the image: Undo, Clear, the note, Cancel and Post. Post needs a stroke. */
function PenPanel() {
  const t = useT();
  const c = useComments();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  if (c === null || c.pen === null) return null;
  const pen = c.pen;
  const target = pen.target;
  const count = pen.strokes.length;
  return (
    <form
      className={styles.input}
      onSubmit={(e) => {
        e.preventDefault();
        if (target === null || count === 0 || busy) return;
        setBusy(true);
        setError(null);
        const where = 'renderId' in target ? { renderId: target.renderId } : { sheet: target.sheet };
        void c.post({ ...where, strokes: pen.strokes, text: text.trim() }).then((err) => {
          setBusy(false);
          setError(err);
          if (err === null) c.setPenOn(false);
        });
      }}
      data-testid="client-pen-panel"
    >
      {count === 0 ? (
        <p className={styles.hint} role="status">
          {t('client.markup.hint')}
        </p>
      ) : null}
      <div className={styles.penTools}>
        <button
          type="button"
          className={styles.secondary}
          disabled={count === 0 || busy}
          onClick={() => target !== null && c.updatePen(target, penUndo)}
          data-testid="client-pen-undo"
        >
          <Icon name="undo" size={16} />
          {t('client.markup.undo')}
        </button>
        <button
          type="button"
          className={styles.secondary}
          disabled={count === 0 || busy}
          onClick={() => target !== null && c.updatePen(target, penClear)}
          data-testid="client-pen-clear"
        >
          {t('client.markup.clear')}
        </button>
      </div>
      <textarea
        className={styles.textarea}
        value={text}
        maxLength={CLIENT_COMMENT_MAX}
        rows={2}
        aria-label={t('client.markup.note')}
        placeholder={t('client.markup.note')}
        onChange={(e) => setText(e.target.value)}
        data-testid="client-pen-note"
      />
      {error !== null ? (
        <p role="alert" className={styles.error} data-testid="client-pen-error">
          {t(error)}
        </p>
      ) : null}
      <div className={styles.actions}>
        <button type="button" className={styles.secondary} onClick={() => c.setPenOn(false)}>
          {t('client.comments.cancel')}
        </button>
        <button
          type="submit"
          className={styles.primary}
          disabled={busy || !c.online || count === 0}
          data-testid="client-pen-post"
        >
          {t('client.comments.post')}
        </button>
      </div>
    </form>
  );
}
