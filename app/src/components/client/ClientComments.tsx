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
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react';
import { Icon } from '../icon/Icon';
import { useT } from '../../lib/messages';
import type { MessageKey } from '../../server/messages/catalog';
import {
  CLIENT_COMMENT_MAX,
  pinAt,
  threadsFor,
  type ClientComment,
  type CommentTarget,
} from './client-page-model';
import styles from './ClientComments.module.css';

// The inputs' placeholder keys (passed as props, so kept here as keys, never typed words).
const HINTS = {
  comment: 'client.comments.placeholder',
  reply: 'client.comments.reply_placeholder',
} as const satisfies Record<string, MessageKey>;

type Draft = { target: CommentTarget; x: number; y: number };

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
  initial,
  children,
}: {
  token: string;
  online: boolean;
  initial?: ClientComment[];
  children: ReactNode;
}) {
  const [comments, setComments] = useState<ClientComment[]>(initial ?? []);
  const [mode, setModeState] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [highlight, setHighlight] = useState<string | null>(null);

  useEffect(() => {
    void fetchClientComments(token).then((c) => {
      if (c !== null) setComments(c);
    });
  }, [token]);

  const setMode = useCallback((on: boolean) => {
    setModeState(on);
    if (!on) setDraft(null);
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

  // Offline leaves comment mode and drops the unsent pin (S18 States offline: nothing is queued).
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
    }),
    [comments, online, mode, setMode, draft, highlight, post],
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

const itemId = (id: string) => `client-comment-${id}`;

/** A target's numbered pins over its image; in comment mode the next tap drops the new pin. */
export function CommentPins({ target }: { target: CommentTarget }) {
  const t = useT();
  const c = useComments();
  if (c === null) return null;
  const threads = threadsFor(c.comments, target);
  const draft = c.draft !== null && sameTarget(c.draft.target, target) ? c.draft : null;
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
      {threads.map((th) => (
        <button
          key={th.pin.id}
          type="button"
          className={styles.pin}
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
  if (threads.length === 0 && draft === null && !c.mode) return null;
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
