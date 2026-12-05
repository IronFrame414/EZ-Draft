'use client';

// EZD-817 (S15h Tab: Details, Detail row "Open / Duplicate / Delete", Validation & warnings; vault/build/assumptions/
// EZD-817.md Settled "Details tab Add and Open need the editor outside a project", "Delete shows how many projects
// hold copies"; Q-0773): the company detail library on Settings > Libraries. Each row is a library detail's title and
// scale (or NTS), by title; Search filters by title. The inspector renames the selected detail, duplicates it and
// deletes it; Delete first says how many projects hold copies, which stay unchanged. Open and Add are EZD-814. The
// library starts empty (Q-0773). Offline the tab is read-only.
// EZD-814 (S15h "Open launches the Detail editor (S10)"; Settled "S15h Open and Add"): "Add detail" above the list and
// "Open" on the selected detail open the detail editor in library mode (/settings/libraries/details/[id], `new` for
// Add). Offline they are off, as the rest of the tab.
import { useCallback, useState } from 'react';
import { LIBRARY_NAME_MAX } from '../../../lib/libraries/libraries';
import { useT } from '../../../lib/messages';
import type { MessageKey } from '../../../server/messages/catalog';
import { AsyncView } from '../../states/AsyncView';
import { useConfirm } from '../../states/ConfirmProvider';
import { EmptyState } from '../../states/EmptyState';
import { Skeleton, SkeletonGroup } from '../../states/Skeleton';
import { StateButton } from '../../states/StateButton';
import styles from './Libraries.module.css';

/** EZD-814: the detail editor in library mode for one library detail (null: Add). */
const libraryDetailHref = (id: string | null): string =>
  `/settings/libraries/details/${id ?? 'new'}`;

export type LibraryDetailRow = { id: string; title: string; scale: string; updatedAt: string };

/** How many company projects hold a copy of one library detail, part or hatch; null when the count could not be read. */
export async function usageCount(
  kind: 'detail' | 'part' | 'hatch',
  id: string,
): Promise<number | null> {
  try {
    const res = await fetch(`/api/settings/libraries/usage?kind=${kind}&id=${id}`, {
      cache: 'no-store',
      credentials: 'same-origin',
    });
    if (res.status !== 200) return null;
    const json = (await res.json()) as { count?: unknown };
    return typeof json.count === 'number' ? json.count : null;
  } catch {
    return null;
  }
}

// The stored scale (03c detail.scale) as the tab's message key: '1-1/2' → office.libraries.scale.1_1_2.
const scaleKey = (scale: string): MessageKey =>
  `office.libraries.scale.${scale.replaceAll('/', '_').replaceAll('-', '_')}` as MessageKey;

export type LibraryDetailsProps = { online: boolean; query: string };

