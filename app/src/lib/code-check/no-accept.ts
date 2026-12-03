// EZD-621 (vault/build/assumptions/EZD-621.md Settled row 1; Q-0704: "The phase 23 issue checklist and RC-015 read this
// object and never store a second acceptance"): catalog rules whose warning is never accepted with a note. RC-015 clears
// only when its engineer note has "Engineer letter on file" ticked (Q-0708). Kept apart from the rules, so the results
// panel loads only this list.
export const NO_ACCEPT_RULE_IDS: ReadonlySet<string> = new Set(['RC-015']);

/** True when Accept with note may be offered or stored for the rule. */
export const acceptAllowed = (ruleId: string): boolean => !NO_ACCEPT_RULE_IDS.has(ruleId);
