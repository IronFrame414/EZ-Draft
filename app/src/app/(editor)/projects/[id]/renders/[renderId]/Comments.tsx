'use client';
// EZD-1112 (S08b Controls "Add comment pin: Next click on the image drops a numbered pin and opens a comment box. Pins
// numbered in order", "Comment pin: Click opens popover: author, time, text. Client pins from the share link show in a
// second color with the client's name", "Comment list item: Click highlights and scrolls to the pin", "Resolve / delete
// comment: Mark resolved or delete. Author or Edit model"; S08b Layout "comment pins and popover", Inspector
// "Comments"; S08b Permissions "Add comment pin: View projects. No edit lock needed"; board S08bRenderView (pin: a
// cobalt tear with a white ring, its point at the bottom left; popover: name, time, text; inspector rows: small pin and
// text); AC-EZD-1112-1; vault/build/assumptions/EZD-1112.md). The pins drawn over the render and the inspector's
// Comments block; the Render view (RenderViewScreen.tsx) holds their state.
// EZD-1204 (S08b Comment pin, Decision 4; S18 Comment list item "Clients can reply in a thread"; Q-0783;
// vault/build/assumptions/EZD-1204.md Settled "Client pins in S08b"): a client pin is drawn in --ez-amber with the
// client's name and a "Client" tag; its list item shows the thread and offers Reply (View projects, no lock). A staff
// reply is shown to the client under the member's first name.
// EZD-2140 (Josh Q-0925): the client pin's background is now --ez-amber-strong (RenderView.module.css), so its white
// number reads at 8.39:1; the pen strokes below keep --ez-amber, as they carry no number.
// EZD-1216 (AC-EZD-1216-2; Q-0782; vault/build/assumptions/EZD-1216.md Settled "What the office sees"): a client pin's
// pen strokes are drawn on the render in the client colour (--ez-amber, as the client pin), named by the client, under
// the pins; a markup with no note shows no empty text line.
import { useEffect, useRef, useState, type ReactElement } from 'react';
import { PenStrokes } from '../../../../../../components/client/PenStrokes';
import { useT } from '../../../../../../lib/messages';
import type { MessageKey } from '../../../../../../server/messages/catalog';
import type { RenderComment } from '../../../../../../server/renders/comments';
import touch from '../../../../../../styles/touch.module.css';
import styles from './RenderView.module.css';

/** The image's layout box inside the render card (before zoom and pan). */
export type ImageBox = { left: number; top: number; width: number; height: number };

export function timeOf(iso: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return '';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(at);
}

function Pin({
  n,
  kind,
  resolved,
  active,
  label,
  onClick,
  testId,
}: {
  n: number;
  kind: RenderComment['kind'];
  resolved: boolean;
  active: boolean;
  label: string;
  onClick?: () => void;
  testId: string;
}): ReactElement {
  return (
    <button
      type="button"
      // EZD-2127: on a touch screen the pin keeps its drawn 26 px and gets an invisible 44 px tap area.
      className={`${styles.pin} ${touch.hitArea}`}
      data-kind={kind}
      data-resolved={resolved ? '' : undefined}
      data-active={active ? '' : undefined}
      aria-label={label}
      aria-expanded={onClick === undefined ? undefined : active}
      onClick={onClick}
      data-testid={testId}
    >
      {n}
    </button>
  );
}

