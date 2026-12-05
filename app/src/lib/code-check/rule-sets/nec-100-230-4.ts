// EZD-633 slot · Code rules: NEC Art. 100-230 (4 of 4) (code: NEC; part: Art. 100-230 (4 of 4)). Made empty by EZD-2061; EZD-633
// fills it. Its rules go in `rules` below: check functions kept in the geometry package live in
// packages/geometry/src/code-check/rules/nec-100-230-4/index.ts (imported here), app-side ones in this file or a file beside it.
// Its fields and reads go in packages/geometry/src/code-check/fields/nec-100-230-4.ts. Already listed in ./index.ts and
// registered by ../registry.ts: never edit those to add these rules.
// EZD-633: NE2-118, 131, 142 and 143 are new in the 9th Edition (section_now "none in 2020"), so the rules differ by
// edition and the slot returns the geometry package's own sets (slot.ts). NE2-127, NE2-128 and NE2-157 read the load
// calculation, worked out as E2.0 and the load calc inspector work it out (panelCalcForCheck, the geometry copy of
// panelLoadCalc that editor code may not be imported for; EZD-607 and EZD-615, with the company's appliance rating defaults the check run passes under APPLIANCE_DEFAULTS_PROJECT_KEY), so
// their tests are in this file (vault/build/assumptions/EZD-633.md Settled "NE2-157 service against the load calc",
// "NE2-127 subpanel feeder").
import {
  type CodeRule,
  type ModelDocument,
  type ModelObject,
  type RuleContext,
  type RuleOutcome,
} from '@ezdraft/geometry';
import type { NecEdition } from '@ezdraft/geometry/electrical';
import { voltageDrop } from '@ezdraft/geometry/rules';
import {
  NEC_100_230_4_NUMBERS as N,
  isMainPanel,
  isSubpanel,
  missing4 as missing,
  nec100230Part4Rule as rule,
  necRuleSets100230Part4,
  panelCalcForCheck,
  panelInWork,
  serviceWork,
} from '@ezdraft/geometry/code-check/rules/nec-100-230-4';
import { defineRuleSetSlot } from './slot';

/** The project value the check run fills with the company's appliance rating defaults (VA by appliance type, EZD-614). */
export const APPLIANCE_DEFAULTS_PROJECT_KEY = 'appliance_rating_defaults';

type Panel = Extract<ModelObject, { type: 'panel' }>;
type Circuit = Extract<ModelObject, { type: 'circuit' }>;

const pass: RuleOutcome = { status: 'pass' };
const fail = (values: Record<string, string | number | boolean>): RuleOutcome => ({ status: 'fail', values });
const VOLTS = 240;
const FBC9 = 'fbc9_nec2023';
const lower = (s: string) => s.toLowerCase();
const live = (o: ModelObject) => (o.data as { status?: string }).status !== 'demo';

const necEdition = (edition: string): NecEdition => (edition === FBC9 ? 'nec2023' : 'nec2020');

function defaultsOf(ctx: RuleContext): Readonly<Record<string, number>> {
  const v = ctx.project[APPLIANCE_DEFAULTS_PROJECT_KEY];
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return {};
  const out: Record<string, number> = {};
  for (const [k, n] of Object.entries(v)) if (typeof n === 'number' && Number.isFinite(n)) out[k] = n;
  return out;
}

/** The panel's load calc as E2.0 prints it (the method by its toggle); null when it cannot be worked out. */
function calcOf(ctx: RuleContext, p: Panel, standard = false): { totalVa: number; amps: number } | null {
  const r = panelCalcForCheck(ctx.model, p, defaultsOf(ctx), necEdition(ctx.edition), standard);
  return r !== null && r.ok ? { totalVa: r.totalVa, amps: r.amps } : null;
}

/**
 * The circuit typed in a subpanel's Fed from circuit (EZD-630: its name, or its space number on the parent panel), as
 * NE2-072 reads it (nec-100-230-2 feedsPanel).
 */
export function feederCircuit(model: ModelDocument, p: Panel): Circuit | null {
  const typed = (p.data as { code?: Record<string, unknown> }).code?.fed_from_circuit;
  if (typeof typed !== 'string' || typed.trim() === '') return null;
  const t = lower(typed.trim());
  const parent = p.data.attributes.parentPanel;
  const circuits = model.objects.filter((o): o is Circuit => o.type === 'circuit' && live(o));
  const onParent = circuits.filter((c) => parent !== null && lower(c.data.attributes.panel) === lower(parent));
  const byName = (list: Circuit[]) => list.find((c) => c.data.attributes.name.trim() !== '' && lower(c.data.attributes.name.trim()) === t);
  return (
    byName(onParent) ??
    (/^\d+$/.test(t) ? onParent.find((c) => c.data.attributes.space === Number(t)) : undefined) ??
    byName(circuits) ??
    null
  );
}

