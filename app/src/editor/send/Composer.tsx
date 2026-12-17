'use client';
// EZD-1215 (S18 Data shown; S18b Step indicator "m = number of selection groups in this send | Order set by the
// contractor"; Q-0781 "Send composer ... built from the written spec in the style of the nearest approved board";
// vault/build/assumptions/EZD-1215.md Settled "Where the composer lives", "Finish offers"): the Send dialog's composer,
// above the note. Three ticked lists:
// - Renders: the working copy's client-ready renders, all ticked.
// - Sheets: the sheets of the set picked in the set selector; ticked when the dialog opened from the Sheets tab (that
//   tab's set), otherwise none.
// - Selections: the open edge offers (ticked), then the finish offers. Drag handles (and, for the keyboard, Move up /
//   Move down and ArrowUp / ArrowDown on a focused handle, EZD-2134) set the order the client steps through. A finish
//   offer is made and changed here: a group, a label (prefilled with the group name) and 1 to 4 of its catalog items.
// The composer reports what is ticked to the dialog, which sends it; the server freezes it (server/sends/composer.ts).
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactElement } from 'react';
import { InlineError } from '../../components/states/InlineError';
import { Skeleton } from '../../components/states/Skeleton';
import { StateButton } from '../../components/states/StateButton';
import { Icon } from '../../components/icon/Icon';
import touch from '../../styles/touch.module.css';
import { CATALOG_CATEGORIES, CATEGORY_LABELS, type CatalogCategory } from '../../lib/catalog/catalog';
import { useT } from '../../lib/messages';
import {
  deleteFinishOffer,
  fetchComposer,
  FINISH_ITEMS_MAX,
  FINISH_LABEL_MAX,
  moveItem,
  optionCapturer,
  optionSendRequest,
  saveFinishOffer,
  type Composer as ComposerData,
  type ComposerOffer,
} from '../../lib/sends/composer';
import type { SendSet, SendTicks } from '../../lib/sends/sends';
import { arrowTarget, restoreHandleFocus } from './arrow-move';
import handle from './handle.module.css';
import styles from './SendDialog.module.css';

// EZD-1206: `optionGroups` are the ticked option group ids (the dialog draws and uploads their pictures at Send).
// EZD-1609 (assumptions EZD-1609 Settled "Optional allowance summary"): `allowanceSummary` is present, true, only when
// the box is ticked (shown only with See sell prices).
export type ComposerValue = {
  ticks: SendTicks;
  set: SendSet | null;
  optionGroups: string[];
  allowanceSummary?: true;
};

export type ComposerProps = {
  projectId: string;
  // The Sheets tab's set when the dialog opened there; null elsewhere.
  openedSet: SendSet | null;
  readOnly: boolean;
  onChange: (value: ComposerValue | null) => void;
  fetchImpl?: typeof fetch;
};

type Row = ComposerOffer & { ticked: boolean };

type CatalogPick = { id: string; name: string; category: CatalogCategory };

type FinishForm = {
  offerId: string | null;
  category: CatalogCategory;
  label: string;
  items: string[];
  saving: boolean;
  failed: boolean;
};

async function fetchCatalog(projectId: string, fetchImpl: typeof fetch): Promise<CatalogPick[] | null> {
  try {
    const res = await fetchImpl(`/api/catalog?project=${encodeURIComponent(projectId)}`, {
      credentials: 'same-origin',
      cache: 'no-store',
    });
    if (res.status !== 200) return null;
    const body = (await res.json()) as { items?: { id: string; name: string; category: CatalogCategory; deleted?: boolean }[] };
    return (body.items ?? [])
      .filter((i) => i.deleted !== true)
      .map((i) => ({ id: i.id, name: i.name, category: i.category }));
  } catch {
    return null;
  }
}

