'use client';
// EZD-234 Build (S03 Fixtures "Opens fixture library ... click to place"; Q-0704 05-screens "The Fixtures panel (F)
// lists the fixtures and appliances in the fixture kind list. It has no Saved section"; Validation "Moving an
// appliance shows which utilities must move"; AC-EZD-234-1, -2; mockup S03Plan left card): the Fixtures panel over
// the canvas's left edge while the tool is on, and the utilities-to-move card after a move. Boards wait for Josh
// (Q-0705), so both follow the inspector's card style.
// EZD-226 Build (S03 Fixtures "custom tile showers with curb, niche, bench, glass, pan slope and drain type"; AC-EZD-226-1,
// -2; vault/build/assumptions.md EZD-226): a Custom tile showers section with its size, front, curb, niches (count and
// size), bench, glass (fixed panel or door with swing), drain and pan slope. Curb, niches, bench and glass are
// optional.
// EZD-227 Build (AC-EZD-227-1, -3; Q-0704; 09q Blocking; vault/build/assumptions.md EZD-227): a Grab-bar blocking
// section with its length and height to centre, both empty until typed (required, no default). A click on a wall
// places it on the side clicked.
// EZD-233 (R26 "Saved groups other than cabinets are placed from a Saved section in the Fixtures panel"; Q-0704 "EZD-233
// adds that"; AC-EZD-233-2; vault/build/assumptions.md EZD-233): a Saved section lists the company's saved groups;
// choosing one makes the next click place a copy of it.
// EZD-220 (03f:16; W3; AC-EZD-220-1; vault/build/assumptions.md EZD-220): a Pins section lists the six existing-condition
// pin kinds; choosing one makes the next click place that pin. Pins show in the Existing view only (Q-0704), which its
// hint says.
// EZD-229 (AC-EZD-229-2; Q-0704; vault/build/assumptions.md EZD-229): an Existing details section lists the supply and
// return registers, the three detectors, the attic hatch, the soffit and the chase; choosing one makes the next click
// place it, Existing.
// EZD-731 (AC-EZD-731-1; vault/build/assumptions.md EZD-731): a Mechanical section lists the air handler, the condenser
// and the supply and return registers; choosing one makes the next click place it with the View's status.
// EZD-743 (AC-EZD-743-1; vault/build/assumptions/EZD-743.md): under them, a Size box (8" round, 14" x 8" rectangular)
// and a Duct run button that turns on the Duct run tool at that size.
// EZD-2044 (Q-0921, Q-0923; AC-EZD-2044-1; vault/build/assumptions/EZD-2044.md): Shower head and Shower handle are
// listed with the fixtures. Each takes a height above the floor (80" and 48" to start) in place of the front, which its
// wall sets.
// EZD-659 (Q-0789; Q-0705; AC-EZD-659-1, -2; vault/build/assumptions/EZD-659.md): a Pools and spas section with Pool
// and Spa or hot tub; choosing one makes the next drag place it, its rectangle the inside wall.
// EZD-645 (Q-0789; Q-0705; AC-EZD-645-1; vault/build/assumptions/EZD-645.md Settled wording "Fixtures panel section
// Stairs and rails; item Stair"): a Stairs and rails section with Stair; choosing it makes the next two clicks place a
// stair (bottom nosing, then the direction going up).
// EZD-647 (Q-0789; AC-EZD-647-1, -2, -3; vault/build/assumptions/EZD-647.md Settled wording "Items Guard, Ramp, Loft"):
// Guard, Ramp and Loft follow Stair in that section, each with its hint.
// EZD-662 (Q-0789; Q-0705; AC-EZD-662-3; vault/build/assumptions/EZD-662.md Settled "Layer and wording"): a Valves
// section: under Backflow preventer, RPZ, Double check, Pressure vacuum breaker and Atmospheric vacuum breaker, then
// Mixing valve, Gas pressure regulator, Backwater valve and Air admittance valve; a chosen backflow kind shows Serves
// (Potable, Irrigation). Choosing one makes the next click place it on its point.
// EZD-653 (Q-0789; Q-0705; AC-EZD-653-1; vault/build/assumptions/EZD-653.md Settled wording "Section Fireplaces;
// Masonry fireplace, Factory-built fireplace, Masonry heater"): a Fireplaces section; choosing one makes the next click
// near a wall place it against that wall.
import { useEffect, useState } from 'react';
import {
  BACKFLOW_VALVE_KINDS,
  VALVE_KINDS,
  VALVE_SERVES,
  type ValveServes,
  FIREPLACE_CONSTRUCTIONS,
  FIXTURE_KINDS,
  PIN_KINDS,
  POOL_KINDS,
  UTILITY_KINDS,
  type PinKind,
  formatChipDistance,
  formatLength,
  parseLength,
  type UtilityKind,
} from '@ezdraft/geometry';
import { useT } from '../../lib/messages';
import type { MessageKey } from '../../server/messages/catalog';
import touch from '../../styles/touch.module.css';
import type { UtilitiesMoved } from '../../editor/tools/drawing-controller';
import { FIXTURE_FACINGS, type FixtureFacing } from '../../editor/tools/fixture-geometry';
import {
  blockingChoice,
  fixtureChoice,
  pinChoice,
  poolChoice,
  stairChoice,
  stairsRailsChoice,
  fireplaceChoice,
  EXISTING_DETAILS,
  existingDetailChoice,
  MECHANICAL_KINDS,
  mechanicalChoice,
  ductChoice,
  parseDuctSize,
  SHOWER_BENCH_START,
  SHOWER_GLASS_LENGTH_START,
  tileShowerChoice,
  utilityChoice,
  type FixtureChoice,
} from '../../editor/tools/fixture-tool';
import type { SavedGroupPayload } from '../../editor/edit/arrange-changes';
import { valveChoice } from '../../editor/tools/valve-tool';
import styles from './FixturesPanel.module.css';
import { LengthInput } from '../../components/panel/LengthInput';
import { EmptyState } from '../../components/panel/PanelParts';

