'use client';
// EZD-1010 (S07 Layout "Inspector: Design options (A/B/C cards), selected object details, actions"; S07 Controls
// "Option card A / B / C", "Option status pill", "Option cost detail", "Info note", "Duplicate option"; S07 Permissions;
// board S07ThreeD inspector; AC-EZD-1010-1, -2; vault/build/assumptions/EZD-1010.md Settled rows): the 3D inspector's
// Design options. The header names the group (a list of groups when there are more) and shows the status pill; each
// card shows label, name, spec, mini diagram (the option's beam set in Section A-A, EZD-506), "Internal · not shown to
// client" and, with See company costs, the cost (A "Base", else "+$x" or "−$x" against A). A click on a card shows that
// option in the viewport; a click on the cost opens the cost detail (lines of every option of the group; with Edit
// model, the lock and See company costs, Add line and Remove for the selected option). Duplicate option copies the
// selected option into the lowest unused letter (Edit model; disabled at three or without the lock). Send options to
// client and Copy link wait for EZD-1206 (Settled row).
// EZD-1118 (S07 Controls "Render A/B/C | Inspector | Opens Render setup (08) with all options queued from the current
// angle. | Render permission for chosen tier. Angle required. No edit lock needed."; vault/build/assumptions/
// EZD-1118.md Settled "Render A/B/C"): with `render` (the project and its scene), Render A/B/C shows to a member who
// may run any render tier; a press draws each option of the open group from the 3D camera and opens the Render setup
// with them queued (render-request.ts).
// EZD-1206 (S07 Controls "Send options to client", "Copy link", "Option status pill"; S07 States "Offline: ... Send
// options and Render disabled"; vault/build/assumptions/EZD-1206.md Settled rows): with `send` (the viewer holds Send to
// client), Send options to client (no lock needed; disabled offline) asks the Send dialog to tick the open group and
// opens it; Copy link shows once such a send has returned in this session and copies that send's link. While the scene
// is here the inspector lets the Send dialog draw the options (option-snapshots.ts). The pill reads "Sent · Version N"
// for a group the server lists in a client send; the model is not written.
// EZD-1214 (S07 Decisions (9), States "Option approved ... read only"; vault/build/assumptions/EZD-1214.md Settled
// "After approval"): once a signed approval decided the group, the pill and each card read Approved or Archived, and
// Duplicate option, the cost lines' edit and Send options to client are disabled for that group.
import {
  beamSetSection,
  parseStoredObject,
  type BeamData,
  type ModelObject,
  type SectionPoint,
} from '@ezdraft/geometry';
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type ReactElement,
} from 'react';
import type { ModelStore } from '../../editor/model/model-store';
import type { Objects } from '../../editor/model/patches';
import { useT } from '../../lib/messages';
import { useOnline } from '../../lib/network/online';
import {
  decidedStatuses,
  fetchOptionStatus,
  optionCapturer,
  optionSendLink,
  optionSendRequest,
  optionStatuses,
} from '../../lib/sends/composer';
import type { OptionCosts } from './option-costs';
import { captureOptionShots } from './option-snapshots';
import { duplicateCurrent, type OptionView } from './option-view';
import {
  applyOption,
  costDelta,
  dollars,
  freeLabel,
  lineCents,
  optionBeamId,
  optionSpec,
  type DesignOption,
  type OptionGroup,
  type SpecWords,
} from './options';
import { askRenderOptions, renderTiersFor, type AskDeps, type RenderTiers } from './render-request';
import styles from './Options3d.module.css';

type Source = Pick<ModelStore, 'getState' | 'subscribe' | 'applyEdit'>;

