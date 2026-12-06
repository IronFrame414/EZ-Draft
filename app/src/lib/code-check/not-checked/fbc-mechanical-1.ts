// EZD-624 slot · Code rules: Mechanical (1 of 2): its not-checked rule ids, the rules it registers that never run
// because the model cannot draw their object yet or their Reminder's trigger is not in the model. The Check list names
// them in its closing "not checked" lines. ./index.ts already collects this file (EZD-2063); it imports no rules, so the
// results panel stays light.
// EZD-624 (EZD-616 Settled "Reminder triggers" and "Rules on things the model cannot draw"): under-floor appliances
// (M-010), oil-fired furnaces (M-025), electric baseboard, radiant and duct heaters (M-026 to M-028), oil wall furnaces
// and room heaters (M-029, M-030), down-flow units with no secondary drain (M-033), condensate pumps (M-037), refrigerant
// piping near the roof deck (M-039), fireplace stoves (M-043) and dryer booster fans (M-052) are not in the model.
// EZD-657 (Q-0789): M-025, M-029, M-030 and M-043 run on the oil furnace, oil wall furnace, wood or pellet stove and
// fireplace stove, so they leave this list.
import type { NotCheckedSlot } from './slot';

export const NOT_CHECKED: NotCheckedSlot = {
  ticket: 'EZD-624',
  ruleIds: ['M-010', 'M-026', 'M-027', 'M-028', 'M-033', 'M-037', 'M-039', 'M-052'],
};
