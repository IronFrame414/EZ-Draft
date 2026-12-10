'use client';
// EZD-505 (S05 Controls, inspector, beams: "Placement select", "Height AFF input: Shown for Level beams in vault.
// Disabled when Match = Adjoining room (value copied)", "Match select: Level beams only", "Size W x H input",
// "Spacing input: Mutually exclusive with Count", "Count input", "Length input: Default is wall to wall span",
// "Direction select", "End detail select"; S05 Validation "Level beams in a vault must sit below the ridge and at or
// above the wall plate; warn otherwise", "Typed heights: invalid format shows inline error, value not applied";
// board S05Ceiling "Faux beams", "5 beams · family room"; AC-EZD-505-1): the inspector for one selected beam set.
// Without Edit model every field is read only. Each change is one edit (one undo step).
// EZD-516 (S05 Controls "Beam finish (client selection): Inspector, Client selections. Opens catalog picker filtered
// to beam finishes ... Edit model"; S05 Decision 10; Q-0768 "Trim and beams"; board S05Ceiling "Client selections",
// "Beam finish", "Faux walnut, hand-hewn"; AC-EZD-516-1): the Client selections section with the Beam finish tile.
// A press opens the catalog picker on the Trim and beams group; the picked item is stored on the set and its name
// shows on the tile. Making it the selection item of an option is EZD-1011 (AC-EZD-516-4).
// EZD-1011 (S05 Controls "Make options A / B / C | Inspector, bottom"; S05 States "Make options disabled" while locked;
// board S05Ceiling "Make options A / B / C"; AC-EZD-1011-1; vault/build/assumptions/EZD-1011.md Settled rows): the
// Make options button at the bottom (Edit model and the lock; shown disabled without them) makes the room's options A,
// B and C in one edit (or finds the room's group) and opens them in 3D with B selected (make-options.ts). While B or C
// of a group holding this set is the 3D screen's current option, the Beam finish tile reads and writes that option's
// patch of the set; otherwise the working set.
import {
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactElement,
  type KeyboardEvent,
} from 'react';
import {
  BEAM_DIRECTIONS,
  BEAM_END_DETAILS,
  BEAM_MATCHES,
  BEAM_PLACEMENTS,
} from '@ezdraft/geometry';
import { currentOption, finishTarget, makeOptions, optionRequest, roomGroupId } from '../../ceiling/make-options';
import { decidedStatuses, optionStatuses } from '../../../lib/sends/composer';
import { CatalogPicker } from '../../../components/catalog/CatalogPicker';
import { Icon } from '../../../components/icon/Icon';
import type { CatalogCategory, CatalogItem } from '../../../lib/catalog/catalog';
import { useT } from '../../../lib/messages';
import type { MessageKey } from '../../../server/messages/catalog';
import type { ModelStore } from '../../model/model-store';
import { beamEdit, beamView, type BeamEdit, type BeamView } from '../../tools/beam-edits';
import { BeamSection } from '../BeamSection';
import styles from '../InspectorPanel.module.css';
import { LengthInput } from '../../../components/panel/LengthInput';
import { PanelButton } from '../../../components/panel/PanelParts';

export type BeamPanelProps = {
  store: Pick<ModelStore, 'getState' | 'subscribe' | 'applyEdit'>;
  beamId: string;
  canEdit: boolean;
  // Tests pass their own; the page reads GET /api/catalog.
  loadCatalog?: () => Promise<CatalogItem[]>;
  // EZD-1011: the ids of the new design options (tests pass their own).
  newId?: () => string;
};

// Q-0768: faux beam finishes pick from the Trim and beams group.
const FINISH_GROUPS: readonly CatalogCategory[] = ['trim_beams'];

async function fetchCatalogItems(): Promise<CatalogItem[]> {
  const res = await fetch('/api/catalog', { cache: 'no-store', credentials: 'same-origin' });
  if (res.status !== 200) throw new Error('catalog_load_failed');
  return ((await res.json()) as { items: CatalogItem[] }).items;
}

