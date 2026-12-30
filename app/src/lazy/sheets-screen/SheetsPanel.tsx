'use client';
// EZD-702a (S13 Layout "Left panel: set selector; sheet list grouped Architectural / Electrical / Renderings; Add
// sheet; legend"; S13 Controls "Set selector", "Sheet row", "Add sheet"; board S13Sheets left panel;
// AC-EZD-702a-1): a row opens its sheet. The set selector switches between the Permit set and the Client set and
// shows the sheet count, size and revision. Add sheet (Edit model and the edit lock) opens the type picker; its types
// are shown but cannot be picked until sheets are stored objects (vault/build/assumptions.md EZD-702a).
// EZD-711 (S13 Controls "Property appraiser import ... Title block tool or checklist row ... Edit model"): with no
// sheet rail or issue checklist built yet, the panel carries a Property appraiser import button under Add sheet (Edit
// model and the edit lock, as Add sheet); saving reloads the sets, so the title block shows the confirmed owner and PCN
// (vault/build/assumptions.md EZD-711).
// EZD-703: the open sheet's viewport tool (ViewportTool) at the end of the sheet list, inside its scroll, so it never
// covers a sheet row on a short screen (EZD-1980).
// EZD-718 (board S13Sheets "Δ1", legend "Clouded in Rev 1"): a permit sheet carrying a cloud of the draft revision
// shows the Δ tag with its number (sheets-screen-store revision.sheets).
// EZD-734 (AC-EZD-734-1, -2; assumptions EZD-734 Settled "Where who signed and when shows"): a tile layout sheet's row
// (A7.0, A7.1 ...) shows the client's sign-off under its title: "Tile layout signed off by {name} · {date}", or
// "Tile layout changed since sign-off", or nothing before any sign-off.
import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import type { SheetSetKind } from '@ezdraft/geometry';
import { Icon } from '../../components/icon/Icon';
import { PropertyRecordDialog } from '../../components/property-record/PropertyRecordDialog';
import { InlineError } from '../../components/states/InlineError';
import { useT } from '../../lib/messages';
import {
  ADD_SHEET_TYPES,
  SHEET_GROUPS,
  draftRevision,
  sheetDot,
  type Sheet,
  type SheetGroup,
  type SheetMarks,
} from '../../lib/sheets/sheet-set';
import { isTileSheet } from '../../lib/sheets/tile-signoff';
import { tileSignoffLine } from '../../lib/sheets/tile-signoff-line';
import type { MessageKey } from '../../server/messages/catalog';
import { sheetMarks, sizeLabel, useRevisionLabel } from './sheet-labels';
import type { SheetsScreen } from './sheets-screen-store';
import { useSheetsScreen } from './use-sheets-screen';
import { ViewportTool } from './ViewportTool';
import styles from './SheetsScreen.module.css';
import a11y from '../../a11y/a11y.module.css';

export type SheetsPanelProps = { screen: SheetsScreen; canEdit: boolean };

const GROUP_KEYS: Record<SheetGroup, MessageKey> = {
  architectural: 'office.sheets.group.architectural',
  electrical: 'office.sheets.group.electrical',
  plumbing: 'office.sheets.group.plumbing',
  mechanical: 'office.sheets.group.mechanical',
  renderings: 'office.sheets.group.renderings',
  // EZD-3075a: the D, K and X sheets' groups.
  demolition: 'office.sheets.group.demolition',
  cabinets: 'office.sheets.group.cabinets',
  custom: 'office.sheets.group.custom',
};

const SET_KEYS: Record<SheetSetKind, MessageKey> = {
  permit: 'office.sheets.set.permit',
  client: 'office.sheets.set.client',
};

const ADD_KEYS: Record<(typeof ADD_SHEET_TYPES)[number], MessageKey> = {
  plan: 'office.sheets.add.plan',
  elevation: 'office.sheets.add.elevation',
  details: 'office.sheets.add.details',
  schedule: 'office.sheets.add.schedule',
  renders: 'office.sheets.add.renders',
  blank: 'office.sheets.add.blank',
};

// A menu open below its button; Escape or a press outside the wrapper closes it.
function useCloseOutside(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, close]);
  return ref;
}

