'use client';
// EZD-1409 (S17 Tab: Tasks "Task list grouped by trade phase"; Task row checkbox "Marks task done; records user and
// time. Hidden without Check off tasks. Queued offline"; "add photo: Attaches a photo to the task. Photo notes";
// "edit text: Edits the task text. Edit field tasks; online only"; Permissions "Controls the user lacks are hidden";
// Q-0781: no board for the Tasks tab, built in the style of S17Field; vault/build/assumptions/EZD-1409.md): the
// Tasks tab's content. The parent queues the actions (FieldPackScreen); this shows the groups and rows.
// EZD-2025 (audit 2026-11-27 A5, A6; Q-0903; AC-EZD-2025-3, -4): a box ticks only once the check is stored on the
// phone; if storing fails it stays unticked and the row says the tick was not saved. A check the office refused for
// good shows unticked with "Not saved to the office. Retry". When the field sender could not start, a line above the
// tasks says why the checkboxes, Add photo and Edit are not there.
import { useId, useRef, useState, type ReactElement } from 'react';
import { Icon } from '../components/icon/Icon';
import { NotSavedLine } from '../field-measure/NotSavedLine';
import notes from '../field-measure/NotSaved.module.css';
import { useT } from '../lib/messages';
import type { Language } from '../lib/messages/types';
import { TaskPhotos } from './TaskPhotos';
import type { LocalTaskPhoto } from './task-photos';
import { doneTime, groupTasks, taskText } from './tasks-rows';
import type { FieldPackTask } from './types';
import styles from './TasksPanel.module.css';

export type PhotoResult = 'ok' | 'type' | 'size' | 'failed';
// EZD-2025: ok once the check is stored on the phone; failed when it could not be stored.
export type CheckResult = 'ok' | 'failed';

export type TaskActions = {
  canCheck: boolean;
  canEdit: boolean;
  online: boolean;
  check(taskId: string): Promise<CheckResult>;
  // EZD-2025: tasks whose check the office refused for good, and Retry for them.
  refused?: ReadonlySet<string>;
  retry?(taskId: string): Promise<CheckResult>;
  addPhoto(taskId: string, file: File): Promise<PhotoResult>;
  // True when saved.
  edit(taskId: string, text: string): Promise<boolean>;
  // EZD-2116: this phone's queued photos of the task, shown until they sync.
  queuedPhotos?(taskId: string): Promise<LocalTaskPhoto[]>;
};

