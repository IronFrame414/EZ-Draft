'use client';
// EZD-907 (S11 Canvas tool bar "Pick, Cloud, Comment", "Markup tools: Arrow, Text, Dimension", Decisions 4 and 6,
// States "View-only (edit lock elsewhere): markup ... disabled; comments still allowed", "Offline"; board S11;
// vault/build/assumptions/EZD-907.md Settled "Which coordinates markup is stored in", "Delete and edit", "Tool
// geometry", "Comment pin number and bubble", "Offline"): the markup layer over the plan in reference mode.
// - The tool bar: Pick, Cloud, Comment, Arrow, Text, Dimension (Convert is EZD-906's). Without Add markup only Pick
//   shows. Without the edit lock Cloud, Arrow, Text and Dimension are off with the lock note; offline every markup
//   tool is off with "Needs connection". EZD-2185 (audit N14): offline the lock holder keeps Cloud, Arrow, Text and
//   Dimension and Delete on them (queued on the device, sent on reconnect; drawn as made, `data-queued`); Comment
//   is off, with the offline note saying so.
// - Each point is a canvas click through the plan's pick (snapped to the reference, in the reference's own
//   coordinates). Cloud: two corners; Arrow: tail then head; Dimension: two points, labelled with the measured length
//   at 1/2"; Text and Comment: one point, then the text field with Post and Cancel. Esc drops what is started, then
//   goes back to Pick.
// - Markup is drawn red over the reference through the alignment; clouds use EZD-232's scallops at the plan scale.
//   Shapes and labels move with the camera by writing their transforms straight onto the elements (11 rule 4).
// - Pick selects a markup (a shape, a pin or a Markup tab row); a pin shows its bubble "{author} · {n}" and text.
//   Delete (the button or the Delete key) removes it when the viewer may (Settled "Delete and edit").
// EZD-906 (S11 Tool: Convert "Click or box-select reference entities to convert. Goes through Import review";
// vault/build/assumptions/EZD-906.md Settled "Convert tool", "Who may convert"): with Edit model (`convert`) the tool
// bar ends with Convert, off while view only. A click picks the entity under it (again: drops it); a drag picks every
// entity wholly inside the box, on shown layers only. Picks are highlighted with "{n} entities picked" and "Send to
// Import review", which converts them (each with its layer's role) through the convert route. Esc clears the picks,
// then leaves the tool.
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactElement,
} from 'react';
import {
  REVISION_SCALLOP_PAPER_IN,
  SNAP_CAPTURE_PX,
  cloudScallops,
  modelInPerPaperIn,
  type ReferenceEntityHit,
} from '@ezdraft/geometry';
import { referenceRecordsIn } from '@ezdraft/geometry/detail';
import { Icon } from '../../components/icon/Icon';
import type { IconName } from '../../components/icon/icon-names.generated';
import { planAnnotation } from '../../editor/plan/batches';
import type { PlanController } from '../../editor/plan/controller';
import { CLOUD_DRAG_PX } from '../../editor/tools/revision-cloud-tool';
import { ENTITY_TYPE_CODES } from '../../server/jobs/reference-dxf/format';
import { useT } from '../../lib/messages';
import { useOnline } from '../../lib/network/online';
import type { MessageKey } from '../../server/messages/catalog';
import touch from '../../styles/touch.module.css';
import { applyAlignment } from './alignment';
import {
  addPicks,
  pickedCount,
  picksBody,
  type ConvertPicks,
  type ConvertProp,
  asConvert,
} from './convert';
import {
  MARKUP_TOOLS,
  dimLabel,
  distance,
  mayDelete,
  toolState,
  type Markup,
  type MarkupTool,
  type Pt,
} from './markup';
import type { MarkupStore } from './markup-store';
import { bubbleHead, useMarkupState } from './MarkupTab';
import type { ReferenceView } from './reference-view';
import styles from './Markup.module.css';

export type MarkupLock = { holds: boolean; epoch: () => number };

export type MarkupLayerPlan = Pick<
  PlanController,
  'pickPoint' | 'pickPress' | 'handle' | 'onPlanClick' | 'referenceEntityAt'
