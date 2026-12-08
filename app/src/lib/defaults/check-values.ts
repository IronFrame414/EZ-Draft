// EZD-228 (09e "Bath clearance checks ... with values set by the owner under Defaults and checked by Check"): the
// project values the code check engine reads from Defaults. Bath clearances are the effective `bath_clearances` row
// (the company value, else the registry default: the code minimums, 09d:34). Browser and server. EZD-612 adds the
// fan blade clearance.
import { BATH_CLEARANCES_PROJECT_KEY } from '@ezdraft/geometry/checks';
import {
  COMPANY_RULES_PROJECT_KEY,
  type CompanyRuleSettings,
} from '@ezdraft/geometry/code-check/rules/company-rules';
import { FAN_CLEARANCE_PROJECT_KEY } from '../code-check/ceiling-rules';
import { COMPANY_RULE_IDS, companyRuleKey } from './registry';
import { effectiveDefaults, type StoredDefaults } from './values';

export function codeCheckDefaults(
  stored: StoredDefaults | null | undefined,
  project?: StoredDefaults | null,
): Record<string, unknown> {
  const eff = effectiveDefaults(stored, project);
  const bath = eff.bath_clearances;
  const out: Record<string, unknown> =
    bath === null || bath === undefined ? {} : { [BATH_CLEARANCES_PROJECT_KEY]: bath };
  // EZD-612: the fan blade clearance (inches) for FC-001; Not set leaves it out (cannot-check).
  const fan = eff.fan_blade_clearance;
  if (typeof fan === 'number') out[FAN_CLEARANCE_PROJECT_KEY] = fan;
  // EZD-2034 (Q-0913): the company rules' switches and the values they read (C-05 the Voltage-drop warning, C-08 the
  // Device height notes default).
  const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const company: CompanyRuleSettings = {
    on: Object.fromEntries(COMPANY_RULE_IDS.map((id) => [id, eff[companyRuleKey(id)] !== false])),
    dwDisposalShared: eff.company_rule_dw_disposal_shared === true,
    spareSpaces: num(eff.company_rule_spare_spaces),
    voltageDropWarning: num(eff.voltage_drop_warning),
    deviceHeightNotes: eff.device_height_notes === true,
  };
  out[COMPANY_RULES_PROJECT_KEY] = company;
  return out;
}