/** The pins over the image, the open pin's popover and the new pin's comment box. */
export function PinLayer({
  box,
  transform,
  zoom,
  comments,
  activeId,
  onSelect,
  draft,
  draftN,
  online,
  commentsUrl,
  fetchImpl,
  onSaved,
  onCancel,
}: {
  box: ImageBox;
  transform: string;
  zoom: number;
  comments: readonly RenderComment[];
  activeId: string | null;
  onSelect: (id: string | null) => void;
  draft: { x: number; y: number } | null;
  draftN: number;
  online: boolean;
  commentsUrl: string;
  fetchImpl: typeof fetch;
  onSaved: (comments: RenderComment[], id: string) => void;
  onCancel: () => void;
}): ReactElement {
  const t = useT();
  // The pins and their boxes keep their size at every zoom (the layer scales with the image).
  const keep = `translate(0, -100%) scale(${100 / zoom})`;
  const author = (c: RenderComment) => c.author ?? t('office.render_view.comments.unknown');
  return (
    <div
      className={styles.pinLayer}
      style={{ left: box.left, top: box.top, width: box.width, height: box.height, transform }}
      data-testid="render-pins"
    >
      {comments.map((c) =>
        c.kind === 'client' && c.strokes && c.strokes.length > 0 ? (
          <PenStrokes
            key={`strokes-${c.id}`}
            strokes={c.strokes}
            color="var(--ez-amber)"
            label={c.author ?? undefined}
            dim={c.resolved}
            box={{ width: box.width, height: box.height }}
            testId="render-pin-strokes"
          />
        ) : null,
      )}
      {comments.map((c) => {
        const active = c.id === activeId;
        return (
          <div
            key={c.id}
            className={styles.pinAt}
            style={{
              left: `${c.x * 100}%`,
              top: `${c.y * 100}%`,
              transform: keep,
              zIndex: active ? 2 : 1,
            }}
          >
            <Pin
              n={c.n}
              kind={c.kind}
              resolved={c.resolved}
              active={active}
              label={t('office.render_view.pin', { n: c.n })}
              onClick={() => onSelect(active ? null : c.id)}
              testId="render-pin"
            />
            {active ? (
              <div
                className={styles.popover}
                role="dialog"
                aria-label={t('office.render_view.pin', { n: c.n })}
                data-testid="render-pin-popover"
              >
                <span className={styles.popoverHead}>
                  <span className={styles.popoverName} data-kind={c.kind}>
                    {author(c)}
                  </span>
                  <span className={styles.popoverTime}>{timeOf(c.createdAt)}</span>
                </span>
                {c.text !== '' ? <span className={styles.popoverText}>{c.text}</span> : null}
                {c.resolved ? (
                  <span className={styles.resolvedTag}>
                    {t('office.render_view.comments.resolved')}
                  </span>
                ) : null}
              </div>
            ) : null}
          </div>
        );
      })}
      {draft === null ? null : (
        <div
          className={styles.pinAt}
          style={{
            left: `${draft.x * 100}%`,
            top: `${draft.y * 100}%`,
            transform: keep,
            zIndex: 3,
          }}
        >
          <Pin
            n={draftN}
            kind="internal"
            resolved={false}
            active
            label={t('office.render_view.pin', { n: draftN })}
            testId="render-pin-draft"
          />
          <CommentBox
            pin={draft}
            online={online}
            commentsUrl={commentsUrl}
            fetchImpl={fetchImpl}
            onSaved={onSaved}
            onCancel={onCancel}
          />
        </div>
      )}
    </div>
  );
}

function CommentBox({
  pin,
  online,
  commentsUrl,
  fetchImpl,
  onSaved,
  onCancel,
}: {
  pin: { x: number; y: number };
  online: boolean;
  commentsUrl: string;
  fetchImpl: typeof fetch;
  onSaved: (comments: RenderComment[], id: string) => void;
  onCancel: () => void;
}): ReactElement {
  const t = useT();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => ref.current?.focus(), []);

  const save = async () => {
    if (text.trim() === '') return;
    setBusy(true);
    setFailed(false);
    try {
      const res = await fetchImpl(commentsUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ x: pin.x, y: pin.y, text: text.trim() }),
      });
      if (res.status !== 201) throw new Error('render_comment_failed');
      const body = (await res.json()) as { id: string; comments: RenderComment[] };
      onSaved(body.comments, body.id);
    } catch {
      setFailed(true);
      setBusy(false);
    }
  };

  return (
    <form
      className={`${styles.popover} ${styles.commentBox}`}
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onCancel();
      }}
      data-testid="render-comment-box"
    >
      <textarea
        ref={ref}
        className={styles.commentInput}
        value={text}
        maxLength={4000}
        rows={3}
        aria-label={t('office.render_view.comment_label')}
        placeholder={t('office.render_view.comment_placeholder')}
        onChange={(e) => setText(e.target.value)}
        data-testid="render-comment-input"
      />
      {failed ? (
        <p className={styles.error} role="alert" data-testid="render-comment-error">
          {t('office.render_view.comment_failed')}
        </p>
      ) : null}
      <div className={styles.formActions}>
        <button type="button" className={styles.button} onClick={onCancel}>
          {t('office.render_view.cancel')}
        </button>
        <button
          type="submit"
          className={`${styles.button} ${styles.primary}`}
          disabled={busy || !online || text.trim() === ''}
          data-testid="render-comment-save"
        >
          {t('office.render_view.save')}
        </button>
      </div>
    </form>
  );
}

