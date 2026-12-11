'use client';

// EZD-131 (S15h Layout, Controls, States, Decisions 1; mockup S15hLibraries; AC-EZD-131-1): the Settings >
// Libraries tabs. Each tab lists its library_item kind (Details: detail records, which arrive with S10) and
// shows its empty state until its own ticket adds items. Search filters the current tab. The inspector shows
// the selected item: abbreviations are added, edited and deleted here; saved groups are renamed or deleted.
// EZD-714 (S15h Tab: Notes): notes are added, edited and deleted; the tab shows general notes and code notes
// for one project type at a time (All by default), in the order a set prints them. Offline the page is
// read-only, with the offline note (EZD-1709a).
// EZD-1408 (S15h Tab: Field task templates; Permissions): the Field task templates tab is its own editor
// (TaskTemplates). With Edit field tasks and no Libraries switch (onlyTemplates) it is the only tab.
// EZD-706 (S15h Tab: Symbols + abbreviations "Full symbol and abbreviation library ... Read-only system set;
// abbreviations may be added"; Decision 1): under the company abbreviations, the system symbols and abbreviations
// (@ezdraft/geometry SYSTEM_SYMBOLS, SYSTEM_ABBREVIATIONS), read-only, filtered by the same search. Their names are
// sheet text, English only (S13 Decision 7).
// EZD-817 (S15h Tabs Details, Hatches, Parts; Validation & warnings; vault/build/assumptions/EZD-817.md Settled rows):
// Parts are added, edited (name, size) and deleted; custom hatches are added, edited (name, pattern family, angle,
// spacing on paper) and deleted, above the read-only standard set; the Details tab is its own list (LibraryDetails).
// Deleting a part, hatch or detail first asks how many projects hold copies and says so in the confirm; copies stay
// unchanged.
import { useCallback, useState, type ReactElement } from 'react';
import { SYSTEM_ABBREVIATIONS, SYSTEM_SYMBOLS } from '@ezdraft/geometry';
import {
  CREATABLE_KINDS,
  EDITABLE_KINDS,
  HATCH_FAMILIES,
  LIBRARY_TABS,
  NEW_HATCH,
  STANDARD_HATCHES,
  NOTE_GROUPS,
  NOTE_PROJECT_TYPES,
  checkHatchDraft,
  checkLibraryDraft,
  checkNoteDraft,
  checkPartDraft,
  matchesSearch,
  notesFor,
  type HatchFamily,
  type LibraryCode,
  type LibraryItem,
  type LibraryKind,
  type LibraryTab,
  type LibraryTabId,
  type NoteFilter,
  type NoteGroup,
  type NoteProjectType,
} from '../../../lib/libraries/libraries';
import { useT } from '../../../lib/messages';
import { useOnline } from '../../../lib/network';
import type { MessageKey } from '../../../server/messages/catalog';
import { Icon } from '../../icon/Icon';
import { EmptyState } from '../../states/EmptyState';
import { OfflineBanner } from '../../states/OfflineBanner';
import { AsyncView } from '../../states/AsyncView';
import { useConfirm } from '../../states/ConfirmProvider';
import { Skeleton, SkeletonGroup } from '../../states/Skeleton';
import { StateButton } from '../../states/StateButton';
import styles from './Libraries.module.css';
import { TaskTemplates } from './TaskTemplates';
import { LibraryDetails, usageCount } from './LibraryDetails';

// EZD-817: the kinds this page adds, and each one's Add and New labels.
type NewKind = 'abbreviation' | 'note' | 'part' | 'hatch';
const ADD_LABEL: Record<NewKind, MessageKey> = {
  abbreviation: 'office.libraries.add_abbreviation',
  note: 'office.libraries.add_note',
  part: 'office.libraries.add_part',
  hatch: 'office.libraries.add_hatch',
};
const NEW_TITLE: Record<NewKind, MessageKey> = {
  abbreviation: 'office.libraries.new_abbreviation',
  note: 'office.libraries.new_note',
  part: 'office.libraries.new_part',
  hatch: 'office.libraries.new_hatch',
};
// A typed number; blank is not a number.
const numberOf = (v: string): number => (v.trim() === '' ? Number.NaN : Number(v));

type Selection = { mode: 'none' } | { mode: 'new'; kind: NewKind } | { mode: 'item'; id: string };

const projectTypeLabel = (p: NoteProjectType): MessageKey => `office.new_project.type_${p}`;