export type SavedGroupEntry = { id: string; name: string; data: SavedGroupPayload };

export type FixturesPanelProps = {
  choice: FixtureChoice;
  onChoose: (choice: FixtureChoice) => void;
  // Tests pass their own; the page reads /api/saved-groups.
  loadSavedGroups?: () => Promise<SavedGroupEntry[]>;
};

export async function fetchSavedGroups(): Promise<SavedGroupEntry[]> {
  const res = await fetch('/api/saved-groups', { cache: 'no-store' });
  if (!res.ok) throw new Error(`saved_groups_${res.status}`);
  const body = (await res.json()) as { groups: SavedGroupEntry[] };
  return body.groups;
}

const kindKey = (kind: string) => `office.fixtures.kind.${kind}` as MessageKey;
const utilityKey = (kind: UtilityKind) => `office.fixtures.utility.${kind}` as MessageKey;
const pinKey = (kind: PinKind) => `office.pin.kind.${kind}` as MessageKey;
const detailKey = (d: string) => `office.fixtures.detail.${d}` as MessageKey;
const mechanicalKey = (k: string) => `office.fixtures.mechanical.${k}` as MessageKey;
const facingKey = (f: FixtureFacing) => `office.fixtures.facing.${f}` as MessageKey;

// A length box that keeps what is typed and reports a parsed positive length, or null for anything else. It is keyed
// by the fixture kind, so choosing another kind starts it again at that kind's size.
function LengthBox({
  label,
  value,
  onValue,
  testId,
}: {
  label: string;
  value: number | null;
  onValue: (inches: number | null) => void;
  testId: string;
}) {
  const [text, setText] = useState(() => (value === null ? '' : formatLength(value, 16)));
  return (
    <label className={styles.field}>
      <span className={styles.label}>{label}</span>
      <LengthInput
        className={styles.lengthBox}
        data-testid={testId}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          const r = parseLength(e.target.value, 'positive');
          onValue(r.ok ? r.inches : null);
        }}
      />
    </label>
  );
}