// NE2-127 (Settled "NE2-127 subpanel feeder"): the feeder amps by the standard method on the subpanel's load calc
// (EZD-615 case 3), against the Fed from circuit's breaker, and the breaker against its wire's 60 C copper ampacity
// (NE3-058's column, 14 AWG 15 A to 2 AWG 95 A). Pass and fail on exact VA (09r): the load holds when total VA is no
// more than breaker x 240.
function feederSize(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const p = o as Panel;
  const c = feederCircuit(ctx.model, p);
  if (c === null) return missing('fed_from_circuit');
  const calc = calcOf(ctx, p, true);
  if (calc === null) return missing('load_calculation');
  const breaker = c.data.attributes.breaker;
  if (calc.totalVa > breaker * VOLTS) return fail({ measure: 'feeder_breaker', amps: calc.amps, breaker });
  const wire = c.data.attributes.wire;
  if (wire === undefined) return missing('wire');
  if (c.data.attributes.material === 'aluminum') return missing('ampacity');
  const ampacity = N.ampacity60[wire];
  if (ampacity === undefined) return missing('ampacity');
  return ampacity >= breaker ? pass : fail({ measure: 'feeder_wire', wire, ampacity, breaker });
}

// NE2-128 (advisory, an information note as NE2-072): the feeder's voltage drop at the feeder amps over 3 percent,
// 240 V, by the 09b formula on the Fed from circuit's wire, material and run length.
function feederDrop(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const p = o as Panel;
  const c = feederCircuit(ctx.model, p) as Circuit;
  const wire = c.data.attributes.wire;
  if (wire === undefined) return missing('wire');
  const calc = calcOf(ctx, p, true);
  if (calc === null) return missing('load_calculation');
  const { percent } = voltageDrop({
    wire,
    material: c.data.attributes.material ?? 'copper',
    amps: calc.totalVa / VOLTS,
    runFt: c.data.attributes.runLength as number,
    volts: VOLTS,
  });
  return percent > N.feederDropPercent ? fail({ measure: 'voltage_drop', percent: Math.round(percent * 10) / 10 }) : pass;
}

// NE2-157 (Settled "NE2-157 service against the load calc"): the main panel's service size at least 100 A (a one-family
// dwelling; a two-family one is held to the calculated load only) and at least the calculated amps, by the method the
// calc's toggle picks (Q-0761). The 100 A floor is tested before the calc, so it warns even with no calc.
function serviceSize(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const p = o as Panel;
  const size = p.data.attributes.serviceSize;
  if (size === null) return missing('service_size');
  if (ctx.project.dwelling_type !== 'two_family' && size < N.minServiceAmps)
    return fail({ measure: 'service_minimum', size, minimum: N.minServiceAmps });
  const calc = calcOf(ctx, p);
  if (calc === null) return missing('load_calculation');
  return calc.totalVa <= size * VOLTS ? pass : fail({ measure: 'service_load', amps: calc.amps, size });
}

const PANEL = ['panel'] as const;

/** The app's rules of the range (NEC_100_230_4 APP_RULE_IDS). */
export const APP_RULES: readonly CodeRule[] = [
  rule({ id: 'NE2-127', appliesTo: PANEL, when: (o, ctx) => isSubpanel(o) && panelInWork(ctx.model, o), test: feederSize }),
  rule({
    id: 'NE2-128',
    appliesTo: PANEL,
    when: (o, ctx) => {
      if (!isSubpanel(o) || !panelInWork(ctx.model, o)) return false;
      const run = feederCircuit(ctx.model, o)?.data.attributes.runLength;
      return typeof run === 'number' && Number.isFinite(run);
    },
    test: feederDrop,
    severity: 'note',
  }),
  rule({
    id: 'NE2-157',
    appliesTo: PANEL,
    when: (o, ctx) =>
      isMainPanel(o) &&
      (o.data.attributes.loadCalc?.case !== undefined || panelInWork(ctx.model, o) || serviceWork(o)),
    test: serviceSize,
  }),
];

export const slot = defineRuleSetSlot({
  ticket: 'EZD-633',
  code: 'NEC',
  part: 'Art. 100-230 (4 of 4)',
  ruleSets: (editions) => necRuleSets100230Part4(editions, APP_RULES),
});