>;

const NO_PICKS: ConvertPicks = new Map();

// The DXF type names by the converter's codes, for Pick's "{layer} · {type}".
const TYPE_NAME = new Map<number, string>(
  Object.entries(ENTITY_TYPE_CODES).map(([name, code]) => [code, name]),
);

/** EZD-907 (Settled "Delete and edit": Pick on a reference entity): the highlight's path and the label's point. */
export function entityPick(
  hit: ReferenceEntityHit,
): { d: string; at: Pt; layer: string; type: string } | null {
  const g = hit.segments;
  if (g.length < 4) return null;
  let d = '';
  for (let i = 0; i + 3 < g.length; i += 4) d += `M${g[i]} ${g[i + 1]}L${g[i + 2]} ${g[i + 3]}`;
  return {
    d,
    at: { x: (g[0]! + g[2]!) / 2, y: (g[1]! + g[3]!) / 2 },
    layer: hit.layer,
    type: hit.type === null ? '' : (TYPE_NAME.get(hit.type) ?? ''),
  };
}

const TOOL_ICON: Record<MarkupTool, IconName> = {
  pick: 'arrow_selector_tool',
  cloud: 'cloud',
  comment: 'chat_bubble',
  arrow: 'arrow_forward',
  text: 'title',
  dim: 'straighten',
};

const TOOL_LABEL: Record<MarkupTool, MessageKey> = {
  pick: 'office.reference.tool_pick',
  cloud: 'office.reference.tool_cloud',
  comment: 'office.reference.tool_comment',
  arrow: 'office.reference.tool_arrow',
  text: 'office.reference.tool_text',
  dim: 'office.reference.tool_dim',
};

// Degrees between the points of a drawn scallop.
const ARC_STEP_DEG = 15;
// The arrow head and dimension ticks, paper inches (as the plan's annotation sizes).
const HEAD_PAPER_IN = 1 / 8;

const isPt = (v: unknown): v is Pt =>
  typeof v === 'object' &&
  v !== null &&
  typeof (v as Pt).x === 'number' &&
  typeof (v as Pt).y === 'number';

/** The outline of a rectangular cloud between two corners, counter-clockwise (EZD-232 rectCloudData). */
export function cloudBoundary(a: Pt, b: Pt): Pt[] {
  const minX = Math.min(a.x, b.x);
  const maxX = Math.max(a.x, b.x);
  const minY = Math.min(a.y, b.y);
  const maxY = Math.max(a.y, b.y);
  return [
    { x: minX, y: minY },
    { x: maxX, y: minY },
    { x: maxX, y: maxY },
    { x: minX, y: maxY },
  ];
}

const f = (v: number) => (Math.round(v * 1000) / 1000).toString();

/** A cloud's path in reference coordinates: EZD-232's scallops, each drawn as short lines. */
export function cloudPath(a: Pt, b: Pt, chord: number): string {
  const parts: string[] = [];
  for (const s of cloudScallops(cloudBoundary(a, b), chord)) {
    const steps = Math.max(2, Math.ceil(Math.abs(s.endAngle - s.startAngle) / ARC_STEP_DEG));
    for (let i = 0; i <= steps; i++) {
      const deg = s.startAngle + ((s.endAngle - s.startAngle) * i) / steps;
      const r = (deg * Math.PI) / 180;
      const x = s.center.x + s.radius * Math.cos(r);
      const y = s.center.y + s.radius * Math.sin(r);
      parts.push(`${i === 0 ? 'M' : 'L'}${f(x)} ${f(y)}`);
    }
  }
  return parts.join(' ');
}

/** An arrow's path: the shaft and a head of `head` at `to`. */
export function arrowPath(from: Pt, to: Pt, head: number): string {
  const len = distance(from, to);
  if (len < 1e-9) return '';
  const ux = (to.x - from.x) / len;
  const uy = (to.y - from.y) / len;
  const back = { x: to.x - ux * head, y: to.y - uy * head };
  const nx = -uy * head * 0.5;
  const ny = ux * head * 0.5;
  return [
    `M${f(from.x)} ${f(from.y)} L${f(to.x)} ${f(to.y)}`,
    `M${f(back.x + nx)} ${f(back.y + ny)} L${f(to.x)} ${f(to.y)} L${f(back.x - nx)} ${f(back.y - ny)}`,
  ].join(' ');
}