export function Composer({ projectId, openedSet, readOnly, onChange, fetchImpl }: ComposerProps): ReactElement {
  const t = useT();
  const [data, setData] = useState<ComposerData | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [renders, setRenders] = useState<Set<string>>(new Set());
  const [setKind, setSetKind] = useState<'permit' | 'client'>(openedSet?.kind ?? 'permit');
  const [sheets, setSheets] = useState<Set<string>>(new Set());
  const [rows, setRows] = useState<Row[]>([]);
  // EZD-1206: the ticked option groups; they can be sent only while the 3D view can draw them.
  const [groups, setGroups] = useState<Set<string>>(new Set());
  const [allowance, setAllowance] = useState(false);
  const capturer = useSyncExternalStore(optionCapturer.subscribe, optionCapturer.get, optionCapturer.get);
  const [form, setForm] = useState<FinishForm | null>(null);
  const [catalog, setCatalog] = useState<CatalogPick[] | null>(null);
  const dragFrom = useRef<number | null>(null);

  useEffect(() => {
    let live = true;
    void fetchComposer(projectId, fetchImpl ? { fetchImpl } : undefined).then((r) => {
      if (!live) return;
      if (!r.ok) {
        setFailed(true);
        return;
      }
      const c = r.composer;
      setData(c);
      // EZD-1206 (assumptions EZD-1206 Settled "One send path"): opened by Send options to client, that group is ticked
      // with the client-ready renders of its options; otherwise no group is ticked and every render is.
      const asked = optionSendRequest.get();
      const opened = asked === null ? undefined : (c.optionGroups ?? []).find((g) => g.id === asked.groupId.toLowerCase());
      if (opened) {
        const ids = new Set(opened.optionIds.map((x) => x.toLowerCase()));
        setGroups(new Set([opened.id]));
        setRenders(new Set(c.renders.filter((x) => ids.has((c.renderOptions?.[x.id] ?? '').toLowerCase())).map((x) => x.id)));
      } else {
        setGroups(new Set());
        setRenders(new Set(c.renders.map((x) => x.id)));
      }
      const openedSheets = openedSet === null ? undefined : c.sets.find((s) => s.kind === openedSet.kind);
      setSheets(new Set(openedSheets ? openedSheets.sheets.map((s) => s.number) : []));
      setRows(c.offers.map((o) => ({ ...o, ticked: o.kind === 'edge_profile' })));
    });
    return () => {
      live = false;
    };
  }, [projectId, fetchImpl, attempt, openedSet]);

  const currentSet = data?.sets.find((s) => s.kind === setKind) ?? null;

  const value = useMemo<ComposerValue | null>(() => {
    if (data === null || currentSet === null) return null;
    const sheetList = currentSet.sheets.map((s) => s.number).filter((n) => sheets.has(n));
    return {
      ticks: {
        renders: data.renders.map((r) => r.id).filter((id) => renders.has(id)),
        sheets: sheetList,
        offers: rows.filter((r) => r.ticked).map((r) => r.id),
      },
      set: sheetList.length === 0 ? null : { kind: currentSet.kind, id: currentSet.id },
      optionGroups: capturer === null ? [] : (data.optionGroups ?? []).map((g) => g.id).filter((id) => groups.has(id)),
      ...(allowance && data.allowanceSummary === true ? { allowanceSummary: true as const } : {}),
    };
  }, [data, currentSet, renders, sheets, rows, groups, capturer, allowance]);

  useEffect(() => {
    onChange(value);
  }, [value, onChange]);

  if (failed) {
    return <InlineError message="office.send.composer.load_failed" onRetry={() => {
          setFailed(false);
          setAttempt((n) => n + 1);
        }} />;
  }
  if (data === null) {
    return (
      <div className={styles.composer} data-testid="send-composer" data-state="loading">
        <Skeleton width="100%" height="64px" />
      </div>
    );
  }

  const toggle = (set: Set<string>, id: string, on: boolean): Set<string> => {
    const next = new Set(set);
    if (on) next.add(id);
    else next.delete(id);
    return next;
  };

  const openForm = (row: Row | null) => {
    setForm(
      row === null
        ? { offerId: null, category: 'cabinets', label: t(CATEGORY_LABELS.cabinets), items: [], saving: false, failed: false }
        : { offerId: row.id, category: 'cabinets', label: row.label, items: row.items.map((i) => i.id), saving: false, failed: false },
    );
    if (catalog === null) {
      void fetchCatalog(projectId, fetchImpl ?? fetch).then((c) => {
        setCatalog(c ?? []);
        // An edited offer opens on its items' group.
        if (row !== null && c !== null) {
          const first = c.find((i) => i.id === row.items[0]?.id);
          if (first) setForm((f) => (f === null ? f : { ...f, category: first.category }));
        }
      });
    } else if (row !== null) {
      const first = catalog.find((i) => i.id === row.items[0]?.id);
      if (first) setForm((f) => (f === null ? f : { ...f, category: first.category }));
    }
  };

  const saveForm = async () => {
    if (form === null || form.saving) return;
    const label = form.label.trim();
    if (label === '' || form.items.length === 0) return;
    setForm({ ...form, saving: true, failed: false });
    const r = await saveFinishOffer(
      projectId,
      { offerId: form.offerId, label, items: form.items },
      fetchImpl ? { fetchImpl } : undefined,
    );
    if (!r.ok) {
      setForm({ ...form, saving: false, failed: true });
      return;
    }
    const names = new Map((catalog ?? []).map((i) => [i.id, i.name]));
    const items = r.offer.items.map((id) => ({ id, name: names.get(id) ?? '' }));
    setRows((list) => {
      const at = list.findIndex((x) => x.id === r.offer.id);
      const row: Row = { id: r.offer.id, kind: 'finish', label: r.offer.label, items, ticked: true };
      if (at < 0) return [...list, row];
      const next = [...list];
      next[at] = { ...row, ticked: list[at]!.ticked };
      return next;
    });
    setForm(null);
  };

  const removeOffer = async (id: string) => {
    const r = await deleteFinishOffer(projectId, id, fetchImpl ? { fetchImpl } : undefined);
    if (r.ok) setRows((list) => list.filter((x) => x.id !== id));
  };

  const formItems = (catalog ?? []).filter((i) => form !== null && i.category === form.category);

  return (
    <div className={styles.composer} data-testid="send-composer" data-state="ready">
      <fieldset className={styles.group} disabled={readOnly}>
        <legend className={styles.groupTitle}>{t('office.send.composer.renders')}</legend>
        {data.renders.length === 0 ? (
          <p className={styles.empty}>{t('office.send.composer.no_renders')}</p>
        ) : (
          <ul className={styles.tickList} data-testid="send-renders">
            {data.renders.map((r) => (
              <li key={r.id}>
                <label className={`${styles.tick} ${touch.target}`}>
                  <input
                    type="checkbox"
                    className={styles.tickInput}
                    data-testid="send-render"
                    data-id={r.id}
                    checked={renders.has(r.id)}
                    onChange={(e) => setRenders((s) => toggle(s, r.id, e.target.checked))}
                  />
                  <span className={styles.tickBox} aria-hidden="true">
                    <Icon name="check" size={14} />
                  </span>
                  <span>{[r.code, r.name].filter(Boolean).join(' · ')}</span>
                </label>
              </li>
            ))}
          </ul>
        )}
      </fieldset>

      {(data.optionGroups ?? []).length > 0 ? (
        <fieldset className={styles.group} disabled={readOnly}>
          <legend className={styles.groupTitle}>{t('office.send.composer.options')}</legend>
          <ul className={styles.tickList} data-testid="send-option-groups">
            {(data.optionGroups ?? []).map((g) => (
              <li key={g.id}>
                <label className={`${styles.tick} ${touch.target}`}>
                  <input
                    type="checkbox"
                    className={styles.tickInput}
                    data-testid="send-option-group"
                    data-id={g.id}
                    disabled={capturer === null}
                    checked={capturer !== null && groups.has(g.id)}
                    onChange={(e) => setGroups((x) => toggle(x, g.id, e.target.checked))}
                  />
                  <span className={styles.tickBox} aria-hidden="true">
                    <Icon name="check" size={14} />
                  </span>
                  <span>{t('office.send.composer.option_group', { group: g.name, labels: g.labels.join(', ') })}</span>
                </label>
              </li>
            ))}
          </ul>
          {capturer === null ? (
            <p className={styles.empty} data-testid="send-options-need-3d">
              {t('office.send.composer.options_need_3d')}
            </p>
          ) : null}
        </fieldset>
      ) : null}

      <fieldset className={styles.group} disabled={readOnly}>
        <legend className={styles.groupTitle}>{t('office.send.composer.sheets')}</legend>
        <select
          data-testid="send-set"
          className={`${styles.select} ${touch.target}`}
          aria-label={t('office.send.composer.set')}
          value={setKind}
          onChange={(e) => {
            setSetKind(e.target.value === 'client' ? 'client' : 'permit');
            setSheets(new Set());
          }}
        >
          <option value="permit">{t('office.sheets.set.permit')}</option>
          <option value="client">{t('office.sheets.set.client')}</option>
        </select>
        <ul className={`${styles.tickList} ${styles.sheetGrid}`} data-testid="send-sheets">
          {(currentSet?.sheets ?? []).map((s) => (
            <li key={s.number}>
              <label className={`${styles.tick} ${touch.target}`}>
                <input
                  type="checkbox"
                  className={styles.tickInput}
                  data-testid="send-sheet"
                  data-number={s.number}
                  checked={sheets.has(s.number)}
                  onChange={(e) => setSheets((x) => toggle(x, s.number, e.target.checked))}
                />
                <span className={styles.tickBox} aria-hidden="true">
                  <Icon name="check" size={14} />
                </span>
                <span>{`${s.number} ${s.title}`}</span>
              </label>
            </li>
          ))}
        </ul>
      </fieldset>

      <fieldset className={styles.group} disabled={readOnly}>
        <legend className={styles.groupTitle}>{t('office.send.composer.selections')}</legend>
        {rows.length === 0 ? <p className={styles.empty}>{t('office.send.composer.no_selections')}</p> : null}
        <ol className={styles.tickList} data-testid="send-offers">
          {rows.map((r, i) => (
            <li
              key={r.id}
              data-testid="send-offer-row"
              data-id={r.id}
              className={styles.offerRow}
              draggable={!readOnly}
              onDragStart={(e) => {
                dragFrom.current = i;
                e.dataTransfer.effectAllowed = 'move';
              }}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const from = dragFrom.current;
                dragFrom.current = null;
                if (from !== null) setRows((list) => moveItem(list, from, i));
              }}
            >
              {/* EZD-2134: the handle takes focus; ArrowUp / ArrowDown move the row and the focus stays on it. */}
              <button
                type="button"
                className={`${styles.handle} ${handle.handleButton} ${touch.target}`}
                data-testid="send-offer-handle"
                data-handle-for={r.id}
                aria-label={t('office.send.composer.move', { label: r.label })}
                title={t('office.send.composer.drag')}
                onKeyDown={(e) => {
                  if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
                  e.preventDefault();
                  const to = arrowTarget(e.key, i, rows.length);
                  if (to === null) return;
                  const list = e.currentTarget.closest('ol');
                  setRows((all) => moveItem(all, i, to));
                  requestAnimationFrame(() => restoreHandleFocus(list, r.id, document.activeElement, document.body));
                }}
              >
                ⋮⋮
              </button>
              <label className={`${styles.tick} ${touch.target}`}>
                <input
                  type="checkbox"
                  className={styles.tickInput}
                  data-testid="send-offer"
                  checked={r.ticked}
                  onChange={(e) =>
                    setRows((list) => list.map((x) => (x.id === r.id ? { ...x, ticked: e.target.checked } : x)))
                  }
                />
                <span className={styles.tickBox} aria-hidden="true">
                  <Icon name="check" size={14} />
                </span>
                <span>
                  <span className={styles.offerLabel}>{r.label}</span>
                  <span className={styles.offerItems}>{r.items.map((x) => x.name).join(', ')}</span>
                </span>
              </label>
              <span className={styles.rowActions}>
                <button
                  type="button"
                  className={`${styles.iconButton} ${touch.target}`}
                  data-testid="send-offer-up"
                  aria-label={t('office.send.composer.move_up', { label: r.label })}
                  disabled={i === 0}
                  onClick={() => setRows((list) => moveItem(list, i, i - 1))}
                >
                  ↑
                </button>
                <button
                  type="button"
                  className={`${styles.iconButton} ${touch.target}`}
                  data-testid="send-offer-down"
                  aria-label={t('office.send.composer.move_down', { label: r.label })}
                  disabled={i === rows.length - 1}
                  onClick={() => setRows((list) => moveItem(list, i, i + 1))}
                >
                  ↓
                </button>
                {r.kind === 'finish' ? (
                  <>
                    <button
                      type="button"
                      className={`${styles.textButton} ${touch.target}`}
                      data-testid="send-offer-edit"
                      onClick={() => openForm(r)}
                    >
                      {t('office.send.composer.edit')}
                    </button>
                    <button
                      type="button"
                      className={`${styles.textButton} ${touch.target}`}
                      data-testid="send-offer-remove"
                      onClick={() => void removeOffer(r.id)}
                    >
                      {t('office.send.composer.remove')}
                    </button>
                  </>
                ) : null}
              </span>
            </li>
          ))}
        </ol>
        {form === null ? (
          <button
            type="button"
            className={`${styles.textButton} ${touch.target}`}
            data-testid="send-add-finish"
            onClick={() => openForm(null)}
          >
            {t('office.send.composer.add_finish')}
          </button>
        ) : (
          <div className={styles.finishForm} data-testid="send-finish-form">
            <label className={styles.field}>
              {t('office.send.composer.group')}
              <select
                data-testid="send-finish-group"
                className={`${styles.select} ${touch.target}`}
                value={form.category}
                onChange={(e) => {
                  const category = e.target.value as CatalogCategory;
                  const wasDefault = form.label === t(CATEGORY_LABELS[form.category]);
                  setForm({
                    ...form,
                    category,
                    items: [],
                    label: wasDefault || form.label.trim() === '' ? t(CATEGORY_LABELS[category]) : form.label,
                  });
                }}
              >
                {CATALOG_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {t(CATEGORY_LABELS[c])}
                  </option>
                ))}
              </select>
            </label>
            <label className={styles.field}>
              {t('office.send.composer.label')}
              <input
                data-testid="send-finish-label"
                className={styles.input}
                type="text"
                maxLength={FINISH_LABEL_MAX}
                value={form.label}
                onChange={(e) => setForm({ ...form, label: e.target.value })}
              />
            </label>
            <p className={styles.fieldNote}>{t('office.send.composer.items', { max: FINISH_ITEMS_MAX })}</p>
            {catalog === null ? (
              <Skeleton width="100%" height="40px" />
            ) : formItems.length === 0 ? (
              <p className={styles.empty}>{t('office.send.composer.no_items')}</p>
            ) : (
              <ul className={styles.tickList} data-testid="send-finish-items">
                {formItems.map((item) => {
                  const on = form.items.includes(item.id);
                  return (
                    <li key={item.id}>
                      <label className={`${styles.tick} ${touch.target}`}>
                        <input
                          type="checkbox"
                          className={styles.tickInput}
                          data-testid="send-finish-item"
                          data-id={item.id}
                          checked={on}
                          disabled={!on && form.items.length >= FINISH_ITEMS_MAX}
                          onChange={(e) =>
                            setForm({
                              ...form,
                              items: e.target.checked
                                ? [...form.items, item.id]
                                : form.items.filter((x) => x !== item.id),
                            })
                          }
                        />
                        <span className={styles.tickBox} aria-hidden="true">
                          <Icon name="check" size={14} />
                        </span>
                        <span>{item.name}</span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            )}
            {form.failed ? (
              <p role="alert" className={styles.error}>
                {t('office.send.composer.finish_failed')}
              </p>
            ) : null}
            <div className={styles.formActions}>
              <StateButton data-testid="send-finish-cancel" onClick={() => setForm(null)}>
                {t('common.cancel')}
              </StateButton>
              <StateButton
                data-testid="send-finish-save"
                variant="primary"
                disabled={form.saving || form.label.trim() === '' || form.items.length === 0}
                onClick={() => void saveForm()}
              >
                {t('office.send.composer.save')}
              </StateButton>
            </div>
          </div>
        )}
      </fieldset>

      {data?.allowanceSummary === true ? (
        <label className={`${styles.tick} ${touch.target}`}>
          <input
            type="checkbox"
            className={styles.tickInput}
            data-testid="send-allowance-summary"
            checked={allowance}
            disabled={readOnly}
            onChange={(e) => setAllowance(e.target.checked)}
          />
          <span className={styles.tickBox} aria-hidden="true">
            <Icon name="check" size={14} />
          </span>
          <span>{t('office.send.composer.allowance_summary')}</span>
        </label>
      ) : null}
    </div>
  );
}