// EZD-743: the duct size box and the Duct run button; the button is off while the size does not read.
function DuctRunPicker({ onChoose }: { onChoose: (choice: FixtureChoice) => void }) {
  const t = useT();
  const [text, setText] = useState('8"');
  const size = parseDuctSize(text);
  return (
    <div className={styles.kinds}>
      <label className={styles.field}>
        <span className={styles.label}>{t('office.inspector.field.size')}</span>
        <LengthInput
          className={styles.lengthBox}
          data-testid="duct-size"
          value={text}
          aria-invalid={size === null}
          onChange={(e) => setText(e.target.value)}
        />
      </label>
      <button
        // EZD-1708 (Settled "AC added": Fixtures panel items have a label and a tooltip): every item button below carries its name as title.
        title={t('office.fixtures.duct.title')}
        type="button"
        className={`${styles.kind} ${touch.hitArea}`}
        data-testid="duct-run"
        disabled={size === null}
        onClick={() => {
          if (size !== null) onChoose(ductChoice(size));
        }}
      >
        {t('office.fixtures.duct.title')}
      </button>
    </div>
  );
}

type SavedState =
  { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; groups: SavedGroupEntry[] };

function SavedSection({
  choice,
  onChoose,
  load,
}: {
  choice: FixtureChoice;
  onChoose: (choice: FixtureChoice) => void;
  load: () => Promise<SavedGroupEntry[]>;
}) {
  const t = useT();
  const [state, setState] = useState<SavedState>({ kind: 'loading' });
  useEffect(() => {
    let live = true;
    load().then(
      (groups) => {
        if (live) setState({ kind: 'ready', groups });
      },
      () => {
        if (live) setState({ kind: 'failed' });
      },
    );
    return () => {
      live = false;
    };
  }, [load]);
  return (
    <div className={styles.section} data-testid="saved-groups-section">
      <h3 className={styles.title}>{t('office.saved_groups.section')}</h3>
      {state.kind === 'failed' ? (
        <p className={styles.hint} data-testid="saved-groups-failed">
          {t('office.saved_groups.load_failed')}
        </p>
      ) : state.kind === 'ready' && state.groups.length === 0 ? (
        <EmptyState size="list" data-testid="saved-groups-empty">
          {t('office.saved_groups.empty')}
        </EmptyState>
      ) : state.kind === 'ready' ? (
        <div className={styles.kinds}>
          {state.groups.map((g) => (
            <button
              title={g.name}
              key={g.id}
              type="button"
              className={`${styles.kind} ${touch.hitArea}`}
              aria-pressed={choice.type === 'saved_group' && choice.id === g.id}
              data-testid="saved-group"
              data-group={g.id}
              onClick={() =>
                onChoose({ type: 'saved_group', id: g.id, name: g.name, payload: g.data })
              }
            >
              {g.name}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

// EZD-647: the Stairs and rails items after Stair.
const RAILS = ['guard', 'ramp', 'loft'] as const;

export function FixturesPanel({
  choice,
  onChoose,
  loadSavedGroups = fetchSavedGroups,
}: FixturesPanelProps) {
  const t = useT();
  return (
    <section
      className={styles.panel}
      data-testid="fixtures-panel"
      aria-label={t('office.fixtures.title')}
    >
      <h2 className={styles.heading}>{t('office.fixtures.title')}</h2>
      <div className={styles.section}>
        <h3 className={styles.title}>{t('office.fixtures.section_fixtures')}</h3>
        <div className={styles.kinds}>
          {/* EZD-661: every fixture kind, the floor drain last (Q-0789). */}
          {FIXTURE_KINDS.map((kind) => {
            const on = choice.type === 'fixture' && choice.kind === kind;
            return (
              <button
                title={t(kindKey(kind))}
                key={kind}
                type="button"
                className={`${styles.kind} ${touch.hitArea}`}
                aria-pressed={on}
                data-testid={`fixture-kind-${kind}`}
                onClick={() => onChoose(fixtureChoice(kind))}
              >
                {t(kindKey(kind))}
              </button>
            );
          })}
        </div>
      </div>
      <div className={styles.section}>
        <h3 className={styles.title}>{t('office.fixtures.section_utilities')}</h3>
        <div className={styles.kinds}>
          {UTILITY_KINDS.map((kind) => {
            const on = choice.type === 'utility' && choice.kind === kind;
            return (
              <button
                title={t(utilityKey(kind))}
                key={kind}
                type="button"
                className={`${styles.kind} ${touch.hitArea}`}
                aria-pressed={on}
                data-testid={`utility-kind-${kind}`}
                onClick={() => onChoose(utilityChoice(kind))}
              >
                {t(utilityKey(kind))}
              </button>
            );
          })}
        </div>
      </div>
      <div className={styles.section} data-testid="pins-section">
        <h3 className={styles.title}>{t('office.fixtures.section_pins')}</h3>
        <div className={styles.kinds}>
          {PIN_KINDS.map((kind) => {
            const on = choice.type === 'pin' && choice.kind === kind;
            return (
              <button
                title={t(pinKey(kind))}
                key={kind}
                type="button"
                className={`${styles.kind} ${touch.hitArea}`}
                aria-pressed={on}
                data-testid={`pin-kind-${kind}`}
                onClick={() => onChoose(pinChoice(kind))}
              >
                {t(pinKey(kind))}
              </button>
            );
          })}
        </div>
        <p className={styles.hint}>{t('office.fixtures.pins_hint')}</p>
      </div>
      <div className={styles.section} data-testid="details-section">
        <h3 className={styles.title}>{t('office.fixtures.section_details')}</h3>
        <div className={styles.kinds}>
          {EXISTING_DETAILS.map((d) => {
            const on = choice.type === 'existing_detail' && choice.detail === d;
            return (
              <button
                title={t(detailKey(d))}
                key={d}
                type="button"
                className={`${styles.kind} ${touch.hitArea}`}
                aria-pressed={on}
                data-testid={`detail-kind-${d}`}
                onClick={() => onChoose(existingDetailChoice(d))}
              >
                {t(detailKey(d))}
              </button>
            );
          })}
        </div>
        <p className={styles.hint}>{t('office.fixtures.details_hint')}</p>
      </div>
      <div className={styles.section} data-testid="mechanical-section">
        <h3 className={styles.title}>{t('office.fixtures.section_mechanical')}</h3>
        <div className={styles.kinds}>
          {MECHANICAL_KINDS.map((k) => {
            const on = choice.type === 'mechanical' && choice.kind === k;
            return (
              <button
                title={t(mechanicalKey(k))}
                key={k}
                type="button"
                className={`${styles.kind} ${touch.hitArea}`}
                aria-pressed={on}
                data-testid={`mechanical-kind-${k}`}
                onClick={() => onChoose(mechanicalChoice(k))}
              >
                {t(mechanicalKey(k))}
              </button>
            );
          })}
        </div>
        <DuctRunPicker onChoose={onChoose} />
      </div>
      <div className={styles.section}>
        <h3 className={styles.title}>{t('office.fixtures.section_showers')}</h3>
        <div className={styles.kinds}>
          <button
            title={t('office.fixtures.tile_shower')}
            type="button"
            className={`${styles.kind} ${touch.hitArea}`}
            aria-pressed={choice.type === 'tile_shower'}
            data-testid="fixture-kind-tile_shower"
            onClick={() => onChoose(tileShowerChoice())}
          >
            {t('office.fixtures.tile_shower')}
          </button>
        </div>
      </div>
      <div className={styles.section} data-testid="pools-section">
        <h3 className={styles.title}>{t('office.fixtures.section_pools')}</h3>
        <div className={styles.kinds}>
          {POOL_KINDS.map((k) => (
            <button
              title={t(`office.fixtures.pool.${k}`)}
              key={k}
              type="button"
              className={`${styles.kind} ${touch.hitArea}`}
              aria-pressed={choice.type === 'pool' && choice.kind === k}
              data-testid={`fixture-kind-${k}`}
              onClick={() => onChoose(poolChoice(k))}
            >
              {t(`office.fixtures.pool.${k}`)}
            </button>
          ))}
        </div>
        {choice.type === 'pool' ? (
          <p className={styles.hint} data-testid="pool-hint">
            {t('office.fixtures.pool_hint')}
          </p>
        ) : null}
      </div>
      <div className={styles.section} data-testid="stairs-section">
        <h3 className={styles.title}>{t('office.fixtures.section_stairs')}</h3>
        <div className={styles.kinds}>
          <button
            title={t('office.fixtures.stair.stair')}
            type="button"
            className={`${styles.kind} ${touch.hitArea}`}
            aria-pressed={choice.type === 'stair'}
            data-testid="fixture-kind-stair"
            onClick={() => onChoose(stairChoice())}
          >
            {t('office.fixtures.stair.stair')}
          </button>
          {RAILS.map((k) => (
            <button
              title={t(`office.fixtures.stair.${k}`)}
              key={k}
              type="button"
              className={`${styles.kind} ${touch.hitArea}`}
              aria-pressed={choice.type === k}
              data-testid={`fixture-kind-${k}`}
              onClick={() => onChoose(stairsRailsChoice(k))}
            >
              {t(`office.fixtures.stair.${k}`)}
            </button>
          ))}
        </div>
        {choice.type === 'stair' ? (
          <p className={styles.hint} data-testid="stair-hint">
            {t('office.fixtures.stair_hint')}
          </p>
        ) : null}
        {choice.type === 'guard' || choice.type === 'ramp' || choice.type === 'loft' ? (
          <p className={styles.hint} data-testid={`${choice.type}-hint`}>
            {t(`office.fixtures.${choice.type}_hint`)}
          </p>
        ) : null}
      </div>
      <ValvesSection choice={choice} onChoose={onChoose} />
      <div className={styles.section} data-testid="fireplaces-section">
        <h3 className={styles.title}>{t('office.fixtures.section_fireplaces')}</h3>
        <div className={styles.kinds}>
          {FIREPLACE_CONSTRUCTIONS.map((k) => (
            <button
              title={t(`office.fixtures.fireplace.${k}`)}
              key={k}
              type="button"
              className={`${styles.kind} ${touch.hitArea}`}
              aria-pressed={choice.type === 'fireplace' && choice.construction === k}
              data-testid={`fixture-kind-fireplace-${k}`}
              onClick={() => onChoose(fireplaceChoice(k))}
            >
              {t(`office.fixtures.fireplace.${k}`)}
            </button>
          ))}
        </div>
        {choice.type === 'fireplace' ? (
          <p className={styles.hint} data-testid="fireplace-hint">
            {t('office.fixtures.fireplace_hint')}
          </p>
        ) : null}
      </div>
      <div className={styles.section}>
        <h3 className={styles.title}>{t('office.fixtures.section_blocking')}</h3>
        <div className={styles.kinds}>
          <button
            title={t('office.fixtures.blocking')}
            type="button"
            className={`${styles.kind} ${touch.hitArea}`}
            aria-pressed={choice.type === 'blocking'}
            data-testid="fixture-kind-blocking"
            onClick={() => onChoose(blockingChoice())}
          >
            {t('office.fixtures.blocking')}
          </button>
        </div>
      </div>
      {choice.type === 'blocking' ? (
        <div className={styles.section}>
          <div className={styles.row}>
            <LengthBox
              key="blocking-length"
              label={t('office.fixtures.blocking_length')}
              value={choice.length}
              testId="blocking-length"
              onValue={(v) => onChoose({ ...choice, length: v })}
            />
            <LengthBox
              key="blocking-height"
              label={t('office.fixtures.blocking_height')}
              value={choice.heightToCenter}
              testId="blocking-height"
              onValue={(v) => onChoose({ ...choice, heightToCenter: v })}
            />
          </div>
          <p className={styles.hint}>{t('office.fixtures.blocking_hint')}</p>
        </div>
      ) : choice.type === 'tile_shower' ? (
        <TileShowerFields choice={choice} onChoose={onChoose} />
      ) : choice.type === 'fixture' ? (
        <div className={styles.section}>
          <div className={styles.row}>
            <LengthBox
              key={`w-${choice.kind}`}
              label={t('office.fixtures.width')}
              value={choice.width}
              testId="fixture-width"
              onValue={(w) => onChoose({ ...choice, width: w ?? 0 })}
            />
            <LengthBox
              key={`d-${choice.kind}`}
              label={t('office.fixtures.depth')}
              value={choice.depth}
              testId="fixture-depth"
              onValue={(d) => onChoose({ ...choice, depth: d ?? 0 })}
            />
          </div>
          {choice.height !== undefined ? (
            <>
              <LengthBox
                key={`h-${choice.kind}`}
                label={t('office.fixtures.mount_height')}
                value={choice.height}
                testId="fixture-height"
                onValue={(h) => onChoose({ ...choice, height: h })}
              />
              <p className={styles.hint}>{t('office.fixtures.wall_fixture_hint')}</p>
            </>
          ) : (
            <label className={styles.field}>
              <span className={styles.label}>{t('office.fixtures.facing')}</span>
              <select
                className={styles.input}
                data-testid="fixture-facing"
                value={choice.facing}
                onChange={(e) => onChoose({ ...choice, facing: e.target.value as FixtureFacing })}
              >
                {FIXTURE_FACINGS.map((f) => (
                  <option key={f} value={f}>
                    {t(facingKey(f))}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      ) : choice.type === 'utility' && choice.kind === 'electric' ? (
        <div className={styles.section}>
          <div className={styles.row}>
            <label className={styles.field}>
              <span className={styles.label}>{t('office.fixtures.volts')}</span>
              <select
                className={styles.input}
                data-testid="utility-volts"
                value={choice.volts}
                onChange={(e) =>
                  onChoose({ ...choice, volts: Number(e.target.value) as 120 | 240 })
                }
              >
                <option value={120}>120</option>
                <option value={240}>240</option>
              </select>
            </label>
            <label className={styles.field}>
              <span className={styles.label}>{t('office.fixtures.amps')}</span>
              <input
                key={`a-${choice.kind}`}
                className={styles.input}
                data-testid="utility-amps"
                inputMode="decimal"
                defaultValue={String(choice.amps)}
                onChange={(e) => {
                  const n = Number(e.target.value.trim());
                  onChoose({
                    ...choice,
                    amps: e.target.value.trim() !== '' && Number.isFinite(n) ? n : 0,
                  });
                }}
              />
            </label>
          </div>
        </div>
      ) : null}
      <SavedSection choice={choice} onChoose={onChoose} load={loadSavedGroups} />
      <p className={styles.hint}>{t('office.fixtures.hint')}</p>
    </section>
  );
}

type TileShowerChoice = Extract<FixtureChoice, { type: 'tile_shower' }>;

// A size typed as 0, a negative or text reads as 0, which placing refuses (AC-EZD-226-2). An empty curb height is a
// curbless shower.
function TileShowerFields({
  choice,
  onChoose,
}: {
  choice: TileShowerChoice;
  onChoose: (choice: FixtureChoice) => void;
}) {
  const t = useT();
  const [curbWidth, setCurbWidth] = useState(choice.curb?.width ?? 4);
  return (
    <div className={styles.section} data-testid="tile-shower-fields">
      <div className={styles.row}>
        <LengthBox
          label={t('office.fixtures.width')}
          value={choice.width}
          testId="shower-width"
          onValue={(w) => onChoose({ ...choice, width: w ?? 0 })}
        />
        <LengthBox
          label={t('office.fixtures.depth')}
          value={choice.depth}
          testId="shower-depth"
          onValue={(d) => onChoose({ ...choice, depth: d ?? 0 })}
        />
      </div>
      <label className={styles.field}>
        <span className={styles.label}>{t('office.fixtures.facing')}</span>
        <select
          className={styles.input}
          data-testid="shower-facing"
          value={choice.facing}
          onChange={(e) => onChoose({ ...choice, facing: e.target.value as FixtureFacing })}
        >
          {FIXTURE_FACINGS.map((f) => (
            <option key={f} value={f}>
              {t(facingKey(f))}
            </option>
          ))}
        </select>
      </label>
      <div className={styles.row}>
        <label className={styles.field}>
          <span className={styles.label}>{t('office.fixtures.curb_height')}</span>
          <LengthInput
            className={styles.lengthBox}
            data-testid="shower-curb-height"
            defaultValue={choice.curb === null ? '' : formatLength(choice.curb.height, 16)}
            onChange={(e) => {
              const text = e.target.value.trim();
              if (text === '') return onChoose({ ...choice, curb: null });
              const r = parseLength(text, 'positive');
              onChoose({ ...choice, curb: { height: r.ok ? r.inches : 0, width: curbWidth } });
            }}
          />
        </label>
        <LengthBox
          label={t('office.fixtures.curb_width')}
          value={curbWidth}
          testId="shower-curb-width"
          onValue={(w) => {
            setCurbWidth(w ?? 0);
            if (choice.curb !== null)
              onChoose({ ...choice, curb: { ...choice.curb, width: w ?? 0 } });
          }}
        />
      </div>
      <p className={styles.hint}>{t('office.fixtures.curb_hint')}</p>
      <div className={styles.row}>
        <label className={styles.field}>
          <span className={styles.label}>{t('office.fixtures.niches')}</span>
          <select
            className={styles.input}
            data-testid="shower-niches"
            value={choice.nicheCount}
            onChange={(e) => onChoose({ ...choice, nicheCount: Number(e.target.value) })}
          >
            {[0, 1, 2].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <label className={styles.field}>
          <span className={styles.label}>{t('office.fixtures.drain')}</span>
          <select
            className={styles.input}
            data-testid="shower-drain"
            value={choice.drain}
            onChange={(e) =>
              onChoose({ ...choice, drain: e.target.value as TileShowerChoice['drain'] })
            }
          >
            <option value="center">{t('office.fixtures.drain.center')}</option>
            <option value="linear">{t('office.fixtures.drain.linear')}</option>
          </select>
        </label>
      </div>
      {choice.nicheCount > 0 ? (
        <div className={styles.row}>
          <LengthBox
            label={t('office.fixtures.niche_width')}
            value={choice.niche.width}
            testId="shower-niche-width"
            onValue={(v) => onChoose({ ...choice, niche: { ...choice.niche, width: v ?? 0 } })}
          />
          <LengthBox
            label={t('office.fixtures.niche_height')}
            value={choice.niche.height}
            testId="shower-niche-height"
            onValue={(v) => onChoose({ ...choice, niche: { ...choice.niche, height: v ?? 0 } })}
          />
          <LengthBox
            label={t('office.fixtures.niche_bottom')}
            value={choice.niche.bottomHeight}
            testId="shower-niche-bottom"
            onValue={(v) =>
              onChoose({ ...choice, niche: { ...choice.niche, bottomHeight: v ?? -1 } })
            }
          />
        </div>
      ) : null}
      <label className={styles.field}>
        <span className={styles.label}>{t('office.fixtures.bench')}</span>
        <select
          className={styles.input}
          data-testid="shower-bench"
          value={choice.bench === null ? 'none' : 'bench'}
          onChange={(e) =>
            onChoose({
              ...choice,
              bench: e.target.value === 'none' ? null : { ...SHOWER_BENCH_START },
            })
          }
        >
          <option value="none">{t('office.fixtures.none')}</option>
          <option value="bench">{t('office.fixtures.bench')}</option>
        </select>
      </label>
      {choice.bench !== null ? (
        <div className={styles.row}>
          {(['width', 'depth', 'height'] as const).map((k) => (
            <LengthBox
              key={k}
              label={t(`office.fixtures.${k}` as MessageKey)}
              value={choice.bench![k]}
              testId={`shower-bench-${k}`}
              onValue={(v) => onChoose({ ...choice, bench: { ...choice.bench!, [k]: v ?? 0 } })}
            />
          ))}
        </div>
      ) : null}
      <div className={styles.row}>
        <label className={styles.field}>
          <span className={styles.label}>{t('office.fixtures.glass')}</span>
          <select
            className={styles.input}
            data-testid="shower-glass"
            value={choice.glass === null ? 'none' : choice.glass.type}
            onChange={(e) => {
              const v = e.target.value;
              onChoose({
                ...choice,
                glass:
                  v === 'none'
                    ? null
                    : {
                        type: v as 'fixed' | 'door',
                        length: choice.glass?.length ?? SHOWER_GLASS_LENGTH_START,
                        swing: choice.glass?.swing ?? 'out',
                      },
              });
            }}
          >
            <option value="none">{t('office.fixtures.none')}</option>
            <option value="fixed">{t('office.fixtures.glass.fixed')}</option>
            <option value="door">{t('office.fixtures.glass.door')}</option>
          </select>
        </label>
        {choice.glass !== null ? (
          <LengthBox
            key={`g-${choice.glass.type}`}
            label={t('office.fixtures.glass_length')}
            value={choice.glass.length}
            testId="shower-glass-length"
            onValue={(v) => onChoose({ ...choice, glass: { ...choice.glass!, length: v ?? 0 } })}
          />
        ) : null}
        {choice.glass?.type === 'door' ? (
          <label className={styles.field}>
            <span className={styles.label}>{t('office.fixtures.swing')}</span>
            <select
              className={styles.input}
              data-testid="shower-glass-swing"
              value={choice.glass.swing}
              onChange={(e) =>
                onChoose({
                  ...choice,
                  glass: { ...choice.glass!, swing: e.target.value as 'in' | 'out' },
                })
              }
            >
              <option value="out">{t('office.fixtures.swing.out')}</option>
              <option value="in">{t('office.fixtures.swing.in')}</option>
            </select>
          </label>
        ) : null}
      </div>
      <LengthBox
        label={t('office.fixtures.pan_slope')}
        value={choice.panSlope}
        testId="shower-pan-slope"
        onValue={(s) => onChoose({ ...choice, panSlope: s ?? 0 })}
      />
    </div>
  );
}

export type UtilitiesToMoveProps = {
  moved: readonly UtilitiesMoved[];
  onClose: () => void;
};

// S03 Validation: informs only; it blocks nothing.
export function UtilitiesToMove({ moved, onClose }: UtilitiesToMoveProps) {
  const t = useT();
  return (
    <section className={styles.utilities} data-testid="utilities-to-move" aria-live="polite">
      <h2 className={styles.heading}>{t('office.fixtures.move_title')}</h2>
      <ul className={styles.list}>
        {moved.flatMap((m) =>
          m.utilities.map((u) => (
            <li key={u.pointId} data-testid="utility-to-move" data-point={u.pointId}>
              {t('office.fixtures.move_row', {
                // EZD-668: a disconnect serving the moved object is listed by its own name.
                kind: t(u.kind === 'disconnect' ? detailKey('disconnect') : utilityKey(u.kind)),
                distance: formatChipDistance(u.distance),
              })}
            </li>
          )),
        )}
      </ul>
      <button type="button" className={`${styles.close} ${touch.hitArea}`} onClick={onClose}>
        {t('office.fixtures.move_close')}
      </button>
    </section>
  );
}

// EZD-662: the Valves section (see the header).
const OTHER_VALVE_KINDS = VALVE_KINDS.filter((k) => !(BACKFLOW_VALVE_KINDS as readonly string[]).includes(k));

function ValvesSection({ choice, onChoose }: { choice: FixtureChoice; onChoose: (c: FixtureChoice) => void }) {
  const t = useT();
  const chosen = choice.type === 'valve' ? choice : null;
  const button = (k: (typeof VALVE_KINDS)[number]) => (
    <button
      title={t(`office.fixtures.valve.${k}`)}
      key={k}
      type="button"
      className={`${styles.kind} ${touch.hitArea}`}
      aria-pressed={chosen?.kind === k}
      data-testid={`fixture-kind-valve-${k}`}
      onClick={() => onChoose(valveChoice(k, chosen?.serves ?? null))}
    >
      {t(`office.fixtures.valve.${k}`)}
    </button>
  );
  return (
    <div className={styles.section} data-testid="valves-section">
      <h3 className={styles.title}>{t('office.fixtures.section_valves')}</h3>
      <span className={styles.label}>{t('office.fixtures.valve_backflow')}</span>
      <div className={styles.kinds}>{BACKFLOW_VALVE_KINDS.map(button)}</div>
      <div className={styles.kinds}>{OTHER_VALVE_KINDS.map(button)}</div>
      {chosen !== null && chosen.serves !== null ? (
        <label className={styles.field}>
          <span className={styles.label}>{t('office.fixtures.valve_serves')}</span>
          <select
            className={styles.input}
            data-testid="valve-serves"
            value={chosen.serves}
            onChange={(e) => {
              const v = e.target.value as ValveServes;
              if (VALVE_SERVES.includes(v)) onChoose(valveChoice(chosen.kind, v));
            }}
          >
            {VALVE_SERVES.map((v) => (
              <option key={v} value={v}>
                {t(`office.fixtures.valve_serves.${v}`)}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {chosen !== null ? (
        <p className={styles.hint} data-testid="valve-hint">
          {t('office.fixtures.valve_hint')}
        </p>
      ) : null}
    </div>
  );
}