export function LibraryDetails({ online, query }: LibraryDetailsProps) {
  const t = useT();
  const [tick, setTick] = useState(0);
  const [rows, setRows] = useState<LibraryDetailRow[]>([]);
  const [selected, setSelected] = useState<string | null>(null);

  const load = useCallback(
    async (signal: AbortSignal): Promise<LibraryDetailRow[]> => {
      const res = await fetch('/api/settings/libraries/details', {
        cache: 'no-store',
        credentials: 'same-origin',
        signal,
      });
      if (res.status !== 200) throw new Error('library_details_load_failed');
      const data = (await res.json()) as { details: LibraryDetailRow[] };
      setRows(data.details);
      return data.details;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- tick reloads the list after a write
    [tick],
  );

  const afterWrite = (next: string | null) => {
    setSelected(next);
    setTick((n) => n + 1);
  };

  const term = query.trim().toLowerCase();
  const current = rows.find((r) => r.id === selected) ?? null;

  const list = (data: LibraryDetailRow[]) => {
    if (data.length === 0) {
      return (
        <EmptyState
          as="div"
          data-testid="libraries-empty"
          data-tab="details"
          className={styles.empty}
        >
          {t('office.libraries.empty.details')}
        </EmptyState>
      );
    }
    const shown = data.filter((d) => term === '' || d.title.toLowerCase().includes(term));
    if (shown.length === 0) {
      return (
        <EmptyState as="div" data-testid="libraries-no-match" className={styles.empty}>
          {t('office.libraries.no_match', { query: query.trim() })}
        </EmptyState>
      );
    }
    return (
      <ul data-testid="libraries-list" className={styles.list}>
        {shown.map((d) => {
          const on = d.id === selected;
          return (
            <li key={d.id}>
              <button
                type="button"
                data-testid="library-row"
                data-item-id={d.id}
                aria-pressed={on}
                className={on ? `${styles.row} ${styles.rowOn}` : styles.row}
                onClick={() => setSelected(d.id)}
              >
                <span data-testid="library-row-name" className={styles.rowName}>
                  {d.title}
                </span>
                <span data-testid="library-row-scale" className={styles.rowMeaning}>
                  {t(scaleKey(d.scale))}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    );
  };

  return (
    <div className={styles.columns}>
      <div data-testid="libraries-body" role="tabpanel" className={styles.body}>
        <div className={styles.actions}>
          {online ? (
            <a className={styles.chip} href={libraryDetailHref(null)} data-testid="library-detail-add">
              {t('office.libraries.add_detail')}
            </a>
          ) : null}
        </div>
        <AsyncView
          load={load}
          skeleton={
            <SkeletonGroup count={4}>
              <Skeleton height="36px" />
            </SkeletonGroup>
          }
          errorMessage="office.libraries.load_failed"
        >
          {list}
        </AsyncView>
      </div>
      <aside data-testid="library-inspector" className={styles.inspector}>
        {current !== null ? (
          <DetailForm
            key={current.id + current.updatedAt}
            detail={current}
            online={online}
            onSaved={(id) => afterWrite(id)}
            onDeleted={() => afterWrite(null)}
          />
        ) : (
          <EmptyState data-testid="library-inspector-empty" className={styles.inspectorEmpty}>
            {t('office.libraries.inspector_empty')}
          </EmptyState>
        )}
      </aside>
    </div>
  );
}

type DetailFormProps = {
  detail: LibraryDetailRow;
  online: boolean;
  onSaved: (id: string) => void;
  onDeleted: () => void;
};

function DetailForm({ detail, online, onSaved, onDeleted }: DetailFormProps) {
  const t = useT();
  const ask = useConfirm();
  const [title, setTitle] = useState(detail.title);
  const [problem, setProblem] = useState<MessageKey | null>(null);
  const [busy, setBusy] = useState(false);

  const send = async (
    url: string,
    init: RequestInit,
    ok: number,
    failed: MessageKey,
  ): Promise<{ detail?: LibraryDetailRow } | null> => {
    setBusy(true);
    setProblem(null);
    try {
      const res = await fetch(url, { credentials: 'same-origin', ...init });
      if (res.status === ok) return ((await res.json().catch(() => ({}))) ?? {}) as never;
      setProblem(failed);
      return null;
    } catch {
      setProblem(failed);
      return null;
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    const clean = title.trim();
    if (clean === '') {
      setProblem('error.library_name_required');
      return;
    }
    if (clean.length > LIBRARY_NAME_MAX) {
      setProblem('error.library_name_too_long');
      return;
    }
    const json = await send(
      `/api/settings/libraries/details/${detail.id}`,
      {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ title: clean }),
      },
      200,
      'office.libraries.save_failed',
    );
    if (json !== null) onSaved(detail.id);
  };

  const duplicate = async () => {
    const json = await send(
      '/api/settings/libraries/details',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ duplicateOf: detail.id }),
      },
      201,
      'office.libraries.duplicate_failed',
    );
    if (json?.detail !== undefined) onSaved(json.detail.id);
  };

  const remove = async () => {
    const count = await usageCount('detail', detail.id);
    if (count === null) {
      setProblem('office.libraries.delete_failed');
      return;
    }
    const choice = await ask({
      title: 'office.libraries.delete_title',
      message: count > 0 ? 'office.libraries.delete_used' : 'office.libraries.delete_message',
      params: { name: detail.title, count },
      confirmLabel: 'office.libraries.delete',
      tone: 'danger',
    });
    if (choice !== 'confirm') return;
    const json = await send(
      `/api/settings/libraries/details/${detail.id}`,
      { method: 'DELETE' },
      200,
      'office.libraries.delete_failed',
    );
    if (json !== null) onDeleted();
  };

  return (
    <form
      data-testid="library-form"
      className={styles.form}
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <div className={styles.inspectorHead}>
        <h2 data-testid="library-inspector-title" className={styles.inspectorTitle}>
          {detail.title}
        </h2>
        <span className={styles.inspectorKind}>{t('office.libraries.kind.detail')}</span>
      </div>
      <label className={styles.field}>
        {t('office.libraries.field_title')}
        <input
          data-testid="library-field-name"
          className={styles.input}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>
      <p className={styles.field}>
        {t('office.libraries.field_scale')}
        <span data-testid="library-detail-scale">{t(scaleKey(detail.scale))}</span>
      </p>
      {problem !== null ? (
        <p data-testid="library-form-error" role="alert" className={styles.error}>
          {t(problem)}
        </p>
      ) : null}
      <div className={styles.actions}>
        <StateButton
          data-testid="library-delete"
          variant="danger"
          disabled={!online || busy}
          onClick={() => void remove()}
        >
          {t('office.libraries.delete')}
        </StateButton>
        {online ? (
          <a
            className={styles.chip}
            href={libraryDetailHref(detail.id)}
            data-testid="library-detail-open"
          >
            {t('office.libraries.open')}
          </a>
        ) : null}
        <StateButton
          data-testid="library-duplicate"
          disabled={!online || busy}
          onClick={() => void duplicate()}
        >
          {t('office.libraries.duplicate')}
        </StateButton>
        <StateButton
          data-testid="library-save"
          type="submit"
          variant="primary"
          disabled={!online || busy}
        >
          {t('office.libraries.save')}
        </StateButton>
      </div>
    </form>
  );
}
