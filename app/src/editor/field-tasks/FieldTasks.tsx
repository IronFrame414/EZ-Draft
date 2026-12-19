// EZD-1420 (S22 Field tasks Layout, Controls, States, Validation; board S22FieldTasks; assumptions EZD-1420): the
// Tasks tab's parts. FieldTasksPanel is the left panel tab (Draft tasks with AI, the rooms with their phases and
// counts, the Published / Drafts / Done on site footer). FieldTasksBoard is the task list over the plan (the chosen
// room's phase: Add task, Publish all drafts, the phase chips, the rows with checkbox, drag handle, English text and
// state; the Field pack bar with the last issue). FieldTaskInspector is the selected task (English text, linked
// objects with Pick on plan, photos, Delete, Publish to crew). PickBar shows while objects are picked on the plan.
// No Spanish column or translation states (Q-0234; the office stays English, Q-0121). Controls the user lacks are
// hidden (S22 Permissions); offline the tab is read-only with "Needs connection" (S22 States).
import Link from 'next/link';
import {
  useEffect,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type ReactElement,
} from 'react';
import { Icon } from '../../components/icon/Icon';
import { PanelButton } from '../../components/panel/PanelParts';
import { packDate } from '../../field-pack/pack-view';
import { taskPhotosPath, type ServerTaskPhoto } from '../../field-pack/task-photos';
import { useT } from '../../lib/messages';
import { fieldPackPath, issueFieldPack } from '../../lib/field-tasks/client';
import { ResponsibilityBox } from '../../components/shell/ResponsibilityBox';
import {
  canIssue,
  hasMissingLink,
  taskCounts,
  type FieldTasksList,
  type OfficeTask,
} from '../../lib/field-tasks/office';
import type { MessageKey } from '../../server/messages/catalog';
import { arrowTarget, handleOf } from '../send/arrow-move';
import { chosenPhase, type FieldTasksState } from './state';
import handle from './handle.module.css';
import styles from './FieldTasks.module.css';
import touch from '../../styles/touch.module.css';

const STATE_KEY: Record<OfficeTask['status'], MessageKey> = {
  draft: 'office.field_tasks.state_draft',
  published: 'office.field_tasks.state_published',
  done: 'office.field_tasks.state_done',
};

const ERROR_KEY: Record<NonNullable<FieldTasksState['error']>, MessageKey> = {
  text_required: 'office.field_tasks.text_required',
  save_failed: 'office.field_tasks.save_failed',
};

const ROOM_TYPE_KEY: Record<string, MessageKey> = {
  kitchen: 'office.left_panel.room_type.kitchen',
  bath: 'office.left_panel.room_type.bath',
  laundry: 'office.left_panel.room_type.laundry',
  other: 'office.left_panel.room_type.other',
};

export type FieldTasksPanelProps = {
  state: FieldTasksState;
  /** The model still has the object (S22 Validation: tasks tied to deleted objects are flagged). */
  has: (id: string) => boolean;
  /** The template room type of the chosen room, for the Libraries link. */
  roomType: string | null;
};

