'use client';
// EZD-1112 (S08b Controls "Add comment pin: Next click on the image drops a numbered pin and opens a comment box. Pins
// numbered in order", "Comment pin: Click opens popover: author, time, text. Client pins from the share link show in a
// second color with the client's name", "Comment list item: Click highlights and scrolls to the pin", "Resolve / delete
// comment: Mark resolved or delete. Author or Edit model"; S08b Layout "comment pins and popover", Inspector
// "Comments"; S08b Permissions "Add comment pin: View projects. No edit lock needed"; board S08bRenderView (pin: a
// cobalt tear with a white ring, its point at the bottom left; popover: name, time, text; inspector rows: small pin and
// text); AC-EZD-1112-1; vault/build/assumptions/EZD-1112.md). The pins drawn over the render and the inspector's
// Comments block; the Render view (RenderViewScreen.tsx) holds their state.
import { useEffect, useRef, useState, type ReactElement } from 'react';
import { useT } from '../../../../../../lib/messages';
import type { MessageKey } from '../../../../../../server/messages/catalog';
import type { RenderComment } from '../../../../../../server/renders/comments';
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
      className={styles.pin}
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
                <span className={styles.popoverText}>{c.text}</span>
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
                    </span>
                  ) : null}
                  {c.text}
                </span>
              </button>
              {c.resolved || c.canModerate ? (
                <span className={styles.commentActions}>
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
