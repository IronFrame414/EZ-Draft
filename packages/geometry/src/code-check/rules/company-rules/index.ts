// EZD-2034 slot · Company rules C-01 to C-10: the rule check functions kept in the geometry package. Reached as
// '@ezdraft/geometry/code-check/rules/company-rules' (the package's "./*" export) from
// app/src/lib/code-check/rule-sets/company-rules.ts; not exported from ../../index.ts.
//
// Q-0913 (Josh, "913 A"; vault/spec/code-check-rules.md "Company rules"): Worth Properties standards, not code. Each
// rule is on unless the company turned it off in Defaults; its results carry code 'company', so the Check panel's
// reference reads "Company rule" and never a code section. The Defaults values reach the rules as one project value,
// COMPANY_RULES_PROJECT_KEY (app/src/lib/defaults/check-values.ts); a run that gives none has every rule on and the
// registry defaults. C-07 (the sheets) and C-09 (bearing walls, which needs the rooms along a wall) are built by the
// app slot; the other eight are here. vault/build/assumptions/EZD-2034.md records the readings made.
//
// How an appliance reaches its circuit (vault/build/assumptions/EZD-630.md Settled "Which circuit an appliance or HVAC
// unit is on"): an electric utility point names the fixture it serves and the circuit it is on. A circuit's loads are
// its live devices other than switches and its live electric points.
import type { CodeRule, RuleContext, RuleOutcome } from '../../engine';
import type { ModelDocument, ModelObject, ObjectType } from '../../../schema';
import { circuitOf, isNew, isSwitch, live, sameId, type Circuit, type Device } from '../nec-240-410-3/nec';
import { branchDropPercent } from '../nec-422-820-2/rules';

type Fixture = Extract<ModelObject, { type: 'fixture' }>;
type UtilityPoint = Extract<ModelObject, { type: 'utility_point' }>;
type Panel = Extract<ModelObject, { type: 'panel' }>;

export const COMPANY_CODE = 'company';
export const COMPANY_RULE_IDS = [
  'C-01',
  'C-02',
  'C-03',
  'C-04',
  'C-05',
  'C-06',
  'C-07',
  'C-08',
  'C-09',
  'C-10',
] as const;
export type CompanyRuleId = (typeof COMPANY_RULE_IDS)[number];

// The project value the app fills from Defaults (app/src/lib/defaults/check-values.ts).
export const COMPANY_RULES_PROJECT_KEY = 'company_rules';
export type CompanyRuleSettings = {
  // Each rule's switch; a rule not named is on (Q-0913: on by default).
  on?: Readonly<Partial<Record<string, boolean>>>;
  // C-03, C-04: "dishwasher and disposal may share a circuit".
  dwDisposalShared?: boolean;
  // C-06: the spare panel spaces to keep after new circuits.
  spareSpaces?: number | null;
  // C-05: S15d's Voltage-drop warning threshold (%); null is Not set.
  voltageDropWarning?: number | null;
  // C-08: S15d's Device height notes default (the profile).
  deviceHeightNotes?: boolean;
};

// The registry defaults (app/src/lib/defaults/registry.ts holds the same numbers; the app slot test compares them).
export const COMPANY_SPARE_SPACES_DEFAULT = 2;
export const COMPANY_DW_DISPOSAL_SHARED_DEFAULT = false;

// What a Needs-a-value line names (shown as "{need} not set in Defaults").
export const COMPANY_RULE_NEED = { voltageDropWarning: 'Voltage-drop warning' } as const;

export function companyRuleSettings(ctx: Pick<RuleContext, 'project'>): CompanyRuleSettings {
  const v = ctx.project[COMPANY_RULES_PROJECT_KEY];
  return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as CompanyRuleSettings) : {};
}

/** Whether a company rule is switched on (a rule the settings do not name is on). */
export const companyRuleOn = (ctx: Pick<RuleContext, 'project'>, id: string): boolean =>
  companyRuleSettings(ctx).on?.[id] !== false;

