'use client';
// EZD-1108 (S08 Layout "Inspector (Step 2): Style presets, the four ways to direct the render, Quality tiers, Selections
// (not visible in render), approval note, Generate button"; S08 Controls "Style preset tiles", "Direct: From model",
// "Direct: Tap surface", "Direct: Type instruction", "Direct: Paint mask", "Selections list", "Approval note"; board
// S08Render inspector; AC-EZD-1108-1, -2; vault/build/assumptions/EZD-1108.md). The Render screen's inspector: the
// style tiles (drawn in CSS, so a press loads nothing and asks nothing), the four ways to direct the render and their
// inputs, the selections not visible in the render and the approval note. EZD-1109: the Quality cards (after the
// direction, as the board) and Generate (under the approval note).
import { useParams } from 'next/navigation';
import { useEffect, useMemo, useState, useSyncExternalStore, type ReactElement, type ReactNode } from 'react';
import { Icon } from '../../components/icon/Icon';
import type { IconName } from '../../components/icon/icon-names.generated';
import { fetchEdgeProfiles, type EdgeProfile } from '../../editor/countertops/edge-profile';
import type { Objects } from '../../editor/model/patches';
import type { ValueStore } from '../../editor/shared/value-store';
import { useT } from '../../lib/messages';
import type { MessageKey } from '../../server/messages/catalog';
import type { RenderSetupState } from './angle';
import type { Generate } from './generate';
import { GenerateButton } from './GenerateButton';
import { QualityPanel } from './QualityPanel';
import {
  BRUSH_MAX,
  BRUSH_MIN,
  clearMask,
  DIRECT_TOOLS,
  directOf,
  INSTRUCTION_MAX,
  maskPainted,
  presetOf,
  removeTap,
  setBrush,
  setBrushMode,
  setInstruction,
  setStyle,
  setTool,
  STYLE_PRESETS,
  type DirectTool,
  type StylePreset,
} from './direct';
import { PREVIEW_TINTS } from './preview-tint';
import {
  choiceDate,
  countertopProfileIds,
  selectionKey,
  selectionsOf,
  type SelectionRow,
  type SentOffers,
} from './selections';
import { useAngleName } from './RenderSetup';
import { useSetup } from './StepBar';
import styles from './RenderSetup.module.css';

const PRESET_LABEL: Record<StylePreset, MessageKey> = {
  Daylight: 'office.render_setup.style.preset.daylight',
  Golden: 'office.render_setup.style.preset.golden',
  Airy: 'office.render_setup.style.preset.airy',
  Evening: 'office.render_setup.style.preset.evening',
};

// Board S08Render order: Tap a surface, Type an instruction, Paint a mask, From model.
const TOOL: Record<DirectTool, { label: MessageKey; icon: IconName }> = {
  tap: { label: 'office.render_setup.direct.tool.tap', icon: 'ads_click' },
  type: { label: 'office.render_setup.direct.tool.type', icon: 'title' },
  mask: { label: 'office.render_setup.direct.tool.mask', icon: 'draw' },
  model: { label: 'office.render_setup.direct.tool.model', icon: 'category' },
};

const SELECTION_LABEL: Record<SelectionRow, MessageKey> = {
  countertop_edge: 'office.render_setup.selections.countertop_edge',
  cabinet_finish: 'office.render_setup.selections.cabinet_finish',
  hardware: 'office.render_setup.selections.hardware',
  grout: 'office.render_setup.selections.grout',
};

/** Whether a tool has inputs on the setup (From model always: it is the base). */
function toolHasInputs(tool: DirectTool, s: RenderSetupState): boolean {
  const d = directOf(s);
  if (tool === 'model') return true;
  if (tool === 'tap') return d.taps.length > 0;
  if (tool === 'type') return d.instruction.trim() !== '';
  return maskPainted(d.mask);
}