// The beam set's Section A-A (EZD-506) as a small drawing: the room's profile and the beams the cut shows.
function MiniSection({ objects, beamId }: { objects: Objects; beamId: string | null }): ReactElement | null {
  const section = useMemo(() => {
    const v = beamId === null ? undefined : objects.get(beamId);
    if (v === undefined || v.type !== 'beam') return null;
    const level = v.data['level'];
    const same: ModelObject[] = [];
    for (const [id, o] of objects) {
      if (o.data['level'] !== level) continue;
      const r = parseStoredObject({ id, type: o.type, schema_version: o.schemaVersion, data: o.data });
      if (r.ok) same.push(r.object);
    }
    return beamSetSection(v.data as BeamData, same);
  }, [objects, beamId]);
  if (section === null || section.width <= 0) return null;
  const W = 240;
  const H = 40;
  const top = Math.max(...section.profile.map((p) => p.z), ...section.beams.flat().map((p) => p.z), 1);
  const X = (x: number) => (x / section.width) * W;
  const Y = (z: number) => H - (z / top) * (H - 2);
  const pts = (ps: readonly SectionPoint[]) =>
    ps.map((p) => `${Math.round(X(p.x) * 10) / 10},${Math.round(Y(p.z) * 10) / 10}`).join(' ');
  return (
    <svg
      className={styles.diagram}
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="xMidYMid meet"
      aria-hidden="true"
      data-testid="scene-3d-option-diagram"
    >
      <polyline className={styles.profile} points={pts(section.profile)} />
      {section.beams.map((b, i) => (
        <polygon key={i} className={styles.beam} points={pts(b)} />
      ))}
    </svg>
  );
}

function CostDetail({
  group,
  selected,
  costs,
  canEdit,
}: {
  group: OptionGroup;
  selected: DesignOption;
  costs: OptionCosts;
  canEdit: boolean;
}): ReactElement | null {
  const t = useT();
  const state = useSyncExternalStore(costs.subscribe, costs.get, costs.get);
  const [item, setItem] = useState('');
  const [qty, setQty] = useState('');
  const [unit, setUnit] = useState('');
  const [failed, setFailed] = useState(false);
  if (state.kind !== 'shown') return null;
  const lines = state.lines;
  const ofOption = (id: string) => lines.filter((l) => l.optionId.toLowerCase() === id.toLowerCase());
  const mine = ofOption(selected.id).map((l) => ({ item: l.item, qty: l.qty, unitCost: l.unitCost }));
  const save = async (next: typeof mine) => {
    setFailed(!(await costs.save(selected.id, next)));
  };
  const add = (e: FormEvent) => {
    e.preventDefault();
    const q = Number(qty);
    const u = Number(unit);
    if (item.trim().length === 0 || item.length > 200 || !(q > 0) || !(u >= 0) || unit.trim() === '') {
      setFailed(true);
      return;
    }
    void save([...mine, { item, qty: q, unitCost: u }]).then(() => {
      setItem('');
      setQty('');
      setUnit('');
    });
  };
  const rows = group.options.flatMap((o) => ofOption(o.id).map((l) => ({ o, l })));
  return (
    <section className={styles.detail} data-testid="scene-3d-option-cost-detail">
      <table className={styles.table}>
        <thead>
          <tr>
            <th scope="col">{t('office.scene3d_layers.options.cost.option')}</th>
            <th scope="col">{t('office.scene3d_layers.options.cost.item')}</th>
            <th scope="col">{t('office.scene3d_layers.options.cost.qty')}</th>
            <th scope="col">{t('office.scene3d_layers.options.cost.each')}</th>
            <th scope="col">{t('office.scene3d_layers.options.cost.total')}</th>
            {canEdit ? <th scope="col" /> : null}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ o, l }) => (
            <tr key={l.id} data-testid="scene-3d-option-cost-line">
              <td>{o.data.label}</td>
              <td>{l.item}</td>
              <td className={styles.num}>{l.qty}</td>
              <td className={styles.num}>{dollars(Math.round(l.unitCost * 100))}</td>
              <td className={styles.num}>{dollars(lineCents(l.qty, l.unitCost))}</td>
              {canEdit ? (
                <td>
                  {o.id === selected.id ? (
                    <button
                      type="button"
                      className={styles.link}
                      onClick={() =>
                        void save(
                          ofOption(selected.id)
                            .filter((x) => x.id !== l.id)
                            .map((x) => ({ item: x.item, qty: x.qty, unitCost: x.unitCost })),
                        )
                      }
                    >
                      {t('office.scene3d_layers.options.cost.remove')}
                    </button>
                  ) : null}
                </td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length === 0 ? <p className={styles.muted}>{t('office.scene3d_layers.options.cost.empty')}</p> : null}
      {canEdit ? (
        <form className={styles.addLine} onSubmit={add}>
          <input
            aria-label={t('office.scene3d_layers.options.cost.item')}
            value={item}
            maxLength={200}
            onChange={(e) => setItem(e.currentTarget.value)}
            data-testid="scene-3d-option-cost-item"
          />
          <input
            aria-label={t('office.scene3d_layers.options.cost.qty')}
            inputMode="decimal"
            value={qty}
            onChange={(e) => setQty(e.currentTarget.value)}
            data-testid="scene-3d-option-cost-qty"
          />
          <input
            aria-label={t('office.scene3d_layers.options.cost.each')}
            inputMode="decimal"
            value={unit}
            onChange={(e) => setUnit(e.currentTarget.value)}
            data-testid="scene-3d-option-cost-unit"
          />
          <button type="submit" className={styles.secondary} data-testid="scene-3d-option-cost-add">
            {t('office.scene3d_layers.options.cost.add_line')}
          </button>
        </form>
      ) : null}
      {failed ? (
        <p className={styles.error} role="alert">
          {t('office.scene3d_layers.options.cost.failed')}
        </p>
      ) : null}
    </section>
  );
}