const pass: RuleOutcome = { status: 'pass' };
const fail = (values: Record<string, string | number | boolean>): RuleOutcome => ({ status: 'fail', values });

// ---------------------------------------------------------------------------------------------------------------
// Appliances, points and circuits.

const isElectricPoint = (o: ModelObject): o is UtilityPoint =>
  o.type === 'utility_point' && o.data.attributes.kind === 'electric';
const isFixture = (o: ModelObject): o is Fixture => o.type === 'fixture';
const fixtureKind = (o: ModelObject): string | null => (isFixture(o) ? o.data.attributes.kind : null);

/** The live electric points that serve an object. */
export function pointsServing(model: ModelDocument, o: ModelObject): UtilityPoint[] {
  return model.objects.filter(
    (u): u is UtilityPoint =>
      isElectricPoint(u) &&
      live(u) &&
      u.data.attributes.servesObjectId !== null &&
      sameId(u.data.attributes.servesObjectId, o.id),
  );
}

const circuitById = (model: ModelDocument, id: string | null | undefined): Circuit | null =>
  id === null || id === undefined
    ? null
    : (model.objects.find((c): c is Circuit => c.type === 'circuit' && sameId(c.id, id)) ?? null);

/** The circuits an appliance is on: those its electric points name, once each. */
export function applianceCircuits(model: ModelDocument, o: ModelObject): Circuit[] {
  const out: Circuit[] = [];
  for (const p of pointsServing(model, o)) {
    const c = circuitById(model, p.data.attributes.circuit);
    if (c !== null && live(c) && !out.some((x) => sameId(x.id, c.id))) out.push(c);
  }
  return out;
}

// One load on a circuit: a device, or an electric point and what it serves (null: nothing drawn).
type Load = { kind: 'device'; device: Device } | { kind: 'point'; point: UtilityPoint; serves: ModelObject | null };

/** A circuit's loads: its live devices other than switches, and its live electric points. */
export function circuitLoads(model: ModelDocument, c: Circuit): Load[] {
  const out: Load[] = [];
  for (const o of model.objects) {
    if (!live(o)) continue;
    if (o.type === 'device') {
      if (!isSwitch(o as ModelObject) && o.data.attributes.circuit != null && sameId(o.data.attributes.circuit, c.id))
        out.push({ kind: 'device', device: o });
    } else if (isElectricPoint(o) && o.data.attributes.circuit != null && sameId(o.data.attributes.circuit, c.id)) {
      const id = o.data.attributes.servesObjectId;
      const serves = id === null ? null : (model.objects.find((x) => sameId(x.id, id) && live(x)) ?? null);
      out.push({ kind: 'point', point: o, serves });
    }
  }
  return out;
}

/**
 * The first circuit of the appliance that carries a load other than the appliance itself and those `allowed` lets
 * share, or null when every circuit it is on is its own.
 */
function sharedCircuit(model: ModelDocument, f: ModelObject, allowed: (served: ModelObject) => boolean): Circuit | null {
  for (const c of applianceCircuits(model, f)) {
    const others = circuitLoads(model, c).filter(
      (l) => !(l.kind === 'point' && l.serves !== null && sameId(l.serves.id, f.id)),
    );
    if (others.some((l) => !(l.kind === 'point' && l.serves !== null && allowed(l.serves)))) return c;
  }
  return null;
}

const circuitLabel = (c: Circuit): string => c.data.attributes.name.trim() || String(c.data.attributes.space);

const none = (): boolean => false;
const dedicated =
  (allowed: (ctx: RuleContext) => (served: ModelObject) => boolean) =>
  (o: ModelObject, ctx: RuleContext): RuleOutcome => {
    const c = sharedCircuit(ctx.model, o, allowed(ctx));
    return c === null ? pass : fail({ circuit: circuitLabel(c) });
  };
const shareSettingOn = (ctx: RuleContext): boolean =>
  companyRuleSettings(ctx).dwDisposalShared ?? COMPANY_DW_DISPOSAL_SHARED_DEFAULT;