export function TasksPanel({
  tasks,
  room,
  language,
  canPhoto,
  actions,
  senderFailed = false,
  projectId = '',
}: {
  tasks: readonly FieldPackTask[];
  room: string;
  language: Language;
  canPhoto: boolean;
  actions: TaskActions | null;
  // EZD-2116: for the task's photos.
  projectId?: string;
  // EZD-2025: the field sender could not start, and the member holds a control it hides.
  senderFailed?: boolean;
}): ReactElement {
  const t = useT();
  const groups = groupTasks(tasks, room);
  if (groups.length === 0) {
    return (
      <p className={styles.tasksEmpty} data-testid="tasks-empty">
        {t('field.tasks.empty')}
      </p>
    );
  }
  return (
    <div className={styles.tasks} data-testid="tasks">
      {actions === null && senderFailed ? (
        <p className={notes.note} role="status" data-testid="tasks-sender-failed">
          {t('field.tasks.sender_failed')}
        </p>
      ) : null}
      {groups.map((g) => (
        <section key={g.phase} className={styles.phase} data-phase={g.phase} aria-label={g.phase}>
          <h2 className={styles.phaseName}>{g.phase}</h2>
          <ul className={styles.taskList}>
            {g.tasks.map((task) => (
              <TaskRow
                key={task.id}
                task={task}
                language={language}
                canPhoto={canPhoto}
                actions={actions}
                projectId={projectId}
              />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function TaskRow({
  task,
  language,
  canPhoto,
  actions,
  projectId,
}: {
  task: FieldPackTask;
  language: Language;
  canPhoto: boolean;
  actions: TaskActions | null;
  projectId: string;
}): ReactElement {
  const t = useT();
  const id = useId();
  const file = useRef<HTMLInputElement>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  // EZD-2025: the check is being stored; the tick was not stored on the phone.
  const [checking, setChecking] = useState(false);
  const [checkFailed, setCheckFailed] = useState(false);
  // EZD-2116: the task's photos are open under the row.
  const [photosOpen, setPhotosOpen] = useState(false);
  const text = taskText(task, language);
  const done = task.done;
  const refused = done === null && actions?.refused?.has(task.id) === true;

  const tick = async (run: (taskId: string) => Promise<CheckResult>) => {
    setChecking(true);
    setCheckFailed(false);
    const r = await run(task.id);
    setChecking(false);
    setCheckFailed(r === 'failed');
  };

  const startEdit = () => {
    if (actions === null) return;
    if (!actions.online) {
      setMessage(t('field.tasks.edit_offline'));
      return;
    }
    setMessage(null);
    setEditing(text);
  };

  const save = async () => {
    if (actions === null || editing === null) return;
    if (!actions.online) {
      setMessage(t('field.tasks.edit_offline'));
      return;
    }
    const value = editing.trim();
    if (value === '') {
      setMessage(t('field.tasks.edit_empty'));
      return;
    }
    setSaving(true);
    const ok = await actions.edit(task.id, value);
    setSaving(false);
    if (ok) {
      setEditing(null);
      setMessage(null);
    } else {
      setMessage(t('field.tasks.edit_failed'));
    }
  };

  const pickPhoto = async (f: File | undefined) => {
    if (actions === null || f === undefined) return;
    const r = await actions.addPhoto(task.id, f);
    setMessage(
      r === 'type'
        ? t('field.tasks.photo_type')
        : r === 'size'
          ? t('field.tasks.photo_size')
          : r === 'failed'
            ? t('field.tasks.photo_failed')
            : null,
    );
  };

  return (
    <li className={styles.task} data-task={task.id} data-done={done !== null}>
      <div className={styles.taskMain}>
        {actions?.canCheck ? (
          <input
            id={`${id}-check`}
            type="checkbox"
            className={styles.taskCheck}
            checked={done !== null}
            disabled={done !== null || checking}
            aria-label={t('field.tasks.check', { task: text })}
            onChange={() => void tick((id) => actions.check(id))}
          />
        ) : done !== null ? (
          <span className={styles.taskDoneIcon} aria-hidden="true">
            <Icon name="check_circle" size={20} />
          </span>
        ) : null}
        <div className={styles.taskBody}>
          {editing === null ? (
            <p className={done !== null ? `${styles.taskText} ${styles.taskTextDone}` : styles.taskText}>
              {text}
            </p>
          ) : (
            <div className={styles.taskEdit}>
              <textarea
                className={styles.taskEditBox}
                aria-label={t('field.tasks.text_label')}
                value={editing}
                maxLength={1000}
                rows={3}
                onChange={(e) => setEditing(e.target.value)}
              />
              <div className={styles.taskEditActions}>
                <button
                  type="button"
                  className={styles.taskButton}
                  onClick={() => {
                    setEditing(null);
                    setMessage(null);
                  }}
                >
                  {t('field.tasks.cancel')}
                </button>
                <button
                  type="button"
                  className={`${styles.taskButton} ${styles.taskButtonPrimary}`}
                  disabled={saving}
                  onClick={() => void save()}
                >
                  {t('field.tasks.save')}
                </button>
              </div>
            </div>
          )}
          {done !== null ? (
            <p className={styles.taskMeta} data-testid="task-done">
              {done.by
                ? t('field.tasks.done_by', { name: done.by, date: doneTime(done.at, language) })
                : t('field.tasks.done_at', { date: doneTime(done.at, language) })}
            </p>
          ) : null}
          {task.photos > 0 ? (
            <button
              type="button"
              className={styles.taskPhotosButton}
              aria-expanded={photosOpen}
              data-testid="task-photos"
              onClick={() => setPhotosOpen((o) => !o)}
            >
              <Icon name="photo_library" size={16} />
              {t('field.tasks.photos', { count: task.photos })}
            </button>
          ) : null}
          {task.photos > 0 && photosOpen ? (
            <TaskPhotos
              key={task.photos}
              projectId={projectId}
              taskId={task.id}
              queued={actions?.queuedPhotos === undefined ? null : actions.queuedPhotos}
            />
          ) : null}
          {message !== null ? (
            <p className={styles.taskMessage} role="status">
              {message}
            </p>
          ) : null}
          {checkFailed && done === null ? (
            <p className={notes.note} role="alert" data-testid="task-check-failed">
              {t('field.tasks.check_failed')}
            </p>
          ) : null}
          {refused && actions?.retry !== undefined ? (
            <NotSavedLine
              testId="task-not-saved"
              busy={checking}
              onRetry={() => {
                const retry = actions.retry;
                if (retry !== undefined) void tick(retry);
              }}
            />
          ) : null}
        </div>
      </div>
      {editing === null && actions !== null && (canPhoto || actions.canEdit) ? (
        <div className={styles.taskActions}>
          {canPhoto ? (
            <>
              <button type="button" className={styles.taskButton} onClick={() => file.current?.click()}>
                <Icon name="photo_camera" size={18} />
                {t('field.tasks.add_photo')}
              </button>
              <input
                ref={file}
                type="file"
                accept="image/jpeg,image/png"
                capture="environment"
                hidden
                data-testid="task-photo-input"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  void pickPhoto(f);
                }}
              />
            </>
          ) : null}
          {actions.canEdit ? (
            <button type="button" className={styles.taskButton} onClick={startEdit}>
              <Icon name="edit" size={18} />
              {t('field.tasks.edit')}
            </button>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}
