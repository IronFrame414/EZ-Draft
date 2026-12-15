'use client';
// EZD-608 (S06 Layout "Inspector: Panel load calc (top) ..."; S06 Controls Load calc line rows, Appliance rating
// override, Service bar, Code info note; S06 States Loading "load calc "Calculating"", Error "calc failed (missing
// input) shows the missing input by name"; S06 Decisions 7; board S06Electrical "Panel load calc"; AC-EZD-608-1, -2;
// vault/build/assumptions/EZD-608.md): the main panel's load calc in the inspector while electrical mode is on. Every
// line with its basis, the total and amps at 240 V, the service bar and pill (green, amber at or above the Defaults
// threshold, red above 100% of service) and the code info note. With Edit model a line with loads opens to override
// each load's rating for this project, and the small-appliance and laundry lines to type their circuit counts; both
// read only while paused. Recomputed in the browser on every model change while on screen (S06 Data shown).
// EZD-615 (S06 Controls "Optional method toggle (not in mockup) | Inspector, load calc header | Off: NEC 220 standard
// method. On: optional method for existing dwellings. | Edit model. Available for every case.", "Load calc case select
// (not in mockup) | Inspector, load calc header"; S06 Decisions 10, 11; 09a the five cases; Q-0769; vault/build/
// assumptions/EZD-615.md): the header gains the toggle and the case select, and the case's outcome shows under the
// totals. The optional method's lines carry the not-yet-verified tag (09r).
// EZD-640 (Q-0181 "the load calculation picks from this list"; Q-0766; Q-0769 "common load picker" built in the style
// of the nearest board; 09s Rules; AC-EZD-640-2, -3; vault/build/assumptions/EZD-640.md): with Edit model an "Add load"
// list under the lines offers the company's common loads (Settings > Catalog, Appliance rating defaults) but the
// reference-only rows; a picked load reads the company's value on every calculation and can be taken out again. A
// line rated from a seed value carries the not-yet-verified tag.
import { useMemo, useState, useSyncExternalStore, type ReactElement } from 'react';
import { Icon } from '../../components/icon/Icon';
import { DEFAULT_CODE_EDITION, type CodeEdition } from '../../lib/code-edition/editions';
import { useT } from '../../lib/messages';
import type { MessageKey } from '../../server/messages/catalog';
import touch from '../../styles/touch.module.css';
import {
  useApplianceDefaults,
  useApplianceRatings,
  type ApplianceDefaultsSource,
} from '../../lib/appliance-ratings/defaults-source';
import { loadKindOf } from '../../lib/appliance-ratings/ratings';
import type { ModelStore } from '../model/model-store';
import type { ProjectDefaults } from '../project-defaults';
import { useDefault } from '../shared/use-default';
import { useStoreValue } from '../shared/use-store-value';
import type { ToolBase } from './DeviceTools';
import type { ReceiverSlot } from './receiver-slot';
import {
  addLoadChange,
  caseChange,
  countChange,
  removeLoadChange,
  loadCalcView,
  methodChange,
  loadWarningThreshold,
  overrideChange,
  type CaseView,
  type LineRow,
  type LineText,
  type LoadName,
  type ServiceView,
} from './load-calc-view';
import {
  LOAD_CALC_CASES,
  type LoadCalcCase,
  type LoadCalcError,
  type LoadCalcMethod,
} from '@ezdraft/geometry/electrical';
import styles from './LoadCalcInspector.module.css';
import { EmptyState } from '../../components/panel/PanelParts';

export type LoadCalcInspectorProps = {
  store: Pick<ModelStore, 'getState' | 'subscribe'>;
  /** The open project's Defaults, for "Load warning (% of service)" (Not set while absent). */
  /** EZD-2118: they also carry the project's code edition (`edition`), read as the status bar reads it. */
  projectDefaults?: (Pick<ProjectDefaults, 'get' | 'subscribe'> & Partial<Pick<ProjectDefaults, 'edition'>>) | null;
  /** A fixed code edition (tests); else the project's from its defaults, else the v1 default. */
  edition?: CodeEdition;
  /** Tests pass their own; the page shares one (lib/appliance-ratings/defaults-source.ts). */
  defaultsSource?: ApplianceDefaultsSource;
  /** Given with Edit model; `paused` while view only. The slot's base carries the store's applyEdit. */
  edit?: { slot: ReceiverSlot<ToolBase>; paused: boolean };
};