function ToolBody({ setup }: { setup: ValueStore<RenderSetupState> }): ReactElement {
  const t = useT();
  const state = useSetup(setup);
  const d = directOf(state);
  switch (d.tool) {
    case 'model':
      return (
        <p className={styles.hint} data-testid="render-direct-model">
          {t('office.render_setup.direct.model_hint')}
        </p>
      );
    case 'type':
      return (
        <label className={styles.field}>
          <span className={styles.label}>{t('office.render_setup.direct.instruction_label')}</span>
          <textarea
            className={styles.instruction}
            rows={3}
            maxLength={INSTRUCTION_MAX}
            placeholder={t('office.render_setup.direct.instruction_placeholder')}
            value={d.instruction}
            data-testid="render-instruction"
            onChange={(e) => setup.set(setInstruction(setup.get(), e.currentTarget.value))}
          />
        </label>
      );
    case 'tap':
      return (
        <div className={styles.toolBody}>
          <p className={styles.hint}>{t('office.render_setup.direct.tap_hint')}</p>
          {d.taps.length > 0 ? (
            <ul className={styles.tapList} data-testid="render-taps">
              {d.taps.map((tap, i) => (
                <li key={i} className={styles.tapRow} data-testid="render-tap-row">
                  <span className={styles.tapNum} aria-hidden="true">
                    {i + 1}
                  </span>
                  <span className={styles.rowText}>
                    {t('office.render_setup.direct.tap_surface', { n: i + 1 })}
                    <span className={styles.rowSub} data-testid="render-tap-finish">
                      {tap.finish?.name ?? t('office.render_setup.direct.tap_no_finish')}
                    </span>
                  </span>
                  <button
                    type="button"
                    className={styles.small}
                    data-testid="render-tap-remove"
                    onClick={() => setup.set(removeTap(setup.get(), i))}
                  >
                    {t('office.render_setup.direct.tap_remove')}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      );
    case 'mask':
      return (
        <div className={styles.toolBody}>
          <p className={styles.hint}>{t('office.render_setup.direct.mask_hint')}</p>
          <label className={styles.field}>
            <span className={styles.label}>{t('office.render_setup.direct.brush')}</span>
            <input
              type="range"
              min={BRUSH_MIN}
              max={BRUSH_MAX}
              value={d.brush}
              data-testid="render-brush"
              onChange={(e) => setup.set(setBrush(setup.get(), Number(e.currentTarget.value)))}
            />
          </label>
          <div className={styles.toolRow}>
            {(['paint', 'erase'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                className={styles.small}
                aria-pressed={d.brushMode === mode}
                data-testid={`render-brush-${mode}`}
                onClick={() => setup.set(setBrushMode(setup.get(), mode))}
              >
                {t(
                  mode === 'paint'
                    ? 'office.render_setup.direct.paint'
                    : 'office.render_setup.direct.erase',
                )}
              </button>
            ))}
            <button
              type="button"
              className={styles.small}
              disabled={d.mask === null}
              data-testid="render-mask-clear"
              onClick={() => setup.set(clearMask(setup.get()))}
            >
              {t('office.render_setup.direct.clear_mask')}
            </button>
          </div>
        </div>
      );
  }
}

/** GET /api/projects/[id]/selections: the client sends' offers with the client's choice or open (EZD-1211). */
async function fetchSentOffers(projectId: string): Promise<SentOffers> {
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/selections`, {
    cache: 'no-store',
    credentials: 'same-origin',
  });
  if (res.status !== 200) throw new Error('selections_load_failed');
  const body = (await res.json()) as Partial<SentOffers>;
  return { sent: body.sent === true, offers: Array.isArray(body.offers) ? body.offers : [] };
}

export function StylePanel({
  setup,
  objects,
  generate = null,
  device = null,
}: {
  setup: ValueStore<RenderSetupState>;
  /** The model shown, for the selections list. */
  objects: Objects | null;
  /** EZD-1109: the page's Quality and Generate state (generate.ts). */
  generate?: Generate | null;
  /** EZD-1105: Render on this device, under the Photoreal card. */
  device?: ReactNode;
}): ReactElement {
  const t = useT();
  const state = useSetup(setup);
  const name = useAngleName(state.angle);
  const preset = presetOf(state);
  const tool = directOf(state).tool;
  // The edge profile library, read once when the model has a profile picked (never on a tile press).
  const hasProfile = useMemo(() => countertopProfileIds(objects).length > 0, [objects]);
  const [profiles, setProfiles] = useState<readonly EdgeProfile[] | null>(null);
  useEffect(() => {
    if (!hasProfile || profiles !== null) return;
    let live = true;
    fetchEdgeProfiles()
      .then((list) => live && setProfiles(list))
      .catch(() => live && setProfiles([]));
    return () => {
      live = false;
    };
  }, [hasProfile, profiles]);
  // EZD-1211: the client sends' selection rows, read once; until they arrive (and for a project with no client send)
  // the list is the model's.
  const projectId = useParams<{ id?: string }>()?.id ?? null;
  const [sent, setSent] = useState<SentOffers | null>(null);
  useEffect(() => {
    if (projectId === null) return;
    let live = true;
    fetchSentOffers(projectId)
      .then((r) => live && setSent(r))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [projectId]);
  const selections = selectionsOf(
    objects,
    (id) => profiles?.find((p) => p.id.toLowerCase() === id.toLowerCase())?.name ?? null,
    sent,
  );
  return (
    <div className={styles.panel} data-testid="render-style-panel">
      <div className={styles.head}>
        <h2 className={styles.title}>{t('office.render_setup.style.title')}</h2>
        {name !== null ? (
          <p className={styles.hint} data-testid="render-style-step">
            {t('office.render_setup.style.step', { angle: name })}
          </p>
        ) : null}
      </div>
      <section className={styles.section} aria-label={t('office.render_setup.style.presets')}>
        <ul className={styles.presets}>
          {STYLE_PRESETS.map((p) => (
            <li key={p}>
              <button
                type="button"
                className={styles.preset}
                aria-pressed={p === preset}
                data-testid={`render-style-${p}`}
                onClick={() => setup.set(setStyle(setup.get(), p))}
              >
                <span className={styles.presetSwatch} data-preset={p} aria-hidden="true">
                  <span
                    className={styles.presetTint}
                    style={{
                      background: PREVIEW_TINTS[p].color,
                      opacity: Math.min(1, PREVIEW_TINTS[p].opacity * 2),
                      mixBlendMode: PREVIEW_TINTS[p].blend,
                    }}
                  />
                </span>
                <span className={styles.tileName}>{t(PRESET_LABEL[p])}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>
      <section className={styles.section} aria-labelledby="render-direct-title">
        <h3 id="render-direct-title" className={styles.label}>
          {t('office.render_setup.direct.title')}
        </h3>
        <div className={styles.tools}>
          {DIRECT_TOOLS.map((id) => (
            <button
              key={id}
              type="button"
              className={styles.tool}
              aria-pressed={id === tool}
              data-testid={`render-direct-${id}-tool`}
              data-set={toolHasInputs(id, state) ? true : undefined}
              onClick={() => setup.set(setTool(setup.get(), id))}
            >
              <Icon name={TOOL[id].icon} size={16} />
              {t(TOOL[id].label)}
            </button>
          ))}
        </div>
        <ToolBody setup={setup} />
      </section>
      {generate !== null ? <QualityPanel generate={generate} device={device} /> : null}
      <section className={styles.section} aria-labelledby="render-selections-title">
        <div className={styles.selections} data-testid="render-selections">
          <div className={styles.selectionsHead}>
            <Icon name="rule" size={16} />
            <h3 id="render-selections-title" className={styles.selectionsTitle}>
              {t('office.render_setup.selections.title')}
            </h3>
            <span className={styles.selectionsNote}>
              {t('office.render_setup.selections.note')}
            </span>
          </div>
          {selections.map((s) => (
            <div
              key={selectionKey(s)}
              className={styles.selection}
              data-testid="render-selection"
              data-row={s.row}
              data-status={s.status}
            >
              <span className={styles.selectionName}>
                {s.row === 'offer' ? s.label : t(SELECTION_LABEL[s.row])}
              </span>
              <span className={styles.selectionValue}>
                {s.value ?? (s.pending ? '…' : t('office.render_setup.selections.none'))}
                <span className={styles.selectionOpen}>
                  {' · '}
                  {s.status === 'chosen'
                    ? s.chosenAt !== undefined
                      ? t('office.render_setup.selections.client_chose_on', { date: choiceDate(s.chosenAt) })
                      : t('office.render_setup.selections.client_chose')
                    : t('office.render_setup.selections.open')}
                </span>
              </span>
            </div>
          ))}
        </div>
      </section>
      <p className={styles.approval} data-testid="render-approval-note">
        <Icon name="verified_user" size={16} />
        <span>
          {t('office.render_setup.approval.lead')}{' '}
          <b>{t('office.render_setup.approval.approve')}</b>
          {t('office.render_setup.approval.then')} <b>{t('office.render_setup.approval.ready')}</b>
          {t('office.render_setup.approval.per_role')}
        </span>
      </p>
      {generate !== null ? <GenerateButton setup={setup} generate={generate} /> : null}
    </div>
  );
}

/** The status bar's Style (S08 Layout "Status bar adds ... Style"). */
export function StyleStatus({
  setup,
}: {
  setup: ValueStore<RenderSetupState>;
}): ReactElement | null {
  const t = useT();
  const state = useSyncExternalStore(setup.subscribe, setup.get, setup.get);
  if (state.angle === null) return null;
  return (
    <span className={styles.statusItem} data-testid="render-status-style">
      <span className={styles.statusKey}>{t('office.render_setup.status.style')}</span>
      {t(PRESET_LABEL[presetOf(state)])}
    </span>
  );
}
