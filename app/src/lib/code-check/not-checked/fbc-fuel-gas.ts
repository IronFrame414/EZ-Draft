// EZD-626 slot · Code rules: Fuel gas (1 of 1): its not-checked rule ids, the rules it registers that never run
// because the model cannot draw their object yet or their Reminder's trigger is not in the model. The Check list names
// them in its closing "not checked" lines. ./index.ts already collects this file (EZD-2063); it imports no rules, so the
// results panel stays light.
// EZD-626 (EZD-616 Settled "Reminder triggers" and "Rules on things the model cannot draw"; vault/build/assumptions/
// EZD-626.md): outdoor and wind-exposed gas equipment (G-002, G-010, G-023), condensing appliances (G-004, G-068),
// unvented heaters (G-007, G-086, G-087), mechanical combustion air and its ducts (G-017, G-019), furnaces (G-026,
// G-083, G-084), copper gas tubing (G-031), LP tanks (G-032), piping in slabs and underground (G-039, G-040, G-042),
// fireplaces and gas logs (G-050, G-059, G-070 to G-072), manifolds (G-051), regulators (G-052), rigid-pipe
// connections (G-056), fixture vent terminals (G-063, G-067), Type B roof vents (G-066), wall furnaces (G-073), saunas
// (G-082), unit heaters (G-085), gas lights (G-092), infrared heaters (G-093) and outdoor fire features (G-094).
// EZD-654 (Q-0789): G-050, G-059, G-070, G-071 and G-072 run on a New gas log or vented gas fireplace, so they leave this
// list.
// EZD-651 (Q-0789): G-082 runs on a New gas-fired sauna heater, so it leaves this list.
// EZD-656 (Q-0789): G-004, G-007, G-026, G-067, G-073, G-083 to G-087 and G-093 run on the gas furnaces and heaters,
// so they leave this list.
// EZD-658 (Q-0789): G-002, G-010 and G-023 run on a New gas-fuelled outdoor standby generator, so they leave this list.
// EZD-662 (Q-0789): G-052 runs on a New gas pressure regulator, so it leaves this list.
import type { NotCheckedSlot } from './slot';

export const NOT_CHECKED: NotCheckedSlot = {
  ticket: 'EZD-626',
  ruleIds: [
    'G-017', 'G-019', 'G-031', 'G-032', 'G-039', 'G-040', 'G-042', 'G-051', 'G-056', 'G-063', 'G-066', 'G-068', 'G-092', 'G-094',
  ],
};