const STATUS_KEYS = {
  draft: 'office.scene3d_layers.options.status.draft',
  sent: 'office.scene3d_layers.options.status.sent',
  approved: 'office.scene3d_layers.options.status.approved',
  archived: 'office.scene3d_layers.options.status.archived',
} as const;

function Card({
  group,
  option,
  working,
  selected,
  onSelect,
  costs,
  onCost,
  words,
  decided = null,
}: {
  group: OptionGroup;
  option: DesignOption;
  working: Objects;
  selected: boolean;
  onSelect: () => void;
  costs: OptionCosts;
  onCost: () => void;
  words: SpecWords;
  /** EZD-1214: the option's status once a signed approval decided its group (Approved or Archived), else null. */
  decided?: 'approved' | 'archived' | null;
}): ReactElement {
  const t = useT();
  const state = useSyncExternalStore(costs.subscribe, costs.get, costs.get);
  const shown = useMemo(() => applyOption(working, option.data.modelDelta).objects, [working, option]);
  const beamId = optionBeamId(group, option);
  const spec = optionSpec(shown, beamId, words);
  const label = option.data.label;
  const cost =
    state.kind !== 'shown'
      ? null
      : (costDelta(group, option, state.lines) ?? t('office.scene3d_layers.options.base'));
  return (
    <li
      className={styles.card}
      data-selected={selected}
      data-status={decided ?? undefined}
      data-testid={`scene-3d-option-${label}`}
    >
      <button
        type="button"
        className={styles.cardMain}
        aria-pressed={selected}
        onClick={onSelect}
        data-testid={`scene-3d-option-select-${label}`}
      >
        <span className={styles.letter}>{label}</span>
        <span className={styles.cardText}>
          <span className={styles.cardName}>{option.data.name}</span>
          {spec === null ? null : <span className={styles.spec}>{spec}</span>}
        </span>
      </button>
      {spec === null ? null : <MiniSection objects={shown} beamId={beamId} />}
      <div className={styles.cardFoot}>
        {decided === null ? null : (
          <span className={styles.pill} data-testid={`scene-3d-option-status-${label}`}>
            {t(STATUS_KEYS[decided])}
          </span>
        )}
        <span className={styles.internal} data-testid={`scene-3d-option-internal-${label}`}>
          {t('office.scene3d_layers.options.internal')}
        </span>
        {cost === null ? null : (
          <button
            type="button"
            className={styles.cost}
            onClick={onCost}
            data-testid={`scene-3d-option-cost-${label}`}
          >
            {cost}
          </button>
        )}
      </div>
    </li>
  );
}

