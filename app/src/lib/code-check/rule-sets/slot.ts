// EZD-2061 (09c Code check engine: "a new code or edition is added as data plus check functions without touching the
// engine"): the shape of a code rule ticket's rule set slot. Each slot file in this folder exports one, ./index.ts
// lists them all and ../registry.ts registers them, so a rule ticket edits only its own slot. Browser and server.
import type { CodeRule, RuleSet } from '@ezdraft/geometry';
import type { CodeEdition } from '../../code-edition/editions';

export type RuleSetSlot = {
  // The ticket that fills the slot, and the code and part of its title (vault/tickets/tickets.json).
  ticket: string;
  code: string;
  part: string;
  // The slot's rule sets for the editions given; [] until its ticket fills it.
  ruleSets: (editions: readonly CodeEdition[]) => RuleSet[];
};

export const defineRuleSetSlot = (slot: RuleSetSlot): RuleSetSlot => slot;

/**
 * One rule set per edition and per code volume of the rules given (the engine takes a set's rules only under its
 * own code); none when there are no rules, so an empty slot adds nothing. A slot whose rules differ by edition
 * returns its own sets instead.
 */
export function slotRuleSets(editions: readonly CodeEdition[], rules: readonly CodeRule[]): RuleSet[] {
  if (rules.length === 0) return [];
  const codes = [...new Set(rules.map((r) => r.code))];
  return editions.flatMap((edition) =>
    codes.map((code) => ({ code, edition, rules: rules.filter((r) => r.code === code) })),
  );
}