// Server codes the inspector shows under its fields; anything else is the generic save failure.
const FIELD_CODES: ReadonlySet<string> = new Set<LibraryCode | 'library_abbreviation_taken'>([
  'library_name_required',
  'library_name_too_long',
  'library_meaning_required',
  'library_meaning_too_long',
  'library_abbreviation_taken',
  'library_note_required',
  'library_note_too_long',
  'library_note_project_type_required',
  'library_part_size_too_long',
  'library_hatch_angle_invalid',
  'library_hatch_spacing_invalid',
]);

export type LibrariesPanelProps = { initialTab?: LibraryTabId; onlyTemplates?: boolean };

export function LibrariesPanel({
  initialTab = 'notes',
  onlyTemplates = false,
}: LibrariesPanelProps) {
  const t = useT();
  const online = useOnline();
  const [tabId, setTabId] = useState<LibraryTabId>(initialTab);
  const [q, setQ] = useState('');
  const [tick, setTick] = useState(0);
  const [items, setItems] = useState<LibraryItem[]>([]);
  const [selection, setSelection] = useState<Selection>({ mode: 'none' });
  const [noteFilter, setNoteFilter] = useState<NoteFilter>('all');
  const tabs = onlyTemplates ? LIBRARY_TABS.filter((x) => x.id === 'task_templates') : LIBRARY_TABS;
  const tab = tabs.find((x) => x.id === tabId) ?? tabs[0];
  const isTemplates = tab.id === 'task_templates';
  const isDetails = tab.id === 'details';

  const load = useCallback(
    async (signal: AbortSignal): Promise<LibraryItem[]> => {
      if (tab.kind === null || tab.kind === 'task_template') {
        setItems([]);
        return [];
      }
      const res = await fetch(`/api/settings/libraries?kind=${tab.kind}`, {
        cache: 'no-store',
        credentials: 'same-origin',
        signal,
      });
      if (res.status !== 200) throw new Error('libraries_load_failed');
      const data = (await res.json()) as { items: LibraryItem[] };
      setItems(data.items);
      return data.items;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- tick reloads the tab after a write
    [tab.kind, tick],
  );

  const openTab = (next: LibraryTab) => {
    setTabId(next.id);
    setQ('');
    setNoteFilter('all');
    setSelection({ mode: 'none' });
  };

  const term = q.trim();
  // Field task templates are one per room type, made by saving one (TaskTemplates); no Add button.
  const canCreate =
    tab.kind !== null && tab.kind !== 'task_template' && CREATABLE_KINDS.includes(tab.kind);
  const newKind: NewKind =
    tab.kind === 'note' || tab.kind === 'part' || tab.kind === 'hatch' ? tab.kind : 'abbreviation';
  const addLabel: MessageKey = ADD_LABEL[newKind];
  const startNew = () => setSelection({ mode: 'new', kind: newKind });

  const row = (item: LibraryItem) => {
    const on = selection.mode === 'item' && selection.id === item.id;
    return (
      <li key={item.id}>
        <button
          type="button"
          data-testid="library-row"
          data-item-id={item.id}
          aria-pressed={on}
          className={on ? `${styles.row} ${styles.rowOn}` : styles.row}
          onClick={() => setSelection({ mode: 'item', id: item.id })}
        >
          <span
            data-testid="library-row-name"
            className={item.kind === 'note' ? styles.rowNote : styles.rowName}
          >
            {item.name}
          </span>
          {item.meaning !== null ? (
            <span data-testid="library-row-meaning" className={styles.rowMeaning}>
              {item.meaning}
            </span>
          ) : null}
          {item.part !== undefined ? (
            <span data-testid="library-row-size" className={styles.rowMeaning}>
              {item.part.size}
            </span>
          ) : null}
          {item.hatch !== undefined ? (
            <span data-testid="library-row-look" className={styles.rowMeaning}>
              {t('office.libraries.hatch_look', {
                family: t(`office.libraries.hatch_family.${item.hatch.family}`),
                angle: item.hatch.angle,
                spacing: item.hatch.spacing,
              })}
            </span>
          ) : null}
        </button>
      </li>
    );
  };

  // EZD-714: the Notes tab, general notes then code notes for the chosen project type.
  const notesBody = (shown: LibraryItem[]) => (
    <div data-testid="notes-body" className={styles.notes}>
      <div
        role="radiogroup"
        aria-label={t('office.libraries.notes_filter')}
        className={styles.chips}
      >
        {(['all', ...NOTE_PROJECT_TYPES] as NoteFilter[]).map((f) => (
          <button
            key={f}
            type="button"
            role="radio"
            data-testid="notes-filter"
            data-filter={f}
            aria-checked={noteFilter === f}
            className={noteFilter === f ? `${styles.chip} ${styles.chipOn}` : styles.chip}
            onClick={() => setNoteFilter(f)}
          >
            {f === 'all' ? t('office.libraries.notes_filter.all') : t(projectTypeLabel(f))}
          </button>
        ))}
      </div>
      {NOTE_GROUPS.map((g) => {
        const list = notesFor(shown, noteFilter, g);
        return (
          <section key={g} data-testid="notes-group" data-group={g} className={styles.group}>
            <h3 className={styles.groupHead}>
              {t(`office.libraries.notes_heading.${g}`)}
              <span className={styles.groupCount}>{list.length}</span>
            </h3>
            {list.length === 0 ? (
              <EmptyState className={styles.groupEmpty}>
                {t('office.libraries.notes_group_empty')}
              </EmptyState>
            ) : (
              <ul data-testid="libraries-list" className={styles.list}>
                {list.map(row)}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
  const selected =
    selection.mode === 'item' ? (items.find((i) => i.id === selection.id) ?? null) : null;

  // EZD-706: the read-only system set on the Symbols + abbreviations tab.
  const systemBody = (): ReactElement => {
    const has = (...texts: string[]) =>
      term === '' || texts.some((x) => x.toLowerCase().includes(term.toLowerCase()));
    const symbols = SYSTEM_SYMBOLS.filter((s) => has(s.label));
    const abbreviations = SYSTEM_ABBREVIATIONS.filter((a) => has(a.name, a.meaning));
    return (
      <div data-testid="libraries-system" className={styles.notes}>
        <p className={styles.groupEmpty}>{t('office.libraries.system_read_only')}</p>
        <section data-testid="system-symbols" className={styles.group}>
          <h3 className={styles.groupHead}>
            {t('office.libraries.system_symbols')}
            <span className={styles.groupCount}>{symbols.length}</span>
          </h3>
          <ul className={styles.list}>
            {symbols.map((s) => (
              <li key={s.id} data-testid="system-symbol" data-symbol={s.id} className={styles.row}>
                <span className={styles.rowName}>{s.label}</span>
              </li>
            ))}
          </ul>
        </section>
        <section data-testid="system-abbreviations" className={styles.group}>
          <h3 className={styles.groupHead}>
            {t('office.libraries.system_abbreviations')}
            <span className={styles.groupCount}>{abbreviations.length}</span>
          </h3>
          <ul className={styles.list}>
            {abbreviations.map((a) => (
              <li key={a.name} data-testid="system-abbreviation" className={styles.row}>
                <span className={styles.rowName}>{a.name}</span>
                <span className={styles.rowMeaning}>{a.meaning}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    );
  };

  // EZD-817: the read-only standard hatches under the company's custom ones, filtered by the same search.
  const standardHatchesBody = (): ReactElement => {
    const shown = STANDARD_HATCHES.filter(
      (h) =>
        term === '' || t(`office.libraries.hatch.${h}`).toLowerCase().includes(term.toLowerCase()),
    );
    return (
      <section data-testid="standard-hatches" className={styles.group}>
        <h3 className={styles.groupHead}>
          {t('office.libraries.standard_hatches')}
          <span className={styles.groupCount}>{shown.length}</span>
        </h3>
        <p className={styles.readOnlyNote}>{t('office.libraries.standard_read_only')}</p>
        <ul className={styles.list}>
          {shown.map((h) => (
            <li key={h} data-testid="standard-hatch" data-hatch={h} className={styles.row}>
              <span className={styles.rowName}>{t(`office.libraries.hatch.${h}`)}</span>
            </li>
          ))}
        </ul>
      </section>
    );
  };

  const body = (data: LibraryItem[]) => {
    if (tab.id === 'hatches') {
      return (
        <>
          <h3 className={styles.groupHead}>{t('office.libraries.custom_hatches')}</h3>
          {companyBody(data)}
        </>
      );
    }
    if (tab.id !== 'symbols') return companyBody(data);
    return (
      <>
        <h3 className={styles.groupHead}>{t('office.libraries.company_abbreviations')}</h3>
        {companyBody(data)}
        {systemBody()}
      </>
    );
  };

  const companyBody = (data: LibraryItem[]) => {
    if (data.length === 0) {
      return (
        <EmptyState
          as="div"
          data-testid="libraries-empty"
          data-tab={tab.id}
          className={styles.empty}
        >
          {t(tab.empty)}
          {canCreate ? (
            <StateButton
              data-testid="libraries-empty-add"
              variant="primary"
              disabled={!online}
              onClick={startNew}
            >
              {t(addLabel)}
            </StateButton>
          ) : null}
        </EmptyState>
      );
    }
    const shown = data.filter((i) => matchesSearch(i, term));
    if (shown.length === 0) {
      return (
        <EmptyState as="div" data-testid="libraries-no-match" className={styles.empty}>
          {t('office.libraries.no_match', { query: term })}
        </EmptyState>
      );
    }
    if (tab.kind === 'note') return notesBody(shown);
    return (
      <ul data-testid="libraries-list" className={styles.list}>
        {shown.map(row)}
      </ul>
    );
  };

  const afterWrite = (next: Selection) => {
    setSelection(next);
    setTick((n) => n + 1);
  };

  return (
    <div data-testid="libraries-panel" className={styles.panel}>
      <div className={styles.head}>
        <div
          role="tablist"
          aria-label={t('office.settings.section.libraries')}
          className={styles.tabs}
        >
          {tabs.map((x) => (
            <button
              key={x.id}
              type="button"
              role="tab"
              data-testid="libraries-tab"
              data-tab={x.id}
              aria-selected={x.id === tab.id}
              className={x.id === tab.id ? `${styles.tab} ${styles.tabOn}` : styles.tab}
              onClick={() => openTab(x)}
            >
              {t(x.label)}
            </button>
          ))}
        </div>
        <div className={styles.tools}>
          <label className={styles.search}>
            <Icon name="search" size={17} />
            <input
              data-testid="libraries-search"
              className={styles.searchInput}
              aria-label={t(tab.search)}
              placeholder={t(tab.search)}
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </label>
          {canCreate ? (
            <StateButton
              data-testid="libraries-add"
              variant="primary"
              compact
              disabled={!online}
              onClick={startNew}
            >
              <Icon name="add" size={17} />
              {t(addLabel)}
            </StateButton>
          ) : null}
        </div>
      </div>
      {/* EZD-1709a (S15h States "offline read-only"; Q-0790): the offline note, as on the other Settings pages. */}
      {online ? null : (
        <div data-testid="libraries-offline">
          <OfflineBanner message="office.libraries.offline" />
        </div>
      )}
      {isTemplates ? (
        <TaskTemplates online={online} query={q} />
      ) : isDetails ? (
        <LibraryDetails online={online} query={q} />
      ) : (
        <div className={styles.columns}>
          <div data-testid="libraries-body" role="tabpanel" className={styles.body}>
            <AsyncView
              key={tab.id}
              load={load}
              skeleton={
                <SkeletonGroup count={4}>
                  <Skeleton height="36px" />
                </SkeletonGroup>
              }
              errorMessage="office.libraries.load_failed"
            >
              {body}
            </AsyncView>
            {/* EZD-817: the standard set is code, shown while the custom hatches load too. */}
            {tab.id === 'hatches' ? standardHatchesBody() : null}
          </div>
          <aside data-testid="library-inspector" className={styles.inspector}>
            {selection.mode === 'new' ? (
              <ItemForm
                key={`new-${selection.kind}`}
                item={null}
                newKind={selection.kind}
                online={online}
                onCancel={() => setSelection({ mode: 'none' })}
                onSaved={(item) => afterWrite({ mode: 'item', id: item.id })}
                onDeleted={() => afterWrite({ mode: 'none' })}
              />
            ) : selected !== null ? (
              <ItemForm
                key={selected.id + selected.updatedAt}
                item={selected}
                newKind={newKind}
                online={online}
                onCancel={() => setSelection({ mode: 'none' })}
                onSaved={(item) => afterWrite({ mode: 'item', id: item.id })}
                onDeleted={() => afterWrite({ mode: 'none' })}
              />
            ) : (
              <EmptyState data-testid="library-inspector-empty" className={styles.inspectorEmpty}>
                {t('office.libraries.inspector_empty')}
              </EmptyState>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}

type ItemFormProps = {
  // null: a new item of newKind.
  item: LibraryItem | null;
  newKind: NewKind;
  online: boolean;
  onCancel: () => void;
  onSaved: (item: LibraryItem) => void;
  onDeleted: () => void;
};

function ItemForm({ item, newKind, online, onCancel, onSaved, onDeleted }: ItemFormProps) {
  const t = useT();
  const ask = useConfirm();
  const kind: LibraryKind = item?.kind ?? newKind;
  const editable = EDITABLE_KINDS.includes(kind);
  const hasMeaning = kind === 'abbreviation';
  const isNote = kind === 'note';
  const isPart = kind === 'part';
  const isHatch = kind === 'hatch';
  const [name, setName] = useState(item?.name ?? '');
  const [size, setSize] = useState(item?.part?.size ?? '');
  const [family, setFamily] = useState<HatchFamily>(item?.hatch?.family ?? NEW_HATCH.family);
  const [angle, setAngle] = useState(String(item?.hatch?.angle ?? NEW_HATCH.angle));
  const [spacing, setSpacing] = useState(String(item?.hatch?.spacing ?? NEW_HATCH.spacing));
  const [meaning, setMeaning] = useState(item?.meaning ?? '');
  const [group, setGroup] = useState<NoteGroup>(item?.note?.group ?? 'general');
  const [projectTypes, setProjectTypes] = useState<NoteProjectType[]>(
    item?.note?.projectTypes ?? [...NOTE_PROJECT_TYPES],
  );
  const [problem, setProblem] = useState<MessageKey | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    const code = isNote
      ? checkNoteDraft(name, projectTypes)
      : isPart
        ? checkPartDraft(name, size)
        : isHatch
          ? checkHatchDraft(name, numberOf(angle), numberOf(spacing))
          : checkLibraryDraft({ name, meaning: hasMeaning ? meaning : null });
    if (code !== null) {
      setProblem(`error.${code}` as MessageKey);
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      const body = isNote
        ? { text: name, group, projectTypes }
        : isPart
          ? { name, size }
          : isHatch
            ? { name, family, angle: numberOf(angle), spacing: numberOf(spacing) }
            : hasMeaning
              ? { name, meaning }
              : { name };
      const res = await fetch(
        item === null ? '/api/settings/libraries' : `/api/settings/libraries/${item.id}`,
        {
          method: item === null ? 'POST' : 'PATCH',
          credentials: 'same-origin',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(item === null ? { kind, ...body } : body),
        },
      );
      const json = (await res.json().catch(() => null)) as {
        item?: LibraryItem;
        error?: { code?: string };
      } | null;
      if ((res.status === 200 || res.status === 201) && json?.item) {
        onSaved(json.item);
        return;
      }
      const errCode = json?.error?.code ?? '';
      setProblem(
        FIELD_CODES.has(errCode)
          ? (`error.${errCode}` as MessageKey)
          : 'office.libraries.save_failed',
      );
    } catch {
      setProblem('office.libraries.save_failed');
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (item === null) return;
    // EZD-817: a part or hatch placed in projects says how many hold copies (S15h Validation & warnings).
    let count = 0;
    if (isPart || isHatch) {
      const n = await usageCount(kind as 'part' | 'hatch', item.id);
      if (n === null) {
        setProblem('office.libraries.delete_failed');
        return;
      }
      count = n;
    }
    const choice = await ask({
      title: 'office.libraries.delete_title',
      message: count > 0 ? 'office.libraries.delete_used' : 'office.libraries.delete_message',
      params: { name: isNote ? t('office.libraries.this_note') : item.name, count },
      confirmLabel: 'office.libraries.delete',
      tone: 'danger',
    });
    if (choice !== 'confirm') return;
    setBusy(true);
    setProblem(null);
    try {
      const res = await fetch(`/api/settings/libraries/${item.id}`, {
        method: 'DELETE',
        credentials: 'same-origin',
      });
      if (res.status === 200) {
        onDeleted();
        return;
      }
      setProblem('office.libraries.delete_failed');
    } catch {
      setProblem('office.libraries.delete_failed');
    } finally {
      setBusy(false);
    }
  };

  const title =
    item === null
      ? t(NEW_TITLE[newKind])
      : isNote
        ? t(`office.libraries.note_group.${group}`)
        : item.name;
  const nameLabel = hasMeaning
    ? 'office.libraries.field_abbreviation'
    : 'office.libraries.field_name';
  const toggleType = (p: NoteProjectType) =>
    setProjectTypes((cur) =>
      cur.includes(p)
        ? cur.filter((x) => x !== p)
        : NOTE_PROJECT_TYPES.filter((x) => x === p || cur.includes(x)),
    );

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
          {title}
        </h2>
        <span className={styles.inspectorKind}>{t(`office.libraries.kind.${kind}`)}</span>
      </div>
      {isNote ? (
        <>
          <label className={styles.field}>
            {t('office.libraries.field_note')}
            <textarea
              data-testid="library-field-note"
              className={`${styles.input} ${styles.textarea}`}
              value={name}
              rows={5}
              readOnly={!editable}
              autoFocus={item === null}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label className={styles.field}>
            {t('office.libraries.field_note_group')}
            <select
              data-testid="library-field-group"
              className={styles.input}
              value={group}
              disabled={!editable}
              onChange={(e) => setGroup(e.target.value as NoteGroup)}
            >
              {NOTE_GROUPS.map((g) => (
                <option key={g} value={g}>
                  {t(`office.libraries.note_group.${g}`)}
                </option>
              ))}
            </select>
          </label>
          <fieldset className={styles.fieldset}>
            <legend className={styles.legend}>{t('office.libraries.field_project_types')}</legend>
            {NOTE_PROJECT_TYPES.map((p) => (
              <label key={p} className={styles.check}>
                <input
                  type="checkbox"
                  data-testid="library-field-project-type"
                  data-type={p}
                  checked={projectTypes.includes(p)}
                  disabled={!editable}
                  onChange={() => toggleType(p)}
                />
                {t(projectTypeLabel(p))}
              </label>
            ))}
          </fieldset>
        </>
      ) : (
        <label className={styles.field}>
          {t(nameLabel)}
          <input
            data-testid="library-field-name"
            className={styles.input}
            value={name}
            readOnly={!editable}
            autoFocus={item === null}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
      )}
      {isPart ? (
        <label className={styles.field}>
          {t('office.libraries.field_size')}
          <input
            data-testid="library-field-size"
            className={styles.input}
            value={size}
            onChange={(e) => setSize(e.target.value)}
          />
        </label>
      ) : null}
      {isHatch ? (
        <>
          <label className={styles.field}>
            {t('office.libraries.field_family')}
            <select
              data-testid="library-field-family"
              className={styles.input}
              value={family}
              onChange={(e) => setFamily(e.target.value as HatchFamily)}
            >
              {HATCH_FAMILIES.map((f) => (
                <option key={f} value={f}>
                  {t(`office.libraries.hatch_family.${f}`)}
                </option>
              ))}
            </select>
          </label>
          <label className={styles.field}>
            {t('office.libraries.field_angle')}
            <input
              data-testid="library-field-angle"
              className={styles.input}
              inputMode="numeric"
              value={angle}
              onChange={(e) => setAngle(e.target.value)}
            />
          </label>
          <label className={styles.field}>
            {t('office.libraries.field_spacing')}
            <input
              data-testid="library-field-spacing"
              className={styles.input}
              inputMode="decimal"
              value={spacing}
              onChange={(e) => setSpacing(e.target.value)}
            />
          </label>
        </>
      ) : null}
      {hasMeaning ? (
        <label className={styles.field}>
          {t('office.libraries.field_meaning')}
          <input
            data-testid="library-field-meaning"
            className={styles.input}
            value={meaning}
            readOnly={!editable}
            onChange={(e) => setMeaning(e.target.value)}
          />
        </label>
      ) : null}
      {problem !== null ? (
        <p data-testid="library-form-error" role="alert" className={styles.error}>
          {t(problem)}
        </p>
      ) : null}
      {editable ? (
        <div className={styles.actions}>
          {item === null ? (
            <StateButton data-testid="library-cancel" onClick={onCancel} disabled={busy}>
              {t('office.libraries.cancel')}
            </StateButton>
          ) : (
            <StateButton
              data-testid="library-delete"
              variant="danger"
              disabled={!online || busy}
              onClick={() => void remove()}
            >
              {t('office.libraries.delete')}
            </StateButton>
          )}
          <StateButton
            data-testid="library-save"
            type="submit"
            variant="primary"
            disabled={!online || busy}
          >
            {t('office.libraries.save')}
          </StateButton>
        </div>
      ) : null}
    </form>
  );
}