const LEVEL_CLASS = { ok: styles.ok, amber: styles.amber, red: styles.red } as const;

export function LoadCalcInspector({
  store,
  projectDefaults,
  edition: fixedEdition,
  defaultsSource,
  edit,
}: LoadCalcInspectorProps): ReactElement {
  const t = useT();
  // EZD-2118 (Q-0765): the project's edition, re-read with the defaults, so the method line, the code note and the
  // calc follow the same edition as the status bar's Code cell (ElectricalStatus.tsx).
  const projectEdition = useStoreValue(
    projectDefaults,
    (d) => d.edition?.() ?? DEFAULT_CODE_EDITION,
    DEFAULT_CODE_EDITION,
  );
  const edition = fixedEdition ?? projectEdition;
  const objects = useSyncExternalStore(
    store.subscribe,
    () => store.getState().objects,
    () => store.getState().objects,
  );
  const defaults = useApplianceDefaults(defaultsSource);
  const commonLoads = useApplianceRatings(defaultsSource);
  // Re-read on every defaults resync (EZD-116); null while Not set.
  const threshold = useDefault(projectDefaults, loadWarningThreshold);
  const nec = edition === 'fbc8_nec2020' ? 'nec2020' : 'nec2023';
  const view = useMemo(
    () => loadCalcView(objects, defaults, threshold, nec),
    [objects, defaults, threshold, nec],
  );
  const base = useStoreValue(edit?.slot, (slot) => slot.getState().base, null);
  const writable = edit !== undefined && !edit.paused && base !== null;
  const [open, setOpen] = useState<string | null>(null);
  const number = new Intl.NumberFormat(t.language);
  const tenths = new Intl.NumberFormat(t.language, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });

  const text = (l: LineText) => {
    const values: Record<string, string | number> = {};
    for (const [k, v] of Object.entries(l.values ?? {}))
      values[k] = typeof v === 'number' ? number.format(v) : v;
    return t(l.key, values);
  };
  const nameOf = (n: LoadName) => ('key' in n ? t(n.key) : n.text);

  const write = (change: ReturnType<typeof overrideChange>) => {
    if (!writable || base === null) return;
    if (change === null) {
      base.onMessage('office.electrical.load_calc.edit_failed');
      return;
    }
    base.store.applyEdit([change]);
  };

  // EZD-640: the common load picker; the reference-only rows (refrigerator, washer) are not offered (09s Rules).
  const pickable = commonLoads.filter((r) => loadKindOf(r.applianceType) !== null);
  const picker = (panelId: string) =>
    !writable || pickable.length === 0 ? null : (
      <select
        className={`${styles.select} ${styles.addLoad} ${touch.target}`}
        data-testid="load-calc-add-load"
        aria-label={t('office.electrical.load_calc.add_load')}
        value=""
        onChange={(e) => {
          const r = pickable.find((x) => x.applianceType === e.currentTarget.value);
          if (r !== undefined) write(addLoadChange(store.getState().objects, panelId, r));
        }}
      >
        <option value="">+ {t('office.electrical.load_calc.add_load')}</option>
        {pickable.map((r) => (
          <option key={r.applianceType} value={r.applianceType}>
            {r.name}
          </option>
        ))}
      </select>
    );

  const pill = (s: ServiceView) => {
    const key: MessageKey =
      s.level === 'red'
        ? 'office.electrical.load_calc.pill.over'
        : s.level === 'amber'
          ? 'office.electrical.load_calc.pill.amber'
          : 'office.electrical.load_calc.pill.ok';
    return (
      <span
        className={`${styles.pill} ${LEVEL_CLASS[s.level]}`}
        data-testid="load-calc-pill"
        data-level={s.level}
      >
        {t(key, { amps: s.amps, percent: s.percent })}
      </span>
    );
  };

  type Picked = { panelId: string; method: LoadCalcMethod; loadCase: LoadCalcCase | null };

  const controls = (p: Picked) => (
    <div className={styles.controls}>
      <button
        type="button"
        role="switch"
        aria-checked={p.method === 'optional'}
        className={`${styles.toggle} ${touch.target}`}
        data-testid="load-calc-optional"
        data-on={p.method === 'optional'}
        disabled={!writable}
        onClick={() =>
          write(
            methodChange(
              store.getState().objects,
              p.panelId,
              p.method === 'optional' ? 'standard' : 'optional',
            ),
          )
        }
      >
        <span className={styles.knob} aria-hidden="true" />
        {t('office.electrical.load_calc.optional')}
      </button>
      <label className={styles.caseLabel}>
        <span>{t('office.electrical.load_calc.case.label')}</span>
        <select
          className={`${styles.select} ${touch.target}`}
          data-testid="load-calc-case"
          value={p.loadCase ?? ''}
          disabled={!writable}
          onChange={(e) => {
            const v = e.currentTarget.value;
            const next = (LOAD_CALC_CASES as readonly string[]).includes(v) ? (v as LoadCalcCase) : null;
            write(caseChange(store.getState().objects, p.panelId, next));
          }}
        >
          <option value="">{t('office.electrical.load_calc.case.none')}</option>
          {LOAD_CALC_CASES.map((c) => (
            <option key={c} value={c}>
              {t(`office.electrical.load_calc.case.${c}`)}
            </option>
          ))}
        </select>
      </label>
    </div>
  );

  const header = (service: ServiceView | null, p: Picked | null) => (
    <>
      <div className={styles.header}>
        <div className={styles.titleBlock}>
          <h2 className={styles.title}>{t('office.electrical.load_calc.title')}</h2>
          <span className={styles.subtitle} data-testid="load-calc-method">
            {p?.method === 'optional'
              ? t(`office.electrical.load_calc.method_optional.${edition}`)
              : t(`office.electrical.load_calc.method.${edition}`)}
            {p?.method === 'optional' ? (
              <span className={styles.unverified} data-testid="load-calc-unverified">
                {' · '}
                {t('office.electrical.load_calc.unverified')}
              </span>
            ) : null}
          </span>
        </div>
        {service === null ? null : pill(service)}
      </div>
      {p === null ? null : controls(p)}
    </>
  );

  const caseResult = (c: CaseView | null) => {
    if (c === null) return null;
    const items: { text: string; level?: 'pass' | 'fail' }[] = [];
    if (c.state === 'missing') {
      for (const i of c.inputs)
        items.push({
          text: t('office.electrical.load_calc.case.enter', {
            input: t(`office.electrical.load_calc.case.input.${i}`),
          }),
        });
    } else {
      if (c.noChange === true) items.push({ text: t('office.electrical.load_calc.case.no_change') });
      if (c.nextServiceAmps !== undefined)
        items.push({
          text:
            c.nextServiceAmps === null
              ? t('office.electrical.load_calc.case.no_service_size')
              : t('office.electrical.load_calc.case.next_service', { n: c.nextServiceAmps }),
        });
      if (c.feeder !== undefined) {
        const a = tenths.format(c.feeder.ampsTenths / 10);
        items.push({
          text:
            c.feeder.breakerAmps === null
              ? t('office.electrical.load_calc.case.feeder_over', { a })
              : t('office.electrical.load_calc.case.feeder', { a, b: c.feeder.breakerAmps }),
        });
      }
      if (c.spaces !== undefined)
        items.push({
          text: t('office.electrical.load_calc.case.spaces', {
            open: number.format(c.spaces.open),
            needed: number.format(c.spaces.needed),
          }),
          level: c.spaces.pass ? 'pass' : 'fail',
        });
      if (c.pass !== null)
        items.push({
          text: t(c.pass ? 'office.electrical.load_calc.case.pass' : 'office.electrical.load_calc.case.fail'),
          level: c.pass ? 'pass' : 'fail',
        });
    }
    return (
      <div className={styles.caseResult} data-testid="load-calc-case-result" data-case={c.case}>
        {items.map((i, n) => (
          <span
            key={n}
            className={i.level === undefined ? undefined : i.level === 'pass' ? styles.casePass : styles.caseFail}
            data-testid="load-calc-case-item"
            data-level={i.level}
          >
            {i.text}
          </span>
        ))}
      </div>
    );
  };

  const note = (
    <p className={styles.note} data-testid="load-calc-code-note">
      <Icon name="info" size={14} />
      <span>{t(`office.electrical.load_calc.code_note.${edition}`)}</span>
    </p>
  );

  const errorText = (
    e: LoadCalcError,
    names: ReadonlyMap<string, LoadName>,
    evMissing: ReadonlyMap<string, 'outputAmps' | 'volts'>,
  ) => {
    switch (e.code) {
      case 'missing_floor_area':
        return t('office.electrical.load_calc.error.missing_floor_area');
      case 'missing_rating': {
        // EZD-673: a drawn EV charger names the field it lacks (Settled EZD-673 "EV charger line value").
        const field = evMissing.get(e.loadId);
        if (field === 'outputAmps') return t('office.electrical.load_calc.error.ev_output_amps');
        if (field === 'volts') return t('office.electrical.load_calc.error.ev_volts');
        const n = names.get(e.loadId);
        return t('office.electrical.load_calc.error.missing_rating', {
          name: n === undefined ? e.name : nameOf(n),
        });
      }
      case 'range_unsupported':
        return t('office.electrical.load_calc.error.cooking_over');
      case 'unknown_motor':
        return t('office.electrical.load_calc.error.unknown_motor');
    }
  };

  if (view.state === 'no_panel')
    return (
      <section className={styles.panel} data-testid="load-calc-inspector" data-state="no_panel">
        {header(null, null)}
        <EmptyState size="list" data-testid="load-calc-no-panel">
          {t('office.electrical.no_panel')}
        </EmptyState>
        {note}
      </section>
    );

  if (view.state === 'error')
    return (
      <section className={styles.panel} data-testid="load-calc-inspector" data-state="error">
        {header(null, view)}
        <ul className={styles.errors}>
          {view.errors.map((e, i) => (
            <li key={i} className={styles.error} data-testid="load-calc-error" data-code={e.code}>
              <Icon name="error" size={14} />
              <span>{errorText(e, view.names, view.evMissing)}</span>
              {writable && e.code === 'missing_rating' && view.pickedIds.has(e.loadId) ? (
                <button
                  type="button"
                  className={`${styles.removeLoad} ${touch.target}`}
                  data-testid="load-calc-remove-load"
                  aria-label={t('office.electrical.load_calc.remove_load', { name: e.name })}
                  onClick={() =>
                    write(removeLoadChange(store.getState().objects, view.panelId, e.loadId))
                  }
                >
                  <Icon name="close" size={14} />
                </button>
              ) : null}
            </li>
          ))}
        </ul>
        {picker(view.panelId)}
        {caseResult(view.caseView)}
        {note}
      </section>
    );

  const panelId = view.panelId;

  const lineBody = (l: LineRow) => (
    <>
      <span className={styles.label}>
        <span>{text(l.label)}</span>
        {l.basis === null ? null : (
          <span className={styles.basis} data-testid="load-calc-basis">
            {text(l.basis)}
          </span>
        )}
        {l.overridden ? (
          <span className={styles.overridden} data-testid="load-calc-overridden">
            {t('office.electrical.load_calc.overridden')}
          </span>
        ) : null}
        {l.unverified ? (
          <span className={styles.unverified} data-testid="load-calc-line-unverified">
            {t('office.electrical.load_calc.unverified')}
          </span>
        ) : null}
      </span>
      <span className={styles.va} data-testid="load-calc-va">
        {number.format(l.va)}
      </span>
    </>
  );

  const opens = (l: LineRow) => l.loads.length > 0 || l.count !== undefined;

  const detail = (l: LineRow) => (
    <div className={styles.detail} data-testid="load-calc-detail">
      {l.count !== undefined ? (
        <label className={styles.loadRow}>
          <span className={styles.loadName}>
            {t(
              l.count.field === 'laundryCircuits'
                ? 'office.electrical.load_calc.count.laundry'
                : 'office.electrical.load_calc.count.small_appliance',
            )}
          </span>
          {writable ? (
            <input
              key={`${l.key}:${l.count.value}`}
              className={styles.input}
              type="number"
              min={0}
              step={1}
              inputMode="numeric"
              data-testid="load-calc-count"
              defaultValue={l.count.value}
              onBlur={(e) => {
                const n = Number(e.currentTarget.value);
                if (e.currentTarget.value.trim() === '' || n === l.count!.value) return;
                write(countChange(store.getState().objects, panelId, l.count!.field, n));
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur();
              }}
            />
          ) : (
            <span className={styles.va} data-testid="load-calc-count-value">
              {number.format(l.count.value)}
            </span>
          )}
        </label>
      ) : null}
      {l.loads.map((r) => (
        <label key={r.id} className={styles.loadRow} data-testid="load-calc-load" data-load-id={r.id}>
          <span className={styles.loadName}>
            {nameOf(r.name)}
            {r.overridden ? (
              <span className={styles.overridden}>{t('office.electrical.load_calc.overridden')}</span>
            ) : null}
          </span>
          {writable ? (
            <input
              key={`${r.id}:${r.va ?? ''}`}
              className={styles.input}
              type="number"
              min={1}
              inputMode="numeric"
              aria-label={t('office.electrical.load_calc.rating', { name: nameOf(r.name) })}
              data-testid="load-calc-rating"
              defaultValue={r.va ?? ''}
              onBlur={(e) => {
                const raw = e.currentTarget.value.trim();
                // Emptied: the override goes and the rating falls back to the item's own or the default.
                if (raw === '') {
                  if (r.overridden)
                    write(overrideChange(store.getState().objects, panelId, r.id, null));
                  return;
                }
                const va = Number(raw);
                if (va === r.va) return;
                write(overrideChange(store.getState().objects, panelId, r.id, va));
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur();
              }}
            />
          ) : (
            <span className={styles.va}>{r.va === null ? '—' : number.format(r.va)}</span>
          )}
          <span className={styles.unit}>{t('office.electrical.load_calc.va_unit')}</span>
          {writable && r.picked ? (
            <button
              type="button"
              className={`${styles.removeLoad} ${touch.target}`}
              data-testid="load-calc-remove-load"
              aria-label={t('office.electrical.load_calc.remove_load', { name: nameOf(r.name) })}
              onClick={() => write(removeLoadChange(store.getState().objects, panelId, r.id))}
            >
              <Icon name="close" size={14} />
            </button>
          ) : null}
        </label>
      ))}
    </div>
  );

  const service = view.service;
  return (
    <section className={styles.panel} data-testid="load-calc-inspector" data-state="done">
      {header(service, view)}
      <div className={styles.lines}>
        {view.lines.map((l) => (
          <div
            key={l.key}
            className={`${styles.lineItem} ${l.ruleAbove ? styles.ruleAbove : ''}`}
            data-testid="load-calc-line"
            data-line={l.key}
          >
            {opens(l) ? (
              <button
                type="button"
                className={`${styles.line} ${styles.lineButton} ${touch.target}`}
                aria-expanded={open === l.key}
                onClick={() => setOpen(open === l.key ? null : l.key)}
              >
                {lineBody(l)}
              </button>
            ) : (
              <div className={styles.line}>{lineBody(l)}</div>
            )}
            {open === l.key ? detail(l) : null}
          </div>
        ))}
      </div>
      {picker(panelId)}
      <div className={styles.totals}>
        <div className={styles.totalRow}>
          <span>{t('office.electrical.load_calc.total')}</span>
          <span className={styles.big} data-testid="load-calc-total">
            {t('office.electrical.load_calc.total_va', { va: number.format(view.totalVa) })}
          </span>
        </div>
        <div className={styles.ampsRow}>
          <span>{t('office.electrical.load_calc.per_240')}</span>
          <span className={styles.big} data-testid="load-calc-amps">
            {t('office.electrical.load_calc.amps', {
              amps: tenths.format(view.ampsTenths / 10),
            })}
          </span>
        </div>
        {service === null ? null : (
          <div className={styles.service} data-testid="load-calc-service">
            <div
              className={styles.bar}
              role="meter"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={service.fill}
              aria-label={t('office.electrical.load_calc.service', {
                percent: service.percent,
                amps: service.amps,
              })}
            >
              <span
                className={`${styles.fill} ${LEVEL_CLASS[service.level]}`}
                data-testid="load-calc-bar"
                data-level={service.level}
                style={{ width: `${service.fill}%` }}
              />
            </div>
            <div className={styles.serviceRow}>
              <span data-testid="load-calc-percent">
                {t('office.electrical.load_calc.service', {
                  percent: service.percent,
                  amps: service.amps,
                })}
              </span>
              <span className={styles.spare} data-testid="load-calc-spare">
                {service.spareTenths >= 0
                  ? t('office.electrical.load_calc.spare', {
                      amps: tenths.format(service.spareTenths / 10),
                    })
                  : t('office.electrical.load_calc.over', {
                      amps: tenths.format(-service.spareTenths / 10),
                    })}
              </span>
            </div>
            {view.threshold === null ? (
              <span className={styles.setIn} data-testid="load-calc-set-in-defaults">
                {t('office.defaults.set_in_defaults')}
              </span>
            ) : null}
          </div>
        )}
      </div>
      {caseResult(view.caseView)}
      {note}
    </section>
  );
}