const kindIs = (kind: string) => (o: ModelObject) => fixtureKind(o) === kind;

// C-02: only a built-in or over-range microwave; a countertop or drawer microwave, or one whose mount is not given,
// is not checked (vault/build/assumptions/EZD-2034.md).
const FIXED_MICROWAVE_MOUNTS: ReadonlySet<string> = new Set(['built_in', 'over_range']);
const isFixedMicrowave = (o: ModelObject): boolean =>
  isFixture(o) && o.data.attributes.kind === 'microwave' && FIXED_MICROWAVE_MOUNTS.has(o.data.attributes.mount ?? '');

// ---------------------------------------------------------------------------------------------------------------
// C-05 to C-10.

// C-05: a branch circuit's drop (EZD-610, the 09b formula NE4-135 uses) above the Defaults threshold. A circuit whose
// drop cannot be worked out (no wire or run length) is not checked; the threshold Not set asks for it.
const circuitWithDrop = (o: ModelObject, ctx: RuleContext): boolean =>
  o.type === 'circuit' && live(o) && o.data.attributes.runLength != null && branchDropPercent(ctx.model, o) !== null;
function voltageDropOver(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const threshold = companyRuleSettings(ctx).voltageDropWarning ?? null;
  if (threshold === null) return { status: 'missing', need: COMPANY_RULE_NEED.voltageDropWarning };
  const percent = branchDropPercent(ctx.model, o as Circuit) as number;
  return percent > threshold ? fail({ percent: Math.round(percent * 10) / 10, threshold }) : pass;
}

// C-06: the panel's open spaces (as the EZD-609 schedule counts them: spaces 1 to the panel's spaces that no circuit
// takes, a 2-pole circuit taking its space and the one two below it) after the new circuits. A panel whose spaces are
// Not set is NE3-167's to ask for, so it is not checked here.
function panelCircuits(model: ModelDocument, p: Panel): Circuit[] {
  return model.objects.filter(
    (c): c is Circuit => c.type === 'circuit' && live(c) && sameId(c.data.attributes.panel, p.id),
  );
}
export function spacesLeft(model: ModelDocument, p: Panel): number | null {
  const spaces = p.data.attributes.spaces;
  if (spaces === null) return null;
  const taken = new Set<number>();
  for (const c of panelCircuits(model, p)) {
    taken.add(c.data.attributes.space);
    if (c.data.attributes.poles === 2) taken.add(c.data.attributes.space + 2);
  }
  let left = 0;
  for (let s = 1; s <= spaces; s++) if (!taken.has(s)) left++;
  return left;
}
const panelWithNewCircuits = (o: ModelObject, ctx: RuleContext): boolean =>
  o.type === 'panel' &&
  live(o) &&
  o.data.attributes.spaces !== null &&
  (isNew(o) || panelCircuits(ctx.model, o).some(isNew));
function sparesKept(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const spare = companyRuleSettings(ctx).spareSpaces ?? COMPANY_SPARE_SPACES_DEFAULT;
  const left = spacesLeft(ctx.model, o as Panel) as number;
  return left < spare ? fail({ left, spare }) : pass;
}

// C-08: a device whose height note is on while the Defaults Device height notes (the profile) is off.
const deviceWithNote = (o: ModelObject): boolean => o.type === 'device' && live(o) && o.data.attributes.heightNote === true;
const heightNoteAllowed = (_o: ModelObject, ctx: RuleContext): RuleOutcome =>
  companyRuleSettings(ctx).deviceHeightNotes === true ? pass : fail({ measure: 'height_note' });