/** A dimension's path: the line and a tick across each end. */
export function dimPath(from: Pt, to: Pt, tick: number): string {
  const len = distance(from, to);
  if (len < 1e-9) return '';
  const nx = (-(to.y - from.y) / len) * tick * 0.5;
  const ny = ((to.x - from.x) / len) * tick * 0.5;
  return [
    `M${f(from.x)} ${f(from.y)} L${f(to.x)} ${f(to.y)}`,
    `M${f(from.x - nx)} ${f(from.y - ny)} L${f(from.x + nx)} ${f(from.y + ny)}`,
    `M${f(to.x - nx)} ${f(to.y - ny)} L${f(to.x + nx)} ${f(to.y + ny)}`,
  ].join(' ');
}

function shapePath(m: Markup, chord: number, head: number): string {
  const g = m.geometry;
  if (m.kind === 'cloud' && isPt(g.a) && isPt(g.b)) return cloudPath(g.a, g.b, chord);
  if (m.kind === 'arrow' && isPt(g.from) && isPt(g.to)) return arrowPath(g.from, g.to, head);
  if (m.kind === 'dim' && isPt(g.from) && isPt(g.to)) return dimPath(g.from, g.to, head);
  return '';
}

/** Where a markup's label (pin, text, dimension length) sits, in reference coordinates. */
function labelAt(m: Markup): Pt | null {
  const g = m.geometry;
  if ((m.kind === 'comment' || m.kind === 'text' || m.kind === 'cabinet_tag') && isPt(g.at))
    return g.at;
  if (m.kind === 'dim' && isPt(g.from) && isPt(g.to))
    return { x: (g.from.x + g.to.x) / 2, y: (g.from.y + g.to.y) / 2 };
  return null;
}

// A new comment or text at a point, or (editId) an existing comment's text being changed.
type Form = { kind: 'comment' | 'text'; at: Pt; editId?: string };

