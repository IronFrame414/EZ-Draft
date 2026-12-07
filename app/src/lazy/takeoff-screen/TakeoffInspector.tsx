// EZD-1613 (S19 Layout "inspector with waste factors and line source"; S19 Controls "Waste factor input per material ...
// editable per project", "Tile pattern select | Straight / diagonal / herringbone | Affects waste"; S19 Decision 2
// "per-project overrides need Edit model and the edit lock"; Q-0697 03; board S19; vault/build/assumptions/EZD-1613.md
// Settled "Line click", "States" "View-only (no lock): inspector edits disabled"): the Takeoff tab's inspector.
// - The picked line: its label, room and trade, "Show on plan", and its source (measured, waste, with waste, order).
// - A tile line's pattern (the tile layout it is measured with, EZD-733), changed in the model as one undo step.
// - Waste by material: the project's waste factors (the copy made from the company's at create, Q-0697 03), saved
//   through Project settings (PATCH /api/projects/[id]/settings with the lock epoch); the takeoff recomputes when the
//   Defaults are read again.
import { useState, type ReactElement } from 'react';
import { CURRENT_SCHEMA_VERSION, parseStoredObject } from '@ezdraft/geometry';
import { Tab, Tabs } from '../../components/panel/Tabs';
import type { Change, Objects } from '../../editor/model/patches';
import { useStoreValue } from '../../editor/shared/use-store-value';
import { useT } from '../../lib/messages';
import { tradeKey, type TakeoffViewLine } from '../../lib/takeoff/takeoff-lines';
import type { MessageKey } from '../../server/messages/catalog';
import { amountText, lineLabel, orderText, roomLabel, type T } from './labels';
import { showOnPlan } from './TakeoffTable';
import { useTakeoffUi, type TakeoffPartProps } from './use-takeoff-screen';
import styles from './TakeoffScreen.module.css';

export const TILE_PATTERNS = ['straight', 'diagonal', 'herringbone'] as const;
export type TilePatternChoice = (typeof TILE_PATTERNS)[number];

/** The project's waste factors the inspector edits (the per-project waste keys the takeoff reads). */
export const PROJECT_WASTE = ['tile', 'drywall', 'paint', 'trim', 'countertop'] as const;

/** The tile layout a tile line is measured with (its first tile_layout source); null for none. */
export function tileLayoutOf(line: TakeoffViewLine, objects: Objects): string | null {
  if (line.item !== 'floor_tile' && line.item !== 'wall_tile') return null;
  return line.sourceIds.find((id) => objects.get(id)?.type === 'tile_layout') ?? null;
}

/** The change that sets a tile layout's pattern; null when nothing changes or the object is not a valid layout. */
export function tilePatternChange(
  objects: Objects,
  id: string,
  pattern: TilePatternChoice,
): Change | null {
  const o = objects.get(id);
  if (o === undefined || o.type !== 'tile_layout') return null;
  const attributes = o.data.attributes as Record<string, unknown> | undefined;
  if (attributes?.pattern === pattern) return null;
  const data = { ...o.data, attributes: { ...attributes, pattern } };
  const r = parseStoredObject({
    id,
    type: 'tile_layout',
    schema_version: CURRENT_SCHEMA_VERSION,
    data,
  });
  if (!r.ok) return null;
  return {
    id,
    value: {
      type: 'tile_layout',
      schemaVersion: CURRENT_SCHEMA_VERSION,
      data: r.object.data as unknown as Record<string, unknown>,
    },
  };
}

/** Saves one project waste factor; answers whether it was saved. */
export async function saveProjectWaste(
  projectId: string,
  key: string,
  value: number,
  lockEpoch: number,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  try {
    const res = await fetchImpl(`/api/projects/${encodeURIComponent(projectId)}/settings`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ defaults: { [key]: value }, lockEpoch }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

const NO_OBJECTS: Objects = new Map();

const pctOf = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null;

function WasteInput({
  material,
  value,
  disabled,
  onSave,
  t,
}: {
  material: string;
  value: number | null;
  disabled: boolean;
  onSave: (v: number) => void;
  t: T;
}): ReactElement {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    const v = Number(draft);
    setDraft(null);
    if (draft.trim() === '' || !Number.isFinite(v) || v < 0 || v > 100 || v === value) return;
    onSave(v);
  };
  const label = t(`office.takeoff.material.${material}` as MessageKey);
  return (
    <label className={styles.wasteRow}>
      {label}
      <input
        className={styles.wasteInput}
        data-testid={`takeoff-waste-${material}`}
        inputMode="decimal"
        disabled={disabled}
        aria-label={label}
        value={draft ?? (value === null ? '' : String(value))}
        placeholder={value === null ? t('office.takeoff.set') : undefined}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
          if (e.key === 'Escape') setDraft(null);
        }}
      />
      %
    </label>
  );
}