/** The inspector's Comments block: each pin's number and text; Resolve and Delete for its author or Edit model. */
export function CommentsSection({
  comments,
  activeId,
  online,
  commentsUrl,
  fetchImpl,
  onSelect,
  onChanged,
}: {
  comments: readonly RenderComment[];
  activeId: string | null;
  online: boolean;
  commentsUrl: string;
  fetchImpl: typeof fetch;
  onSelect: (c: RenderComment) => void;
  onChanged: (comments: RenderComment[]) => void;
}): ReactElement {
  const t = useT();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);
  const [replyTo, setReplyTo] = useState<string | null>(null);

  const change = async (method: 'PATCH' | 'DELETE', body: Record<string, unknown>, id: string) => {
    setBusy(id);
    setError(null);
    try {
      const res = await fetchImpl(commentsUrl, {
        method,
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(body),
      });
      if (res.status !== 200) throw new Error('render_comment_change_failed');
      onChanged(((await res.json()) as { comments: RenderComment[] }).comments);
    } catch {
      setError('office.render_view.comments.action_failed');
    } finally {
      setBusy(null);
    }
  };

  return (
    <section
      className={styles.section}
      aria-labelledby="render-view-comments"
      data-testid="render-comments"
    >
      <h2 id="render-view-comments" className={styles.sectionTitle}>
        {t('office.render_view.comments.title')}
      </h2>
      {comments.length === 0 ? (
        <p className={styles.sectionNote} data-testid="render-comments-empty">
          {t('office.render_view.comments.empty')}
        </p>
      ) : (
        <ul className={styles.commentList}>
          {comments.map((c) => (
            <li
              key={c.id}
              className={styles.commentItem}
              data-active={c.id === activeId ? '' : undefined}
              data-resolved={c.resolved ? '' : undefined}
              data-testid="render-comment"
            >
              <button type="button" className={styles.commentMain} onClick={() => onSelect(c)}>
                <span className={styles.pin} data-kind={c.kind} data-small="" aria-hidden="true">
                  {c.n}
                </span>
                <span className={styles.commentText}>
                  {c.kind === 'client' && c.author !== null ? (
                    <span className={styles.popoverName} data-kind="client">
                      {c.author}{' '}
                      <span className={styles.clientTag} data-testid="render-comment-client-tag">
                        {t('office.render_view.comments.client')}
                      </span>{' '}
                    </span>
                  ) : null}
                  {c.text}
                </span>
              </button>
              {(c.replies ?? []).length > 0 ? (
                <ul className={styles.replyList} data-testid="render-comment-replies">
                  {(c.replies ?? []).map((r) => (
                    <li key={r.id} className={styles.replyItem} data-testid="render-comment-reply">
                      <span className={styles.popoverName} data-kind={r.kind}>
                        {r.author ?? t('office.render_view.comments.unknown')}
                      </span>{' '}
                      <span className={styles.popoverTime}>{timeOf(r.createdAt)}</span>
                      <span className={styles.commentText}>{r.text}</span>
                      {r.canModerate ? (
                        <button
                          type="button"
                          className={styles.linkButton}
                          disabled={!online || busy !== null}
                          onClick={() => void change('DELETE', { commentId: r.id }, r.id)}
                          data-testid="render-comment-reply-delete"
                        >
                          {t('office.render_view.comments.delete')}
                        </button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : null}
              {c.kind === 'client' && replyTo === c.id ? (
                <ReplyBox
                  parentId={c.id}
                  online={online}
                  commentsUrl={commentsUrl}
                  fetchImpl={fetchImpl}
                  onSaved={(next) => {
                    setReplyTo(null);
                    onChanged(next);
                  }}
                  onCancel={() => setReplyTo(null)}
                />
              ) : null}
              {c.resolved || c.canModerate || (c.kind === 'client' && replyTo !== c.id) ? (
                <span className={styles.commentActions}>
                  {c.kind === 'client' && replyTo !== c.id ? (
                    <button
                      type="button"
                      className={styles.linkButton}
                      disabled={!online}
                      onClick={() => setReplyTo(c.id)}
                      data-testid="render-comment-reply-open"
                    >
                      {t('office.render_view.comments.reply')}
                    </button>
                  ) : null}
                  {c.resolved ? (
                    <span className={styles.resolvedTag}>
                      {t('office.render_view.comments.resolved')}
                    </span>
                  ) : null}
                  {c.canModerate ? (
                    <>
                      <button
                        type="button"
                        className={styles.linkButton}
                        disabled={!online || busy !== null}
                        onClick={() =>
                          void change('PATCH', { commentId: c.id, resolved: !c.resolved }, c.id)
                        }
                        data-testid="render-comment-resolve"
                      >
                        {t(
                          c.resolved
                            ? 'office.render_view.comments.reopen'
                            : 'office.render_view.comments.resolve',
                        )}
                      </button>
                      <button
                        type="button"
                        className={styles.linkButton}
                        disabled={!online || busy !== null}
                        onClick={() => void change('DELETE', { commentId: c.id }, c.id)}
                        data-testid="render-comment-delete"
                      >
                        {t('office.render_view.comments.delete')}
                      </button>
                    </>
                  ) : null}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {error === null ? null : (
        <p className={styles.error} role="alert" data-testid="render-comments-error">
          {t(error)}
        </p>
      )}
    </section>
  );
}

/** Reply under a client pin: the member's text, shown to the client under their first name (Q-0783). */
function ReplyBox({
  parentId,
  online,
  commentsUrl,
  fetchImpl,
  onSaved,
  onCancel,
}: {
  parentId: string;
  online: boolean;
  commentsUrl: string;
  fetchImpl: typeof fetch;
  onSaved: (comments: RenderComment[]) => void;
  onCancel: () => void;
}): ReactElement {
  const t = useT();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => ref.current?.focus(), []);

  const save = async () => {
    if (text.trim() === '') return;
    setBusy(true);
    setFailed(false);
    try {
      const res = await fetchImpl(commentsUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ parentId, text: text.trim() }),
      });
      if (res.status !== 201) throw new Error('render_comment_reply_failed');
      onSaved(((await res.json()) as { comments: RenderComment[] }).comments);
    } catch {
      setFailed(true);
      setBusy(false);
    }
  };

  return (
    <form
      className={styles.replyBox}
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onCancel();
      }}
      data-testid="render-comment-reply-box"
    >
      <textarea
        ref={ref}
        className={styles.commentInput}
        value={text}
        maxLength={4000}
        rows={2}
        aria-label={t('office.render_view.comments.reply_placeholder')}
        placeholder={t('office.render_view.comments.reply_placeholder')}
        onChange={(e) => setText(e.target.value)}
        data-testid="render-comment-reply-input"
      />
      {failed ? (
        <p className={styles.error} role="alert">
          {t('office.render_view.comment_failed')}
        </p>
      ) : null}
      <div className={styles.formActions}>
        <button type="button" className={styles.button} onClick={onCancel}>
          {t('office.render_view.cancel')}
        </button>
        <button
          type="submit"
          className={`${styles.button} ${styles.primary}`}
          disabled={busy || !online || text.trim() === ''}
          data-testid="render-comment-reply-post"
        >
          {t('office.render_view.comments.post')}
        </button>
      </div>
    </form>
  );
}