export function MarkupLayer(props: {
  store: MarkupStore;
  view: ReferenceView;
  plan: MarkupLayerPlan;
  lock: MarkupLock;
  // EZD-906: the Convert tool, with Edit model.
  convert?: ConvertProp;
}): ReactElement | null {
  const t = useT();
  const { store, view, plan, lock } = props;
  const s = useMarkupState(store);
  const online = useOnline();
  const [chosenTool, setTool] = useState<MarkupTool>('pick');
  const [first, setFirst] = useState<Pt | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  // Pick on a reference entity: highlighted with "{layer} · {type}"; entities are read only.
  const [entity, setEntity] = useState<ReturnType<typeof entityPick>>(null);
  const referenceId = useSyncReference(view);
  const groupRef = useRef<SVGGElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const handle = plan.handle;
  // EZD-906: the Convert tool (on only while the viewer may edit) and its picks.
  const convert = useMemo(
    () => asConvert(props.convert, store.projectId, view),
    [props.convert, store.projectId, view],
  );
  const [convertChosen, setConvertChosen] = useState(false);
  const converting = convertChosen && convert !== null && convert.may;
  const [picks, setPicks] = useState<ConvertPicks>(NO_PICKS);
  const [sending, setSending] = useState(false);
  const [sendFailed, setSendFailed] = useState(false);

  // Markups load when reference mode opens (this layer mounts) and for a new reference (Settled "Live updates").
  useEffect(() => {
    if (referenceId !== null) void store.load(referenceId);
  }, [store, referenceId]);

  const access = { canAdd: s.canAdd, holdsLock: lock.holds, online };
  // A tool that turns off (the lock left, the connection dropped) is Pick until it is on again.
  const tool: MarkupTool = toolState(chosenTool, access).enabled ? chosenTool : 'pick';

  // The lock prop is a new object on every render of the editor. The pick below must not be set up again for that:
  // a render between a cloud drag's press and its lift would drop the press, and the cloud with it. So the epoch is
  // read through a ref, at the moment of the write.
  const epochRef = useRef(lock.epoch);
  useLayoutEffect(() => {
    epochRef.current = lock.epoch;
  }, [lock.epoch]);
  // The plan's pick: each canvas click while a drawing tool is on gives one reference point.
  const add = useCallback(
    async (
      kind: Markup['kind'] & string,
      geometry: Record<string, unknown>,
      text: string | null,
    ) => {
      setBusy(true);
      try {
        await store.add({
          kind: kind as 'cloud',
          geometry,
          text,
          lockEpoch: kind === 'comment' ? null : epochRef.current(),
        });
      } finally {
        setBusy(false);
      }
    },
    [store],
  );
  useEffect(() => {
    if (tool === 'pick' || form !== null || busy || converting) return;
    // Cloud (Settled "Tool geometry"): a two-corner drag, or a click at each corner (EZD-232's two gestures).
    if (tool === 'cloud' && first === null) {
      return plan.pickPress('reference', CLOUD_DRAG_PX, (a, b) => {
        if (b === null) setFirst({ x: a.x, y: a.y });
        else void add('cloud', { a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y } }, null);
      });
    }
    return plan.pickPoint('reference', (p) => {
      const at = { x: p.x, y: p.y };
      if (tool === 'comment' || tool === 'text') {
        setDraft('');
        setForm({ kind: tool, at });
        return;
      }
      if (first === null) {
        setFirst(at);
        return;
      }
      setFirst(null);
      if (tool === 'cloud') void add('cloud', { a: first, b: at }, null);
      else if (tool === 'arrow') void add('arrow', { from: first, to: at }, null);
      else void add('dim', { from: first, to: at, length: distance(first, at) }, null);
    });
  }, [plan, tool, form, first, busy, add, converting]);

  // EZD-906: Convert: a click picks (or drops) the entity under it; a drag picks every entity inside the box.
  useEffect(() => {
    if (!converting) return;
    return plan.pickPress('reference', CLOUD_DRAG_PX, (a, b) => {
      if (b === null) {
        const hit = plan.referenceEntityAt(
          applyAlignment(view.get().alignment, { x: a.x, y: a.y }),
          SNAP_CAPTURE_PX,
        );
        setPicks((prev) => addPicks(prev, hit === null ? [] : [hit], true));
      } else {
        // The reference's own index (file inches, as the press's points); none while it is not drawn here.
        const shown = plan.handle.referenceSnap?.()?.shownLayers?.();
        const hits = shown ? referenceRecordsIn(shown, { x: a.x, y: a.y }, { x: b.x, y: b.y }) : [];
        setPicks((prev) => addPicks(prev, hits, false));
      }
    });
  }, [plan, converting, view]);
  const send = useCallback(async () => {
    if (convert === null || pickedCount(picks) === 0) return;
    setSending(true);
    setSendFailed(false);
    try {
      await convert.start(picksBody(picks));
    } catch {
      setSendFailed(true);
    } finally {
      setSending(false);
    }
  }, [convert, picks]);

  // Pick: a canvas click (not on a markup) shows the reference entity under it, or clears it.
  useEffect(() => {
    if (tool !== 'pick' || converting) return;
    return plan.onPlanClick((model) => {
      const hit = plan.referenceEntityAt(model, SNAP_CAPTURE_PX);
      setEntity(hit === null ? null : entityPick(hit));
      if (hit !== null) store.select(null);
    });
  }, [plan, tool, store, converting]);
  const shownEntity = tool === 'pick' && !converting ? entity : null;

  const selected = s.markups.find((m) => m.id === s.selected) ?? null;
  const deletable =
    selected !== null &&
    mayDelete(selected, {
      me: s.me,
      canAdd: s.canAdd,
      canEditModel: s.canEditModel,
      holdsLock: lock.holds,
      online,
    });
  const remove = useCallback(() => {
    if (selected === null || !deletable) return;
    void store.remove(selected.id, selected.kind === 'comment' ? null : lock.epoch());
  }, [selected, deletable, store, lock]);

  // Esc drops the field or the first point, then goes back to Pick; Delete removes the selected markup.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing =
        e.target instanceof HTMLElement &&
        (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA');
      if (e.key === 'Escape' && converting) {
        if (pickedCount(picks) > 0) setPicks(NO_PICKS);
        else setConvertChosen(false);
      } else if (e.key === 'Escape') {
        if (form !== null) setForm(null);
        else if (first !== null) setFirst(null);
        else if (tool !== 'pick') setTool('pick');
        else {
          store.select(null);
          setEntity(null);
        }
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && !typing && selected !== null) {
        // The markup's Delete only: the model selection's own Delete (edit controller) does not run too.
        e.preventDefault();
        e.stopImmediatePropagation();
        remove();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [form, first, tool, selected, remove, store, converting, picks]);

  // A Markup tab row's zoom: the view is centred on the markup.
  useEffect(
    () =>
      store.onFocus((p) => {
        const v = handle.getView();
        const c = handle.getViewCenter();
        if (c === null) return;
        handle.setView({ x: v.x + p.x - c.x, y: v.y + p.y - c.y, ppi: v.ppi });
      }),
    [store, handle],
  );

  // Reference coordinates to the region: the alignment, then the plan's camera. Written onto the elements on every
  // camera change, never through React state.
  const write = useCallback(() => {
    const a = view.get().alignment;
    const toScreen = (p: Pt) => handle.modelToScreen(applyAlignment(a, p));
    const o = toScreen({ x: 0, y: 0 });
    const x = toScreen({ x: 1, y: 0 });
    const y = toScreen({ x: 0, y: 1 });
    groupRef.current?.setAttribute(
      'transform',
      `matrix(${x.x - o.x} ${x.y - o.y} ${y.x - o.x} ${y.y - o.y} ${o.x} ${o.y})`,
    );
    for (const el of rootRef.current?.querySelectorAll<HTMLElement>('[data-at]') ?? []) {
      const at = JSON.parse(el.dataset.at ?? 'null') as Pt | null;
      if (at === null) continue;
      const p = toScreen(at);
      el.style.transform = `translate(${f(p.x)}px, ${f(p.y)}px)`;
    }
  }, [view, handle]);
  useLayoutEffect(() => {
    write();
  });
  useEffect(() => handle.onCameraChange(write), [handle, write]);
  useEffect(() => view.subscribe(write), [view, write]);

  const perPaper = modelInPerPaperIn(planAnnotation(handle.getScale()));
  const chord = REVISION_SCALLOP_PAPER_IN * perPaper;
  const head = HEAD_PAPER_IN * perPaper;
  const picking = tool === 'pick';
  const tools = MARKUP_TOOLS.filter((k) => k === 'pick' || s.canAdd);
  const lockNote = s.canAdd && online && !lock.holds;
  const errorKey: MessageKey | null =
    s.error === null
      ? null
      : s.error === 'stale_lock_epoch'
        ? 'office.reference.markup_lock_note'
        : 'office.reference.markup_failed';

  const post = async () => {
    if (form === null) return;
    const text = draft.trim();
    if (text === '') return;
    if (form.editId !== undefined) {
      setBusy(true);
      try {
        await store.editText(form.editId, text);
      } finally {
        setBusy(false);
      }
    } else await add(form.kind, { at: form.at }, text);
    setForm(null);
    setDraft('');
  };

  return (
    <div
      ref={rootRef}
      className={styles.layer}
      data-testid="markup-layer"
      data-tool={converting ? 'convert' : tool}
      data-busy={busy}
    >
      <div
        className={styles.toolbar}
        role="toolbar"
        aria-label={t('office.reference.markup_tools')}
      >
        {tools.map((k) => {
          const st = toolState(k, access);
          return (
            <button
              key={k}
              type="button"
              className={`${styles.tool} ${touch.target}`}
              data-testid={`markup-tool-${k}`}
              aria-pressed={tool === k && !converting}
              disabled={!st.enabled}
              onClick={() => {
                setTool(k);
                setFirst(null);
                setForm(null);
                setConvertChosen(false);
              }}
            >
              <Icon name={TOOL_ICON[k]} size={18} />
              <span>{t(TOOL_LABEL[k])}</span>
            </button>
          );
        })}
        {convert !== null ? (
          <button
            type="button"
            className={`${styles.tool} ${touch.target}`}
            data-testid="markup-tool-convert"
            aria-pressed={converting}
            disabled={!convert.may}
            onClick={() => {
              setTool('pick');
              setFirst(null);
              setForm(null);
              setEntity(null);
              setSendFailed(false);
              setConvertChosen(true);
            }}
          >
            <Icon name="select_all" size={18} />
            <span>{t('office.reference.tool_convert')}</span>
          </button>
        ) : null}
      </div>
      {converting ? (
        <div className={styles.note} data-testid="convert-bar">
          <span data-testid="convert-hint">
            {pickedCount(picks) === 0
              ? t('office.reference.convert_hint')
              : t('office.reference.convert_picked', { count: pickedCount(picks) })}
          </span>
          <button
            type="button"
            className={styles.post}
            data-testid="convert-send"
            disabled={sending || pickedCount(picks) === 0}
            onClick={() => void send()}
          >
            {t('office.reference.convert_send')}
          </button>
          {sendFailed ? (
            <span role="alert" data-testid="convert-failed">
              {t('office.reference.convert_failed')}
            </span>
          ) : null}
        </div>
      ) : null}
      {s.canAdd && !online ? (
        <p className={styles.note} data-testid="markup-offline">
          {t(
            lock.holds
              ? 'office.reference.markup_offline_kept'
              : 'office.reference.markup_needs_connection',
          )}
        </p>
      ) : lockNote ? (
        <p className={styles.note} data-testid="markup-lock-note">
          {t('office.reference.markup_lock_note')}
        </p>
      ) : null}
      {errorKey !== null && !(errorKey === 'office.reference.markup_lock_note' && lockNote) ? (
        <p className={styles.note} role="alert" data-testid="markup-error">
          {t(errorKey)}
        </p>
      ) : null}
      <svg className={styles.svg} aria-hidden="true" data-testid="markup-svg">
        <g ref={groupRef}>
          {shownEntity !== null ? (
            <path className={styles.entity} d={shownEntity.d} data-testid="markup-entity-path" />
          ) : null}
          {converting
            ? [...picks].flatMap(([layer, records]) =>
                [...records].map(([record, g]) => {
                  const hit = entityPick({ layer, type: null, segments: [...g] });
                  return hit === null ? null : (
                    <path
                      key={`${layer}\u0000${record}`}
                      className={styles.entity}
                      d={hit.d}
                      data-testid="convert-picked-path"
                    />
                  );
                }),
              )
            : null}
          {s.eye
            ? s.markups.map((m) => {
                const d = shapePath(m, chord, head);
                if (d === '') return null;
                const on = s.selected === m.id;
                return (
                  <g
                    key={m.id}
                    data-testid={`markup-shape-${m.id}`}
                    data-kind={m.kind}
                    data-queued={m.queued === true ? 'true' : undefined}
                  >
                    <path d={d} className={on ? `${styles.shape} ${styles.on}` : styles.shape} />
                    <path
                      d={d}
                      className={picking ? styles.hit : styles.noHit}
                      onClick={() => store.select(m.id)}
                    />
                  </g>
                );
              })
            : null}
        </g>
      </svg>
      {shownEntity !== null ? (
        <div className={styles.anchor} data-at={JSON.stringify(shownEntity.at)}>
          <span className={styles.entityLabel} data-testid="markup-entity">
            {shownEntity.type === ''
              ? shownEntity.layer
              : t('office.reference.entity_label', {
                  layer: shownEntity.layer,
                  type: shownEntity.type,
                })}
          </span>
        </div>
      ) : null}
      {s.eye
        ? s.markups.map((m) => {
            const at = labelAt(m);
            if (at === null) return null;
            const data = { 'data-at': JSON.stringify(at) };
            if (m.kind === 'comment') {
              const on = s.selected === m.id;
              return (
                <div key={m.id} className={styles.anchor} {...data}>
                  <button
                    type="button"
                    className={`${styles.pin} ${touch.hitArea} ${on ? styles.on : ''}`}
                    data-testid={`markup-pin-${m.id}`}
                    aria-pressed={on}
                    aria-label={bubbleHead(m, t)}
                    onClick={() => store.select(on ? null : m.id)}
                  >
                    {m.number}
                  </button>
                  {on ? (
                    <div className={styles.bubble} data-testid="markup-bubble">
                      <strong className={styles.bubbleHead}>{bubbleHead(m, t)}</strong>
                      <span>{m.text}</span>
                      {deletable ? (
                        <button
                          type="button"
                          className={styles.link}
                          data-testid="markup-edit"
                          onClick={() => {
                            setDraft(m.text ?? '');
                            setForm({ kind: 'comment', at, editId: m.id });
                          }}
                        >
                          {t('office.reference.markup_edit')}
                        </button>
                      ) : null}
                      {deletable ? (
                        <button
                          type="button"
                          className={styles.link}
                          data-testid="markup-delete"
                          onClick={remove}
                        >
                          {t('office.reference.markup_delete')}
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              );
            }
            return (
              <div key={m.id} className={styles.anchor} {...data}>
                <span
                  className={`${styles.label} ${m.kind === 'dim' ? styles.dimLabel : ''} ${s.selected === m.id ? styles.on : ''}`}
                  data-testid={`markup-label-${m.id}`}
                  onClick={picking ? () => store.select(m.id) : undefined}
                >
                  {m.kind === 'dim' && typeof m.geometry.length === 'number'
                    ? dimLabel(m.geometry.length)
                    : m.text}
                </span>
              </div>
            );
          })
        : null}
      {selected !== null && selected.kind !== 'comment' && deletable ? (
        <div className={styles.selectedBar}>
          <button
            type="button"
            className={`${styles.tool} ${touch.target}`}
            data-testid="markup-delete"
            onClick={remove}
          >
            <Icon name="delete" size={18} />
            <span>{t('office.reference.markup_delete')}</span>
          </button>
        </div>
      ) : null}
      {first !== null ? (
        <div
          className={styles.anchor}
          data-at={JSON.stringify(first)}
          data-testid="markup-first-point"
        >
          <span className={styles.dot} />
        </div>
      ) : null}
      {form !== null ? (
        <div className={styles.anchor} data-at={JSON.stringify(form.at)}>
          <form
            className={styles.bubble}
            data-testid="markup-form"
            onSubmit={(e) => {
              e.preventDefault();
              void post();
            }}
          >
            <input
              className={styles.input}
              data-testid="markup-input"
              autoFocus
              maxLength={1000}
              value={draft}
              aria-label={t(
                form.kind === 'comment'
                  ? 'office.reference.comment_placeholder'
                  : 'office.reference.text_placeholder',
              )}
              placeholder={t(
                form.kind === 'comment'
                  ? 'office.reference.comment_placeholder'
                  : 'office.reference.text_placeholder',
              )}
              onChange={(e) => setDraft(e.currentTarget.value)}
            />
            <div className={styles.actions}>
              <button
                type="button"
                className={styles.link}
                data-testid="markup-cancel"
                onClick={() => setForm(null)}
              >
                {t('office.reference.markup_cancel')}
              </button>
              <button
                type="submit"
                className={styles.post}
                data-testid="markup-post"
                disabled={busy || draft.trim() === ''}
              >
                {t(
                  form.editId !== undefined
                    ? 'office.reference.markup_save'
                    : 'office.reference.markup_post',
                )}
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}

function useSyncReference(view: ReferenceView): string | null {
  const read = () => view.get().referenceId;
  return useSyncExternalStore(view.subscribe, read, read);
}
