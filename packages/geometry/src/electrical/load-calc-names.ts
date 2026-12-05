// EZD-1602 (11 rule 7; CLAUDE.md rule 11 "heavy libraries ... stay out of first loads"): the load calc's lists of
// names that the object schema reads (schema/electrical.ts), apart from the calc itself (load-calc.ts,
// load-calc-cases.ts, which give them out again under the same names). The schema is in the editor's first load;
// read from here, it no longer brings the calc with it. Pure TypeScript: no DOM, no Node API.

/** 09a "Inputs": the kinds of load the standard method places on its lines. */
export const LOAD_CALC_KINDS = [
  'fixed_appliance',
  'dryer',
  'range',
  'heating',
  'cooling',
  'ev_charger',
  'other',
] as const;

export const LOAD_CALC_METHODS = ['standard', 'optional'] as const;

/** S06 "Load calc case select", in its order. */
export const LOAD_CALC_CASES = [
  'circuits_added',
  'service_upgrade',
  'subpanel_feeder',
  'large_add',
  'like_for_like',
] as const;
