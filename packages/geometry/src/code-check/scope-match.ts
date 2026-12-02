// EZD-641 (Q-0180 "Scope and drawings must agree both ways"; Q-0764; Q-0779; AC-EZD-641-1..3; vault/build/
// assumptions/EZD-641.md): the scope of work match check. It compares the project's ticked scope boxes (Electrical,
// Plumbing, Mechanical, Reflected ceiling plan; project.scope_trades, EZD-739) with the work drawn, both ways. A
// mismatch is a warning that can be accepted with a note. The scope text is never read.
//
// - A trade is drawn when the model holds at least one New or Demo object of that trade; existing objects that are
//   not altered do not count (Settled "Drawn for a trade").
//   electrical: devices, circuits, panels. plumbing: plumbing fixtures, water or drain utility points, tile
//   showers. mechanical: HVAC objects and duct runs. rcp (Settled "What counts as ceiling work"): beams, lights,
//   fans, detectors, speakers, soffits, trays, coffers, crowns, ACT grids, ceiling HVAC and access panels.
// - None ticked and nothing drawn gives no result (Settled "Empty scope of work").
// - A result is about the project, not one object: `objectType` is 'project' and `objectId` the project's id, so
//   an acceptance is kept by rule and project and carries to the next run while the mismatch stands.
import type { ModelDocument, ModelObject } from '../schema';
import { isCeilingHvac } from '../schema';
import type { CheckResult } from './engine';

export const SCOPE_MATCH_TRADES = ['electrical', 'plumbing', 'mechanical', 'rcp'] as const;
export type ScopeMatchTrade = (typeof SCOPE_MATCH_TRADES)[number];

// One rule per trade and direction, so each mismatch is accepted on its own.
export const SCOPE_MATCH_RULE_IDS: Readonly<
  Record<ScopeMatchTrade, { tickedNotDrawn: string; drawnNotTicked: string }>
> = {
  electrical: { tickedNotDrawn: 'SW-001', drawnNotTicked: 'SW-002' },
  plumbing: { tickedNotDrawn: 'SW-003', drawnNotTicked: 'SW-004' },
  mechanical: { tickedNotDrawn: 'SW-005', drawnNotTicked: 'SW-006' },
  rcp: { tickedNotDrawn: 'SW-007', drawnNotTicked: 'SW-008' },
};

const PLUMBING_FIXTURE_KINDS: ReadonlySet<string> = new Set([
  'toilet',
  'lavatory',
  'tub',
  'shower_prefab',
  'sink',
  'dishwasher',
  'disposal',
  'washer',
  'water_heater',
  'shower_head',
  'shower_handle',
]);

const CEILING_DEVICE_KINDS: ReadonlySet<string> = new Set([
  'recessed_light',
  'ceiling_fan',
  'smoke_detector',
  'co_detector',
  'smoke_co_detector',
  'speaker',
]);

function isWork(object: ModelObject): boolean {
  const status = (object.data as { status?: unknown } | null)?.status;
  return status === 'new' || status === 'demo';
}

/** The trades an object belongs to (a ceiling light is electrical and ceiling work). */
export function scopeTradesOfObject(object: ModelObject): ScopeMatchTrade[] {
  switch (object.type) {
    case 'device':
      return CEILING_DEVICE_KINDS.has(object.data.attributes.kind) ? ['electrical', 'rcp'] : ['electrical'];
    case 'circuit':
    case 'panel':
      return ['electrical'];
    case 'fixture':
      return PLUMBING_FIXTURE_KINDS.has(object.data.attributes.kind) ? ['plumbing'] : [];
    case 'utility_point':
      return object.data.attributes.kind === 'water' || object.data.attributes.kind === 'drain'
        ? ['plumbing']
        : [];
    case 'tile_shower':
      return ['plumbing'];
    case 'hvac':
      return isCeilingHvac(object.data) ? ['mechanical', 'rcp'] : ['mechanical'];
    case 'duct_run':
      return ['mechanical'];
    case 'beam':
    case 'soffit':
    case 'ceiling_shape':
    case 'act_grid':
    case 'access':
      return ['rcp'];
    default:
      return [];
  }
}

/** Which trades have work drawn: at least one New or Demo object of the trade. */
export function drawnScopeTrades(model: ModelDocument): Record<ScopeMatchTrade, boolean> {
  const drawn = { electrical: false, plumbing: false, mechanical: false, rcp: false };
  for (const object of model.objects) {
    if (!isWork(object)) continue;
    for (const trade of scopeTradesOfObject(object)) drawn[trade] = true;
  }
  return drawn;
}

export type ScopeMatchInput = {
  model: ModelDocument;
  projectId: string;
  edition: string;
  // The ticked scope boxes (project.scope_trades); values that are not one of the four are ignored.
  ticked: readonly string[];
};

/** The scope of work mismatches, in the order of the boxes; empty when ticked and drawn agree. */
export function scopeMatchResults(input: ScopeMatchInput): CheckResult[] {
  const drawn = drawnScopeTrades(input.model);
  const results: CheckResult[] = [];
  for (const trade of SCOPE_MATCH_TRADES) {
    const ticked = input.ticked.includes(trade);
    if (ticked === drawn[trade]) continue;
    const ids = SCOPE_MATCH_RULE_IDS[trade];
    results.push({
      ruleId: ticked ? ids.tickedNotDrawn : ids.drawnNotTicked,
      code: 'company',
      edition: input.edition,
      section: null,
      url: null,
      type: 'automatic',
      status: 'fail',
      severity: 'warning',
      objectId: input.projectId,
      objectType: 'project',
      values: { trade, ticked, drawn: drawn[trade] },
      // Not a code rule: there is no code text for a licensed person to verify (R19 covers code rules).
      unverified: false,
    });
  }
  return results;
}