export function TakeoffInspector(p: TakeoffPartProps): ReactElement {
  const t = useT() as T;
  const s = useTakeoffUi(p.ui);
  const { session } = p.ready;
  const defaults = useStoreValue(session.defaults, (d) => d.get(), {});
  const objects = useStoreValue(session.store, (st) => st.getState().objects, NO_OBJECTS);
  const [saveFailed, setSaveFailed] = useState(false);
  const line = s.lines?.find((l) => l.id === s.lineId) ?? null;
  const layout = line === null || s.source.kind !== 'live' ? null : tileLayoutOf(line, objects);
  const pattern =
    layout === null
      ? null
      : ((objects.get(layout)?.data.attributes as { pattern?: string } | undefined)?.pattern ??
        null);

  const save = (material: string, v: number) => {
    setSaveFailed(false);
    void saveProjectWaste(p.projectId, `waste_${material}`, v, session.model.lockEpoch).then(
      (ok) => {
        if (ok) void session.defaults.refresh();
        else setSaveFailed(true);
      },
    );
  };

  return (
    <div className={styles.inspector} data-testid="takeoff-inspector">
      {line === null ? (
        <p className={styles.note}>{t('office.takeoff.select_line')}</p>
      ) : (
        <>
          <div>
            <h2 className={styles.title} data-testid="takeoff-inspector-line">
              {lineLabel(line, t)}
            </h2>
            <span className={styles.sub}>
              {`${t(tradeKey(line.trade))} · ${roomLabel(line.roomName, t)}`}
            </span>
          </div>
          <button
            type="button"
            className={styles.rowButton}
            data-testid="takeoff-show-on-plan"
            onClick={() => showOnPlan(p, line)}
          >
            {t('office.takeoff.show_on_plan')}
          </button>
          <div>
            <div className={styles.label}>{t('office.takeoff.line_source')}</div>
            <div className={styles.sourceBox} data-testid="takeoff-line-source">
              <span>{t('office.takeoff.src.measured')}</span>
              <span>{amountText(line.qty, line.unit, t)}</span>
              {line.waste !== null && line.waste.pct !== null ? (
                <>
                  <span>
                    {t('office.takeoff.src.waste', {
                      pct: line.waste.pct,
                      material: t(`office.takeoff.material.${line.waste.material}` as MessageKey),
                    })}
                  </span>
                  <span>{line.total === null ? '' : amountText(line.total, line.unit, t)}</span>
                </>
              ) : null}
              {orderText(line, t) !== null ? (
                <>
                  <span>{t('office.takeoff.src.order')}</span>
                  <span>{orderText(line, t)}</span>
                </>
              ) : null}
            </div>
          </div>
          {layout !== null ? (
            <div>
              <div className={styles.label}>{t('office.takeoff.tile_pattern')}</div>
              <Tabs kind="radio" look="segments" label={t('office.takeoff.tile_pattern')}>
                {TILE_PATTERNS.map((pt) => {
                  const extra = pctOf(defaults[`pattern_${pt}`]);
                  return (
                    <Tab
                      key={pt}
                      selected={pattern === pt}
                      disabled={!p.mayEdit}
                      data-testid={`takeoff-pattern-${pt}`}
                      onClick={() => {
                        const change = tilePatternChange(
                          session.store.getState().objects,
                          layout,
                          pt,
                        );
                        if (change !== null) session.store.applyEdit([change]);
                      }}
                    >
                      {t(`office.takeoff.pattern.${pt}` as MessageKey)}
                      {extra === null ? null : ` ${extra}%`}
                    </Tab>
                  );
                })}
              </Tabs>
            </div>
          ) : null}
        </>
      )}
      <div>
        <div className={styles.wasteRow}>
          <span className={styles.label}>{t('office.takeoff.waste_by_material')}</span>
          <span className={`${styles.label} ${styles.count}`}>{t('office.takeoff.project')}</span>
        </div>
        {PROJECT_WASTE.map((m) => (
          <WasteInput
            key={m}
            material={m}
            value={pctOf(defaults[`waste_${m}`])}
            disabled={!p.mayEdit}
            onSave={(v) => save(m, v)}
            t={t}
          />
        ))}
        {saveFailed ? (
          <p className={styles.error} role="alert">
            {t('office.takeoff.save_failed')}
          </p>
        ) : null}
        <p className={styles.note}>{t('office.takeoff.waste_note')}</p>
      </div>
    </div>
  );
}