export function Options3d({
  view,
  routed,
  costs,
  canEditModel,
  mayEdit,
  newId = () => crypto.randomUUID(),
  render = null,
  send = null,
}: {
  view: OptionView;
  /** The working model (the routed store), which the cards apply each option's patches to. */
  routed: Source;
  costs: OptionCosts;
  /** The viewer holds Edit model. */
  canEditModel: boolean;
  /** Edit model, the lock and the working copy shown. */
  mayEdit: boolean;
  newId?: () => string;
  /** EZD-1118: the project and its 3D scene, for Render A/B/C; none where there is no scene to draw the options from. */
  render?: { projectId: string; scene: AskDeps['scene']; tiers?: RenderTiers } | null;
  /** EZD-1206: the viewer holds Send to client: the project and the Send dialog's opener. */
  send?: {
    projectId: string;
    open: () => void;
    /** Offline disables Send options to client (S07 States). */
    online: boolean;
    fetchImpl?: typeof fetch;
  } | null;
}): ReactElement | null {
  const t = useT();
  const online = send?.online ?? true;
  const sendLink = useSyncExternalStore(optionSendLink.subscribe, optionSendLink.get, optionSendLink.get);
  // EZD-1206: the groups in a client send, read again after a send from this session.
  const statusProject = send?.projectId ?? render?.projectId ?? null;
  const statusFetch = send?.fetchImpl;
  // EZD-1214: kept in a shared store, so the scene's current option reads the decided groups too.
  const sentGroups = useSyncExternalStore(optionStatuses.subscribe, optionStatuses.get, optionStatuses.get);
  useEffect(() => {
    if (statusProject === null) return;
    let live = true;
    void fetchOptionStatus(statusProject, statusFetch ? { fetchImpl: statusFetch } : undefined).then((r) => {
      if (live && r !== null) optionStatuses.set(r);
    });
    return () => {
      live = false;
    };
  }, [statusProject, statusFetch, sendLink]);
  const choice = useSyncExternalStore(view.subscribe, view.getChoice, view.getChoice);
  // EZD-1118: the tiers the viewer may run; Render A/B/C is hidden until they are known and with none.
  const tiers = useMemo(
    () => (render === null ? null : (render.tiers ?? renderTiersFor(render.projectId))),
    [render],
  );
  const runs = useSyncExternalStore(
    (l) => tiers?.subscribe(l) ?? (() => {}),
    () => tiers?.get() ?? null,
    () => tiers?.get() ?? null,
  );
  useEffect(() => {
    void tiers?.load();
  }, [tiers]);
  const [asking, setAsking] = useState(false);
  // EZD-1709b: offline, Render is disabled (S07 States Offline "Send options and Render disabled").
  const netOnline = useOnline();
  const mayRender = render !== null && runs !== null && runs.length > 0;
  const renderOptions = () => {
    if (render === null || asking || !netOnline) return;
    setAsking(true);
    void askRenderOptions({ projectId: render.projectId, scene: render.scene, view }).finally(() =>
      setAsking(false),
    );
  };
  const working = useSyncExternalStore(
    routed.subscribe,
    () => routed.getState().objects,
    () => routed.getState().objects,
  );
  const costState = useSyncExternalStore(costs.subscribe, costs.get, costs.get);
  const [detail, setDetail] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  useEffect(() => {
    void costs.load();
  }, [costs]);
  const words: SpecWords = useMemo(
    () => ({
      placement: {
        level_in_vault: t('office.scene3d_layers.options.placement.level'),
        follow_slope: t('office.scene3d_layers.options.placement.slope'),
        on_flat: t('office.scene3d_layers.options.placement.flat'),
      },
      oc: (spacing) => t('office.scene3d_layers.options.oc', { spacing }),
      count: (n) => (n === 1 ? t('office.scene3d_layers.options.count_one') : t('office.scene3d_layers.options.count', { n })),
    }),
    [t],
  );
  // EZD-1206: the Send dialog draws the options through the scene while it is here.
  const specOf = useCallback(
    (g: OptionGroup, o: DesignOption) =>
      optionSpec(applyOption(routed.getState().objects, o.data.modelDelta).objects, optionBeamId(g, o), words),
    [routed, words],
  );
  const scene = render?.scene ?? null;
  useEffect(() => {
    if (scene === null) return;
    const capture = (groupId: string, from: 'current' | 'home') =>
      captureOptionShots({ scene, view, specOf }, groupId, from);
    optionCapturer.set(capture);
    return () => {
      if (optionCapturer.get() === capture) optionCapturer.set(null);
    };
  }, [scene, view, specOf]);
  const { group, option, groups } = choice;
  if (group === null || option === null) return null;
  const sentNo = sentGroups.find((s) => s.groupId.toLowerCase() === group.id.toLowerCase())?.versionNo ?? null;
  // EZD-1214 (S07 States "Option approved ... read only"): once a signed approval decided the group, each option reads
  // Approved or Archived (an option the send did not carry reads Archived) and the group takes no edit and no new send.
  const decided = decidedStatuses(sentGroups, group.id);
  const statusOf = (o: DesignOption) => (decided === null ? null : (decided.get(o.id.toLowerCase()) ?? 'archived'));
  const optionDecided = statusOf(option);
  const shownStatus =
    optionDecided ?? (option.data.status === 'draft' && sentNo !== null ? null : option.data.status);
  // Copy link copies through the Send dialog's own copy ("Link copied"), so this lazy part loads no toast code.
  const groupLink = sendLink !== null && sendLink.groupId === group.id.toLowerCase() ? sendLink : null;
  const sendOptions = () => {
    if (send === null || !online || decided !== null) return;
    optionSendRequest.set({ groupId: group.id });
    send.open();
  };

  const full = freeLabel(group) === null;
  const duplicate = () => void duplicateCurrent(view, routed, costs, newId());
  return (
    <section className={styles.panel} data-testid="scene-3d-options">
      <header className={styles.header}>
        <h2 className={styles.title}>{t('office.scene3d_layers.options.title')}</h2>
        <span className={styles.pill} data-testid="scene-3d-options-status">
          {shownStatus === null
            ? t('office.scene3d_layers.options.status.sent_version', { n: sentNo ?? 0 })
            : t(STATUS_KEYS[shownStatus])}
        </span>
      </header>
      {groups.length > 1 ? (
        <div className={styles.groups}>
          <button
            type="button"
            className={styles.groupButton}
            aria-expanded={listOpen}
            onClick={() => setListOpen((o) => !o)}
            data-testid="scene-3d-options-group"
          >
            {group.name}
          </button>
          {listOpen ? (
            <ul className={styles.groupList} aria-label={t('office.scene3d_layers.options.groups')}>
              {groups.map((g) => (
                <li key={g.id}>
                  <button
                    type="button"
                    className={styles.link}
                    aria-current={g.id === group.id}
                    onClick={() => {
                      view.openGroup(g.id);
                      setListOpen(false);
                    }}
                  >
                    {g.name}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : (
        <p className={styles.group} data-testid="scene-3d-options-group">
          {group.name}
        </p>
      )}
      <ul className={styles.cards}>
        {group.options.map((o) => (
          <Card
            key={o.id}
            group={group}
            option={o}
            working={working}
            selected={o.id === option.id}
            onSelect={() => view.select(o.id)}
            costs={costs}
            onCost={() => setDetail((d) => !d)}
            words={words}
            decided={statusOf(o)}
          />
        ))}
      </ul>
      {choice.skipped.length > 0 ? (
        <p className={styles.warn} data-testid="scene-3d-option-skipped">
          {t('office.scene3d_layers.options.skipped', {
            object: t('office.scene3d_layers.options.skipped_object'),
          })}
        </p>
      ) : null}
      {detail && costState.kind === 'shown' ? (
        <CostDetail
          group={group}
          selected={option}
          costs={costs}
          canEdit={canEditModel && mayEdit && decided === null}
        />
      ) : null}
      <p className={styles.note}>{t('office.scene3d_layers.options.note')}</p>
      {send !== null ? (
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.primary}
            disabled={!online || decided !== null}
            onClick={sendOptions}
            data-testid="scene-3d-option-send"
          >
            {t('office.scene3d_layers.options.send')}
          </button>
          {groupLink !== null ? (
            <button
              type="button"
              className={styles.secondary}
              onClick={groupLink.copy}
              data-testid="scene-3d-option-copy-link"
              data-link={groupLink.link}
            >
              {t('office.scene3d_layers.options.copy_link')}
            </button>
          ) : null}
        </div>
      ) : null}
      {canEditModel || mayRender ? (
        <div className={styles.actions}>
          {canEditModel ? (
            <button
              type="button"
              className={styles.secondary}
              disabled={full || !mayEdit || decided !== null}
              title={full ? t('office.scene3d_layers.options.limit') : undefined}
              onClick={duplicate}
              data-testid="scene-3d-option-duplicate"
            >
              {t('office.scene3d_layers.options.duplicate')}
            </button>
          ) : null}
          {mayRender ? (
            <button
              type="button"
              className={styles.secondary}
              disabled={asking || !netOnline}
              aria-busy={asking ? true : undefined}
              onClick={renderOptions}
              data-testid="scene-3d-option-render"
            >
              {t('office.scene3d_layers.options.render')}
            </button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