export function FieldTasksPanel({ state, has, roomType }: FieldTasksPanelProps): ReactElement {
  const t = useT();
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const counts = taskCounts(state.list?.tasks ?? []);
  const canEdit = state.list?.canEdit ?? false;
  const typeKey = ROOM_TYPE_KEY[roomType ?? 'other'] ?? 'office.left_panel.room_type.other';
  return (
    <div className={styles.panel} data-testid="field-tasks-panel">
      {canEdit ? (
        <div className={styles.draftBox}>
          <PanelButton
            className={styles.draftButton}
            data-testid="field-tasks-draft"
            disabled={!state.mayEdit || state.drafting}
            onClick={() => void state.draft()}
          >
            <Icon name="auto_awesome" size={16} />
            {state.drafting ? t('office.field_tasks.drafting') : t('office.field_tasks.draft_ai')}
          </PanelButton>
          <p className={styles.note}>
            {state.online
              ? t('office.field_tasks.draft_note')
              : t('office.field_tasks.needs_connection')}
          </p>
          {state.draftFailed ? (
            <p className={styles.error} role="alert">
              {t('office.field_tasks.draft_failed')}
            </p>
          ) : null}
        </div>
      ) : null}
      <div className={styles.lbl}>{t('office.field_tasks.rooms')}</div>
      {state.failed && state.list === null ? (
        <div className={styles.failed} role="alert">
          {t('office.field_tasks.load_failed')}{' '}
          <button type="button" className={styles.link} onClick={state.reload}>
            {t('office.field_tasks.retry')}
          </button>
        </div>
      ) : null}
      <ul className={styles.rooms} data-testid="field-tasks-rooms">
        {state.groups.map((g) => {
          const open = !closed.has(g.key);
          return (
            <li key={g.key} data-testid="field-tasks-room" data-room={g.name}>
              <button
                type="button"
                className={styles.roomRow}
                aria-expanded={open}
                onClick={() =>
                  setClosed((s) => {
                    const next = new Set(s);
                    if (open) next.add(g.key);
                    else next.delete(g.key);
                    return next;
                  })
                }
              >
                <Icon name={open ? 'expand_more' : 'chevron_right'} size={16} />
                <span className={g.count === 0 ? styles.roomEmpty : styles.roomName}>
                  {g.name || t('office.field_tasks.room_unnamed')}
                </span>
                <span className={styles.count}>
                  {g.count === 0 ? t('office.field_tasks.no_tasks') : g.count}
                </span>
              </button>
              {open ? (
                <ul className={styles.phases}>
                  {g.phases.map((p, i) => {
                    const on = state.choice?.roomKey === g.key && state.choice.phase === p.name;
                    const flagged = p.tasks.some((x) => hasMissingLink(x, has));
                    return (
                      <li key={p.name}>
                        <button
                          type="button"
                          className={on ? `${styles.phaseRow} ${styles.phaseOn}` : styles.phaseRow}
                          aria-current={on ? 'true' : undefined}
                          data-testid="field-tasks-phase"
                          data-phase={p.name}
                          onClick={() => state.choose({ roomKey: g.key, phase: p.name })}
                        >
                          <span>
                            {i + 1} · {p.name}
                          </span>
                          {flagged ? (
                            <span
                              className={styles.warn}
                              title={t('office.field_tasks.missing_link')}
                            >
                              <Icon name="report" size={14} />
                            </span>
                          ) : null}
                          <span className={styles.count}>{p.tasks.length}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : null}
            </li>
          );
        })}
      </ul>
      <div className={styles.footer} data-testid="field-tasks-counts">
        <div className={styles.kv}>
          <span>{t('office.field_tasks.count_published')}</span>
          <span>{counts.published}</span>
        </div>
        {canEdit ? (
          <div className={styles.kv}>
            <span>{t('office.field_tasks.count_drafts')}</span>
            <span>{counts.drafts}</span>
          </div>
        ) : null}
        <div className={styles.kv}>
          <span>{t('office.field_tasks.count_done')}</span>
          <span>{counts.done}</span>
        </div>
        <Link className={styles.link} href="/settings/libraries">
          {t('office.field_tasks.template_link', { type: t(typeKey) })}
        </Link>
      </div>
    </div>
  );
}

export type FieldTasksBoardProps = {
  projectId: string;
  /** Shows a toast with the message (the editor's own, FeatureReady.onMessage). */
  onMessage: (key: MessageKey) => void;
  state: FieldTasksState;
  has: (id: string) => boolean;
};

export function FieldTasksBoard({
  projectId,
  onMessage,
  state,
  has,
}: FieldTasksBoardProps): ReactElement | null {
  const t = useT();
  // The phase the add row was opened in; it closes when another phase is chosen.
  const [addingIn, setAddingIn] = useState<string | null>(null);
  const [newText, setNewText] = useState('');
  const [dragId, setDragId] = useState<string | null>(null);
  const at = chosenPhase(state.groups, state.choice);
  const allDrafts = (state.list?.tasks ?? []).filter((x) => x.status === 'draft');
  const counts = taskCounts(state.list?.tasks ?? []);
  const canEdit = state.list?.canEdit ?? false;
  const edit = canEdit && state.mayEdit;
  const checkedDrafts = allDrafts.filter((x) => state.checked.has(x.id)).map((x) => x.id);
  // Publish all drafts publishes the shown phase's drafts (board S22: "Publish all drafts 3" over the phase's three
  // drafts while 9 are not published), so no draft is published unseen (S22 Decisions 2).
  const phaseDrafts = (at?.tasks ?? []).filter((x) => x.status === 'draft').map((x) => x.id);
  const phaseKey = state.choice === null ? null : `${state.choice.roomKey}\n${state.choice.phase}`;
  const adding = addingIn !== null && addingIn === phaseKey;
  const setAdding = (on: boolean) => {
    setAddingIn(on ? phaseKey : null);
    setNewText('');
  };
  // EZD-2134: the task moved with the arrow keys. Its handle gets the focus back when the saved order is shown (the
  // list is read again after the save, and a row that changes place can lose the focus).
  const bodyRef = useRef<HTMLTableSectionElement | null>(null);
  const moved = useRef<string | null>(null);
  const order = (at?.tasks ?? []).map((x) => x.id).join(' ');
  useEffect(() => {
    const id = moved.current;
    if (id === null) return;
    const el = handleOf(bodyRef.current, id);
    if (el === null) return;
    moved.current = null;
    // Not when the user has gone to another control meanwhile.
    const active = document.activeElement;
    if (active === null || active === document.body || bodyRef.current?.contains(active)) el.focus();
  }, [order]);
  if (state.picking) return null;
  const issue = state.list?.lastIssue ?? null;
  // EZD-2134: ArrowUp / ArrowDown on a focused row handle move the task one place, saved as a drop saves it.
  const onHandleKey = (e: KeyboardEvent<HTMLButtonElement>, id: string, index: number, count: number) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    const to = arrowTarget(e.key, index, count);
    if (to === null || !edit || state.busy) return;
    moved.current = id;
    void state.change(id, { position: to }).then((ok) => {
      if (!ok && moved.current === id) moved.current = null;
    });
  };
  const drop = (e: DragEvent, index: number) => {
    e.preventDefault();
    if (dragId !== null) void state.change(dragId, { position: index });
    setDragId(null);
  };
  const saveNew = async () => {
    if (await state.add(newText)) setAdding(false);
  };
  return (
    <section className={styles.board} data-testid="field-tasks-board">
      <div className={styles.main}>
        {at === null ? (
          <p className={styles.empty}>{t('office.field_tasks.empty')}</p>
        ) : (
          <>
            <header className={styles.head}>
              <div>
                <h2 className={styles.title} data-testid="field-tasks-title">
                  {t('office.field_tasks.title', {
                    room: at.room.name || t('office.field_tasks.room_unnamed'),
                    phase: at.phase,
                  })}
                </h2>
                <p className={styles.sub}>
                  {t('office.field_tasks.task_count', { count: at.tasks.length })}
                  {canEdit
                    ? ` · ${t('office.field_tasks.drafts_to_review', {
                        count: at.tasks.filter((x) => x.status === 'draft' && x.fromAi).length,
                      })}`
                    : ''}
                </p>
              </div>
              {edit ? (
                <div className={styles.actions}>
                  {at.room.roomId !== null ? (
                    <PanelButton
                      className={styles.button}
                      data-testid="field-tasks-add"
                      onClick={() => setAdding(true)}
                    >
                      <Icon name="add" size={16} />
                      {t('office.field_tasks.add')}
                    </PanelButton>
                  ) : null}
                  {checkedDrafts.length > 0 ? (
                    <PanelButton
                      className={styles.buttonBlue}
                      data-testid="field-tasks-publish-selected"
                      disabled={state.busy}
                      onClick={() => void state.publish(checkedDrafts)}
                    >
                      <Icon name="arrow_upward" size={16} />
                      {t('office.field_tasks.publish_selected')} <b>{checkedDrafts.length}</b>
                    </PanelButton>
                  ) : (
                    <PanelButton
                      className={styles.buttonBlue}
                      data-testid="field-tasks-publish-all"
                      disabled={state.busy || phaseDrafts.length === 0}
                      onClick={() => void state.publish(phaseDrafts)}
                    >
                      <Icon name="arrow_upward" size={16} />
                      {t('office.field_tasks.publish_all')} <b>{phaseDrafts.length}</b>
                    </PanelButton>
                  )}
                </div>
              ) : null}
            </header>
            <nav className={styles.chips} aria-label={t('office.field_tasks.phases')}>
              {at.room.phases.map((p, i) => (
                <span key={p.name} className={styles.chipWrap}>
                  {i > 0 ? <Icon name="chevron_right" size={14} /> : null}
                  <button
                    type="button"
                    className={
                      p.name === at.phase ? `${styles.chip} ${styles.chipOn}` : styles.chip
                    }
                    aria-current={p.name === at.phase ? 'true' : undefined}
                    onClick={() => state.choose({ roomKey: at.room.key, phase: p.name })}
                  >
                    {p.name} <b>{p.tasks.length}</b>
                  </button>
                </span>
              ))}
            </nav>
            {state.error !== null ? (
              <p className={styles.error} role="alert">
                {t(ERROR_KEY[state.error])}
              </p>
            ) : null}
            <table className={styles.table}>
              <thead>
                <tr>
                  <th aria-hidden="true" />
                  <th aria-hidden="true" />
                  <th>{t('office.field_tasks.col_english')}</th>
                  <th>{t('office.field_tasks.col_state')}</th>
                </tr>
              </thead>
              <tbody ref={bodyRef}>
                {at.tasks.map((x, i) => (
                  <tr
                    key={x.id}
                    data-testid="field-task-row"
                    data-status={x.status}
                    className={[
                      styles.row,
                      x.status === 'draft' ? styles.rowDraft : '',
                      state.taskId === x.id ? styles.rowOn : '',
                    ].join(' ')}
                    onClick={() => state.selectTask(x.id)}
                    draggable={edit}
                    onDragStart={() => setDragId(x.id)}
                    onDragOver={(e) => {
                      if (dragId !== null) e.preventDefault();
                    }}
                    onDrop={(e) => drop(e, i)}
                  >
                    <td
                      className={styles.handle}
                      title={edit ? t('office.field_tasks.drag') : undefined}
                    >
                      {edit ? (
                        <button
                          type="button"
                          className={handle.handleButton}
                          data-testid="field-task-handle"
                          data-handle-for={x.id}
                          aria-label={t('office.field_tasks.move_task', { task: x.textEn })}
                          onKeyDown={(e) => onHandleKey(e, x.id, i, at.tasks.length)}
                        >
                          <Icon name="drag_handle" size={16} />
                        </button>
                      ) : null}
                      {/* EZD-2173 (audit 2026-12-17 A17): on touch, where the row is moved only by a finger-hold
                          drag, up and down buttons as Send to client's (EZD-2134); hidden on desktop. */}
                      {edit ? (
                        <span className={handle.moveButtons} data-testid="field-task-move">
                          <button
                            type="button"
                            className={`${handle.moveButton} ${touch.target}`}
                            data-testid="field-task-up"
                            aria-label={t('office.field_tasks.move_up', { task: x.textEn })}
                            disabled={i === 0 || state.busy}
                            onClick={(e) => {
                              e.stopPropagation();
                              void state.change(x.id, { position: i - 1 });
                            }}
                          >
                            ↑
                          </button>
                          <button
                            type="button"
                            className={`${handle.moveButton} ${touch.target}`}
                            data-testid="field-task-down"
                            aria-label={t('office.field_tasks.move_down', { task: x.textEn })}
                            disabled={i === at.tasks.length - 1 || state.busy}
                            onClick={(e) => {
                              e.stopPropagation();
                              void state.change(x.id, { position: i + 1 });
                            }}
                          >
                            ↓
                          </button>
                        </span>
                      ) : null}
                    </td>
                    <td>
                      {edit && x.status === 'draft' ? (
                        <input
                          type="checkbox"
                          className={`${styles.check} ${touch.hitArea}`}
                          checked={state.checked.has(x.id)}
                          aria-label={t('office.field_tasks.select_task', { task: x.textEn })}
                          onClick={(e) => e.stopPropagation()}
                          onChange={() => state.toggleChecked(x.id)}
                        />
                      ) : null}
                    </td>
                    <td className={styles.text}>
                      <button
                        type="button"
                        className={styles.textButton}
                        onClick={() => state.selectTask(x.id)}
                      >
                        {x.textEn}
                      </button>
                      {hasMissingLink(x, has) ? (
                        <span
                          className={styles.warn}
                          role="img"
                          aria-label={t('office.field_tasks.missing_link')}
                          title={t('office.field_tasks.missing_link')}
                          data-testid="field-task-missing-link"
                        >
                          <Icon name="report" size={14} />
                        </span>
                      ) : null}
                    </td>
                    <td className={styles.state}>
                      <span className={styles[`pill_${x.status}`]}>{t(STATE_KEY[x.status])}</span>
                      {x.status === 'draft' && x.fromAi ? (
                        <span className={styles.ai} title={t('office.field_tasks.ai_draft')}>
                          <Icon name="auto_awesome" size={14} />
                        </span>
                      ) : null}
                      {x.done !== null ? (
                        <span className={styles.doneBy}>
                          {[x.done.by, x.done.at === '' ? null : packDate(x.done.at, 'en', false)]
                            .filter((v) => v !== null)
                            .join(' · ')}
                        </span>
                      ) : null}
                    </td>
                  </tr>
                ))}
                {adding ? (
                  <tr className={styles.row}>
                    <td />
                    <td />
                    <td colSpan={2}>
                      <input
                        className={styles.newInput}
                        data-testid="field-tasks-new"
                        autoFocus
                        maxLength={1000}
                        placeholder={t('office.field_tasks.new_task')}
                        aria-label={t('office.field_tasks.new_task')}
                        value={newText}
                        onChange={(e) => setNewText(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') void saveNew();
                          if (e.key === 'Escape') setAdding(false);
                        }}
                        onBlur={() => {
                          if (newText.trim() !== '') void saveNew();
                          else setAdding(false);
                        }}
                      />
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
            {at.tasks.length === 0 && !adding ? (
              <p className={styles.empty}>{t('office.field_tasks.empty')}</p>
            ) : null}
          </>
        )}
      </div>
      <footer className={styles.pack} data-testid="field-tasks-pack">
        <Icon name="assignment" size={20} />
        <div className={styles.packText}>
          <b>{t('office.field_tasks.pack_title')}</b>
          <span>
            {issue === null
              ? t('office.field_tasks.pack_never')
              : [
                  t('office.field_tasks.pack_last', {
                    date: packDate(issue.issuedAt, 'en', false),
                  }),
                  issue.versionNo === null
                    ? null
                    : t('office.field_tasks.pack_version', { no: issue.versionNo }),
                  issue.by,
                  t('office.field_tasks.pack_after_next'),
                ]
                  .filter((v) => v !== null)
                  .join(' · ')}
          </span>
        </div>
        {canEdit && counts.drafts > 0 ? (
          <span className={styles.unpublished} data-testid="field-tasks-unpublished">
            <Icon name="info" size={14} />
            {t('office.field_tasks.pack_unpublished', { count: counts.drafts })}
          </span>
        ) : null}
        {canEdit && state.list !== null ? (
          <IssuePackButton
            projectId={projectId}
            onMessage={onMessage}
            list={state.list}
            online={state.online}
            drafts={counts.drafts}
            reload={state.reload}
          />
        ) : null}
      </footer>
    </section>
  );
}

type IssuePackButtonProps = {
  projectId: string;
  onMessage: (key: MessageKey) => void;
  list: FieldTasksList;
  online: boolean;
  drafts: number;
  reload: () => void;
};

/** EZD-1421 (S22 Controls "Issue field pack"; assumptions EZD-1421 Settled "Issue rules", wording): the Field pack
 * bar's primary button. Needs a published task or a sent version; offline it is disabled with "Needs connection";
 * drafts left unpublished ask to confirm, in the bar; a done issue shows the "Field pack issued" toast and Copy link.
 * The toast is the editor's own and the ask is drawn here, so this lazy tab imports no toast or dialog code (rule 11:
 * importing them here moved code into the editor's first load). */
/* EZD-1411 (Q-0209; assumptions EZD-1411 Settled "Responsibility box": the box sits on Issue field pack, where the
 * PDFs are made, ticked once per issue): the responsibility box above the button, as the Sheets screen's Issue
 * (EZD-736). Issue stays disabled until it is ticked; an issue clears it, so the next issue asks again. */
function IssuePackButton({
  projectId,
  onMessage,
  list,
  online,
  drafts,
  reload,
}: IssuePackButtonProps): ReactElement {
  const t = useT();
  // EZD-1502: the drafts ask first, then the Spanish ask (assumptions EZD-1502 Settled "Issue field pack while
  // Spanish is not ready": Cancel waits, Issue anyway issues).
  const [asking, setAsking] = useState<null | 'drafts' | 'spanish'>(null);
  const [issuing, setIssuing] = useState(false);
  const [issued, setIssued] = useState(false);
  const [ticked, setTicked] = useState(false);
  const ready = canIssue(list);
  const spanish = list.spanishPending ?? 0;
  const next = (from: null | 'drafts') => {
    if (from === null && drafts > 0) setAsking('drafts');
    else if (spanish > 0) setAsking('spanish');
    else void issue();
  };
  const issue = async () => {
    setAsking(null);
    setIssuing(true);
    setTicked(false);
    const r = await issueFieldPack(projectId);
    setIssuing(false);
    if (!r.ok) {
      onMessage(
        r.code === 'nothing_to_issue'
          ? 'office.field_tasks.issue_needs'
          : 'office.field_tasks.save_failed',
      );
      return;
    }
    setIssued(true);
    reload();
    onMessage('office.field_tasks.issued');
  };
  if (asking !== null)
    return (
      <div
        className={styles.issueAsk}
        role="group"
        aria-label={t('office.field_tasks.issue')}
        data-testid={asking === 'drafts' ? 'field-tasks-issue-confirm' : 'field-tasks-spanish-confirm'}
      >
        <span>
          {asking === 'drafts'
            ? t('office.field_tasks.issue_confirm', { count: drafts })
            : t('office.field_tasks.spanish_confirm', { count: spanish })}
        </span>
        <button type="button" className={styles.button} onClick={() => setAsking(null)}>
          {t('common.cancel')}
        </button>
        <button
          type="button"
          className={styles.issueButton}
          data-testid={asking === 'drafts' ? 'field-tasks-issue-anyway' : 'field-tasks-spanish-anyway'}
          autoFocus
          onClick={() => (asking === 'drafts' ? next('drafts') : void issue())}
        >
          {t('office.field_tasks.issue_anyway')}
        </button>
      </div>
    );
  const note = !online
    ? 'office.field_tasks.needs_connection'
    : ready
      ? null
      : 'office.field_tasks.issue_needs';
  return (
    <div className={styles.issue}>
      {note === null ? (
        <ResponsibilityBox
          label={t('office.field_tasks.acknowledge')}
          checked={ticked}
          disabled={issuing}
          onChange={setTicked}
          testId="field-tasks-issue-acknowledge"
        />
      ) : null}
      <div className={styles.issueRow}>
        {issued ? (
          <button
            type="button"
            className={styles.button}
            data-testid="field-tasks-copy-link"
            onClick={() =>
              void navigator.clipboard
                ?.writeText(location.origin + fieldPackPath(projectId))
                .catch(() => {})
            }
          >
            <Icon name="content_copy" size={16} />
            {t('office.field_tasks.copy_link')}
          </button>
        ) : null}
        <button
          type="button"
          className={styles.issueButton}
          data-testid="field-tasks-issue"
          disabled={note !== null || issuing || !ticked}
          onClick={() => next(null)}
        >
          <Icon name="upload" size={16} />
          {t('office.field_tasks.issue')}
        </button>
      </div>
      {note === null ? null : (
        <span className={styles.note} data-testid="field-tasks-issue-note">
          {t(note)}
        </span>
      )}
    </div>
  );
}

export type FieldTaskInspectorProps = {
  state: FieldTasksState;
  has: (id: string) => boolean;
  // EZD-2116: for the task's photos.
  projectId?: string;
};

export function FieldTaskInspector({
  state,
  has,
  projectId = '',
}: FieldTaskInspectorProps): ReactElement | null {
  const t = useT();
  const at = chosenPhase(state.groups, state.choice);
  const task = at?.tasks.find((x) => x.id === state.taskId) ?? null;
  if (at === null || task === null) return null;
  const edit = (state.list?.canEdit ?? false) && state.mayEdit;
  const n = at.tasks.indexOf(task) + 1;
  const missing = task.linkedObjects.filter((id) => !has(id)).length;
  return (
    <aside className={styles.inspector} data-testid="field-task-inspector">
      <div className={styles.insHead}>
        <div>
          <h2 className={styles.insTitle}>
            {t('office.field_tasks.title', {
              room: at.room.name || t('office.field_tasks.room_unnamed'),
              phase: at.phase,
            })}
          </h2>
          <p className={styles.sub}>
            {t('office.field_tasks.task_of', { n, count: at.tasks.length })}
          </p>
        </div>
        <span className={styles[`pill_${task.status}`]}>{t(STATE_KEY[task.status])}</span>
      </div>
      <label className={styles.fieldLabel} htmlFor="field-task-text">
        {t('office.field_tasks.english')}
      </label>
      <TaskText
        key={`${task.id}\n${task.textEn}`}
        saved={task.textEn}
        readOnly={!edit}
        onSave={(text) => void state.change(task.id, { text })}
      />
      {state.error !== null ? (
        <p className={styles.error} role="alert">
          {t(ERROR_KEY[state.error])}
        </p>
      ) : null}
      <div className={styles.fieldLabel}>{t('office.field_tasks.linked')}</div>
      <div className={styles.links}>
        {task.linkedObjects.length > 0 ? (
          <span className={styles.chipMono}>
            {t('office.field_tasks.linked_objects', { count: task.linkedObjects.length - missing })}
          </span>
        ) : null}
        {missing > 0 ? (
          <span className={styles.warnLine} role="alert">
            <Icon name="report" size={14} />
            {t('office.field_tasks.missing_link')}
          </span>
        ) : null}
        {edit ? (
          <PanelButton
            className={styles.button}
            data-testid="field-task-pick"
            onClick={state.startPick}
          >
            <Icon name="add" size={14} />
            {t('office.field_tasks.pick')}
          </PanelButton>
        ) : null}
      </div>
      <div className={styles.fieldLabel}>{t('office.field_tasks.photos')}</div>
      <p className={styles.sub}>
        {task.photos === 0
          ? t('office.field_tasks.no_photos')
          : t('office.field_tasks.photo_count', { count: task.photos })}
      </p>
      {task.photos > 0 ? (
        <TaskPhotos key={`${task.id}\n${task.photos}`} projectId={projectId} taskId={task.id} />
      ) : null}
      <div className={styles.insFoot}>
        <p className={styles.note}>{t('office.field_tasks.reach_note')}</p>
        {edit ? (
          <div className={styles.insActions}>
            <PanelButton
              className={styles.button}
              data-testid="field-task-delete"
              disabled={state.busy}
              onClick={() => void state.remove(task.id)}
            >
              <Icon name="delete" size={16} />
              {t('office.field_tasks.delete')}
            </PanelButton>
            {task.status === 'draft' ? (
              <PanelButton
                className={styles.buttonBlue}
                data-testid="field-task-publish"
                disabled={state.busy}
                onClick={() => void state.publish([task.id])}
              >
                <Icon name="group" size={16} />
                {t('office.field_tasks.publish')}
              </PanelButton>
            ) : null}
          </div>
        ) : null}
      </div>
    </aside>
  );
}

// EZD-2116 (S22 inspector "photos"; AC-EZD-2116-1 "2 synced photos shows 2 thumbnails ... a click opens the photo
// full size through a signed link of limited life"): the task's photos, read through
// GET /api/projects/<id>/field-tasks/<task>/photos (short signed links). A thumbnail opens the photo full size in a
// new tab through ?open=<change id>, which redirects to a fresh signed link.
function TaskPhotos({ projectId, taskId }: { projectId: string; taskId: string }): ReactElement | null {
  const t = useT();
  const [photos, setPhotos] = useState<readonly ServerTaskPhoto[] | 'failed' | null>(null);
  useEffect(() => {
    const ctl = new AbortController();
    fetch(taskPhotosPath(projectId, taskId), { signal: ctl.signal, credentials: 'same-origin' })
      .then(async (res) => {
        if (!res.ok) throw new Error(`task photos ${res.status}`);
        setPhotos(((await res.json()) as { photos: ServerTaskPhoto[] }).photos);
      })
      .catch(() => {
        if (!ctl.signal.aborted) setPhotos('failed');
      });
    return () => ctl.abort();
  }, [projectId, taskId]);
  if (photos === null) return null;
  if (photos === 'failed') {
    return (
      <p className={styles.error} role="alert" data-testid="field-task-photos-failed">
        {t('office.field_tasks.photos_failed')}
      </p>
    );
  }
  return <TaskPhotoThumbs projectId={projectId} taskId={taskId} photos={photos} />;
}

/** The thumbnails, each a link to the photo full size. */
export function TaskPhotoThumbs({
  projectId,
  taskId,
  photos,
}: {
  projectId: string;
  taskId: string;
  photos: readonly ServerTaskPhoto[];
}): ReactElement {
  const t = useT();
  return (
    <ul className={styles.photoThumbs} data-testid="field-task-photos">
      {photos.map((p, i) => (
        <li key={p.changeId}>
          <a
            className={styles.photoThumb}
            href={taskPhotosPath(projectId, taskId, p.changeId)}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={t('office.field_tasks.photo_open', { n: i + 1, count: photos.length })}
            title={t('office.field_tasks.photo_open', { n: i + 1, count: photos.length })}
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- a short-lived signed Storage link */}
            <img src={p.url} alt="" loading="lazy" />
          </a>
        </li>
      ))}
    </ul>
  );
}

// The English text, saved when it loses focus; an emptied text goes back to the saved one (a task needs text).
function TaskText({
  saved,
  readOnly,
  onSave,
}: {
  saved: string;
  readOnly: boolean;
  onSave: (text: string) => void;
}): ReactElement {
  const [text, setText] = useState(saved);
  return (
    <textarea
      id="field-task-text"
      className={styles.textarea}
      data-testid="field-task-text"
      value={text}
      maxLength={1000}
      readOnly={readOnly}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        const next = text.trim();
        if (next === saved) return;
        if (next === '') setText(saved);
        else onSave(next);
      }}
    />
  );
}

export type PickBarProps = {
  state: FieldTasksState;
  /** The objects selected on the plan now. */
  picked: () => readonly string[];
};

export function PickBar({ state, picked }: PickBarProps): ReactElement | null {
  const t = useT();
  if (!state.picking) return null;
  return (
    <div className={styles.pickBar} role="status" data-testid="field-task-pick-bar">
      <span>{t('office.field_tasks.pick_note')}</span>
      <PanelButton className={styles.button} onClick={() => void state.endPick(null)}>
        {t('office.field_tasks.pick_cancel')}
      </PanelButton>
      <PanelButton
        className={styles.buttonBlue}
        data-testid="field-task-pick-done"
        onClick={() => void state.endPick(picked())}
      >
        {t('office.field_tasks.pick_done')}
      </PanelButton>
    </div>
  );
}