type TextField = Extract<BeamEdit, { text: string }>['field'];

function BeamText({
  field,
  label,
  value,
  placeholder,
  disabled,
  onText,
}: {
  field: TextField;
  label: string;
  value: string;
  placeholder?: string;
  disabled: boolean;
  onText: (field: TextField, text: string) => MessageKey | null;
}): ReactElement {
  const t = useT();
  const testId = `beam-${field}`;
  const [draft, setDraft] = useState(value);
  const [error, setError] = useState<MessageKey | null>(null);
  // A new value resets the draft and the error while rendering (react-hooks/set-state-in-effect).
  const [shown, setShown] = useState(value);
  if (shown !== value) {
    setShown(value);
    setDraft(value);
    setError(null);
  }
  const commit = () => {
    if (draft === value) {
      setError(null);
      return;
    }
    const key = onText(field, draft);
    if (key === null) setError(null);
    else setError(key);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commit();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setDraft(value);
      setError(null);
    }
  };
  return (
    <label className={styles.field}>
      {label}
      <LengthInput
        className={styles.lengthBox}
        type="text"
        autoComplete="off"
        spellCheck={false}
        maxLength={32}
        aria-invalid={error !== null}
        placeholder={placeholder}
        disabled={disabled}
        data-testid={testId}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={onKeyDown}
        onBlur={commit}
      />
      {error === null ? null : (
        <span className={styles.error} role="alert" data-testid={`${testId}-error`}>
          {t(error)}
        </span>
      )}
    </label>
  );
}

function Choice<T extends string>({
  testId,
  label,
  value,
  options,
  optionKey,
  disabled,
  isDisabled,
  onPick,
}: {
  testId: string;
  label: string;
  value: T;
  options: readonly T[];
  optionKey: (v: T) => MessageKey;
  disabled: boolean;
  isDisabled?: (v: T) => boolean;
  onPick: (v: T) => void;
}): ReactElement {
  const t = useT();
  return (
    <label className={styles.field}>
      {label}
      <select
        className={styles.select}
        data-testid={testId}
        value={value}
        disabled={disabled}
        onChange={(e) => {
          const v = e.target.value as T;
          if (options.includes(v)) onPick(v);
        }}
      >
        {options.map((o) => (
          <option key={o} value={o} disabled={isDisabled?.(o) ?? false}>
            {t(optionKey(o))}
          </option>
        ))}
      </select>
    </label>
  );
}

const WARNING_KEYS: Record<BeamView['warnings'][number], { title: MessageKey; hint: MessageKey }> =
  {
    above_ridge: {
      title: 'office.beam.warning.above_ridge',
      hint: 'office.beam.warning.above_ridge_hint',
    },
    below_plate: {
      title: 'office.beam.warning.below_plate',
      hint: 'office.beam.warning.below_plate_hint',
    },
  };