// C-10: a New device that takes power and a New appliance (a fixture an electric point serves) with no circuit.
// Switches (on a switch leg), the disconnect (on its appliance's circuit) and the low-voltage kinds take no branch
// circuit of their own and are not checked.
export const CIRCUIT_DEVICE_KINDS: ReadonlySet<string> = new Set([
  'smoke_detector',
  'co_detector',
  'smoke_co_detector',
  'recessed_light',
  'ceiling_fan',
  'receptacle_duplex',
  'receptacle_240v',
  // EZD-2243: the dedicated receptacle an appliance creates and the floor receptacle take power from a circuit too.
  'receptacle_dedicated',
  'receptacle_floor',
  'ev_charger',
]);
const needsCircuit = (o: ModelObject, ctx: RuleContext): boolean => {
  if (!live(o) || !isNew(o)) return false;
  if (o.type === 'device') return CIRCUIT_DEVICE_KINDS.has(o.data.attributes.kind);
  return isFixture(o) && pointsServing(ctx.model, o).length > 0;
};
function onACircuit(o: ModelObject, ctx: RuleContext): RuleOutcome {
  if (o.type === 'device') return circuitOf(ctx.model, o) === null ? fail({ measure: 'no_circuit' }) : pass;
  return applianceCircuits(ctx.model, o).length === 0 ? fail({ measure: 'no_circuit' }) : pass;
}

// ---------------------------------------------------------------------------------------------------------------
// The rules.

export type CompanyRuleSpec = Pick<CodeRule, 'id' | 'appliesTo' | 'test'> &
  Partial<Pick<CodeRule, 'trigger'>> & { when: NonNullable<CodeRule['when']> };

/** A company rule: Automatic, no code section or link, and run only while its Defaults switch is on. */
export function companyRule(s: CompanyRuleSpec): CodeRule {
  return {
    id: s.id,
    code: COMPANY_CODE,
    type: 'automatic',
    trigger: s.trigger ?? 'new_work',
    sections: {},
    url: null,
    appliesTo: s.appliesTo,
    when: (o, ctx) => companyRuleOn(ctx, s.id) && s.when(o, ctx),
    test: s.test,
  };
}

const FIXTURE: readonly ObjectType[] = ['fixture'];
const liveKind = (kind: string) => (o: ModelObject) => live(o) && kindIs(kind)(o);

export const COMPANY_RULES: readonly CodeRule[] = [
  // C-01 Dedicated refrigerator circuit.
  companyRule({ id: 'C-01', appliesTo: FIXTURE, when: liveKind('refrigerator'), test: dedicated(() => none) }),
  // C-02 Dedicated microwave circuit (built-in or over-range).
  companyRule({ id: 'C-02', appliesTo: FIXTURE, when: (o) => live(o) && isFixedMicrowave(o), test: dedicated(() => none) }),
  // C-03 Dedicated dishwasher circuit: the disposal may share it when the Defaults setting allows.
  companyRule({
    id: 'C-03',
    appliesTo: FIXTURE,
    when: liveKind('dishwasher'),
    test: dedicated((ctx) => (shareSettingOn(ctx) ? kindIs('disposal') : none)),
  }),
  // C-04 Dedicated disposal circuit: the dishwasher may share it when the Defaults setting allows.
  companyRule({
    id: 'C-04',
    appliesTo: FIXTURE,
    when: liveKind('disposal'),
    test: dedicated((ctx) => (shareSettingOn(ctx) ? kindIs('dishwasher') : none)),
  }),
  // C-05 Voltage drop threshold.
  companyRule({ id: 'C-05', appliesTo: ['circuit'], when: circuitWithDrop, test: voltageDropOver }),
  // C-06 Panel spaces left; a panel in the work is reported as other whole-panel checks are (warning once anything is
  // altered).
  companyRule({
    id: 'C-06',
    appliesTo: ['panel'],
    trigger: 'whole_dwelling',
    when: panelWithNewCircuits,
    test: sparesKept,
  }),
  // C-08 Device height notes.
  companyRule({ id: 'C-08', appliesTo: ['device'], when: deviceWithNote, test: heightNoteAllowed }),
  // C-10 Fixture not on a circuit.
  companyRule({ id: 'C-10', appliesTo: ['device', 'fixture'], when: needsCircuit, test: onACircuit }),
];