function SetSelector({ screen }: { screen: SheetsScreen }): ReactElement {
  const t = useT();
  const state = useSheetsScreen(screen);
  const set = state.sets.find((s) => s.kind === state.kind) ?? null;
  const revLabel = useRevisionLabel(set);
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const ref = useCloseOutside(open, close);
  return (
    <div className={styles.setHead} ref={ref}>
      <button
        type="button"
        className={styles.setButton}
        aria-haspopup="menu"
        aria-expanded={open}
        data-testid="sheets-set-selector"
        onClick={() => setOpen(!open)}
      >
        <span className={styles.setName}>{t(SET_KEYS[state.kind])}</span>
        <Icon name="expand_more" size={18} />
      </button>
      {set !== null ? (
        <span className={styles.setSummary} data-testid="sheets-set-summary">
          {t('office.sheets.set_summary', {
            count: set.sheets.length,
            size: sizeLabel(set.size),
            rev: revLabel,
          })}
        </span>
      ) : null}
      {open ? (
        <div className={styles.menu} role="menu" aria-label={t('office.sheets.choose_set')}>
          {state.sets.map((s) => (
            <button
              key={s.kind}
              type="button"
              role="menuitemradio"
              aria-checked={s.kind === state.kind}
              className={styles.menuItem}
              onClick={() => {
                screen.chooseSet(s.kind);
                setOpen(false);
              }}
            >
              {t(SET_KEYS[s.kind])}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function AddSheet(): ReactElement {
  const t = useT();
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const ref = useCloseOutside(open, close);
  return (
    <div className={styles.addWrap} ref={ref}>
      <button
        type="button"
        className={styles.add}
        aria-haspopup="menu"
        aria-expanded={open}
        data-testid="sheets-add"
        onClick={() => setOpen(!open)}
      >
        <Icon name="add" size={18} />
        {t('office.sheets.add_sheet')}
      </button>
      {open ? (
        <div
          className={styles.menu}
          role="menu"
          aria-label={t('office.sheets.add_title')}
          data-testid="sheets-add-picker"
        >
          {ADD_SHEET_TYPES.map((type) => (
            <button
              key={type}
              type="button"
              role="menuitem"
              aria-disabled="true"
              className={styles.menuItem}
            >
              {t(ADD_KEYS[type])}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function PropertyImport({ screen }: { screen: SheetsScreen }): ReactElement {
  const t = useT();
  const [open, setOpen] = useState(false);
  // EZD-1980: the button has a plain unstyled wrapper (nothing visible changes), so it is a box of its own in the list.
  return (
    <div>
      <button
        type="button"
        className={styles.add}
        data-testid="sheets-property-import"
        onClick={() => setOpen(true)}
      >
        <Icon name="content_paste" size={18} />
        {t('office.property_record.open')}
      </button>
      {open ? (
        <PropertyRecordDialog
          projectId={screen.projectId}
          onClose={() => setOpen(false)}
          onSaved={() => void screen.load()}
        />
      ) : null}
    </div>
  );
}

export function SheetsPanel({ screen, canEdit }: SheetsPanelProps): ReactElement {
  const t = useT();
  const state = useSheetsScreen(screen);
  const set = state.sets.find((s) => s.kind === state.kind) ?? null;

  if (state.load === 'failed') {
    return (
      <div className={styles.panel} data-testid="sheets-panel">
        <InlineError message="office.sheets.load_failed" onRetry={() => void screen.load()} />
      </div>
    );
  }
  // EZD-718 (board S13Sheets "Δ1"): a permit sheet carrying a cloud of the revision being drafted shows its number.
  const revision = state.revision;
  const sheets: (Sheet & Partial<SheetMarks>)[] = (set?.sheets ?? []).map((s) =>
    set?.kind === 'permit' && revision.rev !== null && revision.sheets.includes(s.number)
      ? { ...s, delta: revision.rev }
      : s,
  );
  const clouded = sheets.some((s) => sheetMarks(s).delta !== null);
  const signoff = tileSignoffLine(state.tileSignoff);
  const rev =
    set === null
      ? null
      : set.kind === 'permit' && revision.rev !== null
        ? revision.rev
        : draftRevision(set);

  return (
    <div className={styles.panel} data-testid="sheets-panel">
      <SetSelector screen={screen} />
      <nav className={styles.list} aria-label={t('office.sheets.list')}>
        {state.load === 'loading' && set === null ? (
          <p className={styles.note} role="status">
            {t('office.sheets.loading')}
          </p>
        ) : null}
        {SHEET_GROUPS.map((group) => {
          const rows = sheets.filter((s) => s.group === group);
          if (rows.length === 0) return null;
          return (
            <section key={group} className={styles.group}>
              <h3 className={styles.groupLabel}>{t(GROUP_KEYS[group])}</h3>
              {rows.map((s) => {
                const marks = sheetMarks(s);
                const active = s.number === state.open;
                return (
                  <button
                    key={s.number}
                    type="button"
                    className={active ? `${styles.row} ${styles.rowOn}` : styles.row}
                    aria-current={active ? 'page' : undefined}
                    data-testid={`sheet-row-${s.number}`}
                    onClick={() => screen.open(s.number)}
                  >
                    <span className={`${styles.dot} ${styles[sheetDot(marks)]}`} aria-hidden="true" />
                    {/* Audit 2026-11-27 A29: the dot's state, said by screen readers, not shown. */}
                    <span className={a11y.srOnly} data-testid="sheet-row-state">
                      {t(`office.sheets.legend.${sheetDot(marks)}`)}
                    </span>
                    <span className={styles.number}>{s.number}</span>
                    <span className={styles.title}>
                      {s.title}
                      {signoff !== null && isTileSheet(s.number) ? (
                        <span
                          className={state.tileSignoff?.changed ? styles.signoffChanged : styles.signoff}
                          data-testid="sheet-row-tile-signoff"
                        >
                          {t(signoff.key, signoff.params)}
                        </span>
                      ) : null}
                    </span>
                    {marks.delta !== null ? (
                      <span className={styles.delta}>{`Δ${marks.delta}`}</span>
                    ) : null}
                    {marks.openItems > 0 ? (
                      <span className={styles.open}>
                        {t('office.sheets.open_items', { count: marks.openItems })}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </section>
          );
        })}
        {canEdit ? <AddSheet /> : null}
        {canEdit ? <PropertyImport screen={screen} /> : null}
        <ViewportTool screen={screen} canEdit={canEdit} />
      </nav>
      <ul className={styles.legend} aria-label={t('office.sheets.legend')}>
        <li>
          <span className={`${styles.dot} ${styles.ready}`} aria-hidden="true" />
          {t('office.sheets.legend.ready')}
        </li>
        <li>
          <span className={`${styles.dot} ${styles.needs_approval}`} aria-hidden="true" />
          {t('office.sheets.legend.needs_approval')}
        </li>
        {clouded && rev !== null ? (
          <li>
            <span className={styles.delta}>{`Δ${rev}`}</span>
            {t('office.sheets.legend.clouded', { n: rev })}
          </li>
        ) : null}
      </ul>
    </div>
  );
}