export function BeamPanel({
  store,
  beamId,
  canEdit,
  loadCatalog = fetchCatalogItems,
  newId = () => crypto.randomUUID(),
}: BeamPanelProps): ReactElement | null {
  const t = useT();
  const objects = useSyncExternalStore(
    store.subscribe,
    () => store.getState().objects,
    () => store.getState().objects,
  );
  const [refusal, setRefusal] = useState<MessageKey | null>(null);
  const [picking, setPicking] = useState(false);
  const [names, setNames] = useState<ReadonlyMap<string, string>>(new Map());
  const view = beamView(objects, beamId);
  // EZD-1011: the model the finish is read from and written to (the current option's while B or C holds this set).
  const current = useSyncExternalStore(currentOption.subscribe, currentOption.get, currentOption.get);
  // EZD-1214 (assumptions EZD-1214 Settled "After approval"): Make options is disabled once a signed approval decided
  // the beam set's group (the statuses the 3D inspector last read).
  const statuses = useSyncExternalStore(optionStatuses.subscribe, optionStatuses.get, optionStatuses.get);
  const existingGroup = roomGroupId(objects, beamId);
  const decided = existingGroup !== null && decidedStatuses(statuses, existingGroup) !== null;
  const target = finishTarget(current, store, beamId);
  const targetObjects = useSyncExternalStore(
    target.subscribe,
    () => target.getState().objects,
    () => target.getState().objects,
  );
  // The picked finish's name is read from the catalog once, when it is not known yet (DevicePanel precedent).
  const shownView = beamView(targetObjects, beamId);
  const finishId = shownView !== null ? shownView.finishItemId : (view?.finishItemId ?? null);
  const known = finishId === null || names.has(finishId);
  useEffect(() => {
    if (known) return;
    let live = true;
    loadCatalog().then(
      (items) => live && setNames(new Map(items.map((i) => [i.id, i.name]))),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [known, loadCatalog]);
  if (view === null) return null;

  const apply = (edit: BeamEdit): MessageKey | null => {
    const r = beamEdit(store.getState().objects, beamId, edit);
    if (!r.ok) return r.messageKey;
    store.applyEdit([r.change]);
    return null;
  };
  const pick = (edit: BeamEdit) => setRefusal(apply(edit));
  const onText = (field: TextField, text: string) => apply({ field, text });
  const pickFinish = (item: CatalogItem) => {
    setNames((m) => new Map(m).set(item.id, item.name));
    const r = beamEdit(target.getState().objects, beamId, { field: 'finishItemId', value: item.id });
    if (r.ok) target.applyEdit([r.change]);
    setRefusal(r.ok ? null : r.messageKey);
    setPicking(false);
  };
  // EZD-1011: Make options (one edit), then the 3D screen opens the group with B selected.
  const makeOptionsNow = () => {
    const room = view.roomName;
    const made = makeOptions(
      store.getState().objects,
      beamId,
      {
        group: (room === null ? t('office.beam.title') : t('office.beam_options.group', { room })).slice(0, 80),
        a: t('office.beam_options.name_a'),
        b: t('office.beam_options.name_b'),
        c: t('office.beam_options.name_c'),
      },
      newId,
    );
    if (made === null) return;
    if (made.kind === 'create') store.applyEdit([...made.changes]);
    optionRequest.set({
      groupId: made.groupId,
      optionId: made.kind === 'create' ? made.bId : null,
      ids: [beamId],
    });
  };
  const finishText = finishId === null ? t('office.beam_finish.pick') : (names.get(finishId) ?? '');
  const finishTile = (
    <>
      <span className={styles.swatch} aria-hidden="true" data-picked={finishId !== null} />
      <span className={styles.selectionText}>
        <span className={styles.selectionName}>{t('office.beam_finish.title')}</span>
        <span className={styles.selectionValue} data-testid="beam-finish-name">
          {finishText}
        </span>
      </span>
    </>
  );
  const level = view.placement === 'level_in_vault';
  const subtitle =
    view.roomName === null
      ? t('office.beam.subtitle_no_room', { count: String(view.count) })
      : t('office.beam.subtitle', { count: String(view.count), room: view.roomName });

  return (
    <div className={styles.panel} data-testid="inspector" data-inspector-kind="beam">
      <div className={styles.header}>
        <div className={styles.titleBlock}>
          <span className={styles.title} data-testid="inspector-title">
            {t('office.beam.title')}
          </span>
          <span className={styles.subtitle} data-testid="inspector-subtitle">
            {subtitle}
          </span>
        </div>
        {canEdit ? (
          <span className={styles.tag} data-testid="beam-status">
            {t(`office.inspector.status.${view.status}`)}
          </span>
        ) : (
          <span className={styles.badge} data-testid="inspector-view-only">
            <Icon name="visibility" size={14} />
            {t('office.inspector.view_only')}
          </span>
        )}
      </div>
      {view.warnings.map((w) => (
        <div key={w} className={styles.flag} role="alert" data-testid={`beam-warning-${w}`}>
          <span className={styles.flagTitle}>
            <Icon name="error" size={18} />
            {t(WARNING_KEYS[w].title)}
          </span>
          <span className={styles.flagHint}>{t(WARNING_KEYS[w].hint)}</span>
        </div>
      ))}
      <div className={styles.section}>
        <Choice
          testId="beam-placement"
          label={t('office.beam.placement')}
          value={view.placement}
          options={BEAM_PLACEMENTS}
          optionKey={(v) => `office.beam.placement.${v}`}
          disabled={!canEdit}
          onPick={(value) => pick({ field: 'placement', value })}
        />
        {level ? (
          <div className={styles.grid2}>
            <BeamText
              field="heightAff"
              label={t('office.beam.height_aff')}
              value={view.heightAff}
              disabled={!canEdit || view.match === 'adjoining'}
              onText={onText}
            />
            <Choice
              testId="beam-match"
              label={t('office.beam.match')}
              value={view.match}
              options={BEAM_MATCHES}
              optionKey={(v) => `office.beam.match.${v}`}
              disabled={!canEdit}
              isDisabled={(v) => v === 'adjoining' && !view.canMatch}
              onPick={(value) => pick({ field: 'match', value })}
            />
          </div>
        ) : null}
        <div className={styles.grid2}>
          <BeamText
            field="size"
            label={t('office.beam.size')}
            value={view.size}
            disabled={!canEdit}
            onText={onText}
          />
          <BeamText
            field="spacing"
            label={t('office.beam.spacing')}
            value={view.spacing}
            disabled={!canEdit}
            onText={onText}
          />
        </div>
        <div className={styles.grid2}>
          <BeamText
            field="count"
            label={t('office.beam.count')}
            value={view.countText}
            disabled={!canEdit}
            onText={onText}
          />
          <BeamText
            field="length"
            label={t('office.beam.length')}
            value={view.length}
            placeholder={t('office.beam.length_wall_to_wall')}
            disabled={!canEdit}
            onText={onText}
          />
        </div>
        <div className={styles.grid2}>
          <Choice
            testId="beam-direction"
            label={t('office.beam.direction')}
            value={view.direction}
            options={BEAM_DIRECTIONS}
            optionKey={(v) => `office.beam.direction.${v}`}
            disabled={!canEdit}
            onPick={(value) => pick({ field: 'direction', value })}
          />
          <Choice
            testId="beam-end-detail"
            label={t('office.beam.end_detail')}
            value={view.endDetail}
            options={BEAM_END_DETAILS}
            optionKey={(v) => `office.beam.end_detail.${v}`}
            disabled={!canEdit}
            onPick={(value) => pick({ field: 'endDetail', value })}
          />
        </div>
        {refusal === null ? null : (
          <p className={styles.error} role="alert" data-testid="beam-refusal">
            {t(refusal)}
          </p>
        )}
      </div>
      {/* EZD-506: Section A-A, read only, re-drawn from the same snapshot on every edit. */}
      <BeamSection objects={objects} beamId={beamId} />
      <div className={styles.section} data-testid="beam-selections">
        <span className={styles.head}>{t('office.beam_finish.selections')}</span>
        {canEdit ? (
          <button
            type="button"
            className={styles.selection}
            data-testid="beam-finish"
            aria-expanded={picking}
            onClick={() => setPicking((p) => !p)}
          >
            {finishTile}
          </button>
        ) : (
          <div className={styles.selection} data-testid="beam-finish">
            {finishTile}
          </div>
        )}
        {picking && canEdit ? (
          <CatalogPicker
            initialCategory="trim_beams"
            categories={FINISH_GROUPS}
            onPick={pickFinish}
          />
        ) : null}
      </div>
      <div className={styles.section}>
        <PanelButton
          size="panel"
          data-testid="beam-make-options"
          disabled={!canEdit || decided}
          onClick={makeOptionsNow}
        >
          {t('office.beam_options.make')}
        </PanelButton>
      </div>
    </div>
  );
}
