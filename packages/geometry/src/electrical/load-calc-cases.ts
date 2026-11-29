// EZD-615 (09a "Load calculation: the five cases"; S06 Controls "Optional method toggle ... Available for every case",
// "Load calc case select"; S06 Decisions 10, 11; 09r; Q-0761; vault/build/assumptions/EZD-615.md): the five load calc
// cases on top of the two methods. Each case takes the method as an input (the toggle), so a fixture never depends on
// the toggle's default. Pass/fail and size picks compare exact VA (09r "Rounding (all methods)"): a size holds when
// total VA ≤ size × 240. Pure TypeScript: no DOM, no Node API.
import {
  LOAD_CALC_VOLTS,
  optionalLoadCalc,
  standardLoadCalc,
  type LoadCalcError,
  type LoadCalcInput,
  type LoadCalcResult,
  type NecEdition,
} from './load-calc';

export const LOAD_CALC_METHODS = ['standard', 'optional'] as const;
export type LoadCalcMethod = (typeof LOAD_CALC_METHODS)[number];

/** S06 "Load calc case select", in its order. */
export const LOAD_CALC_CASES = [
  'circuits_added',
  'service_upgrade',
  'subpanel_feeder',
  'large_add',
  'like_for_like',
] as const;
export type LoadCalcCase = (typeof LOAD_CALC_CASES)[number];

/** 09a case 2: the standard service sizes. */
export const SERVICE_SIZES = [100, 125, 150, 200, 225, 300, 400] as const;

/** 09r case 3, NE3-003: Table 240.6(A) up to 400 A; the 2020 list has no 10 A. */
const BREAKERS_2023 = [
  10, 15, 20, 25, 30, 35, 40, 45, 50, 60, 70, 80, 90, 100, 110, 125, 150, 175, 200, 225, 250, 300,
  350, 400,
] as const;
export function breakerSizes(edition: NecEdition = 'nec2023'): readonly number[] {
  return edition === 'nec2020' ? BREAKERS_2023.filter((a) => a !== 10) : BREAKERS_2023;
}

/** The smallest size with total VA ≤ size × 240; null when none in the list holds it. */
export function nextSize(totalVa: number, sizes: readonly number[]): number | null {
  for (const s of sizes) if (totalVa <= s * LOAD_CALC_VOLTS) return s;
  return null;
}

/** Breaker spaces a circuit takes: 1-pole 1, 2-pole 2 (Settled EZD-615). */
export const spacesOf = (circuits: readonly { poles: 1 | 2 }[]): number =>
  circuits.reduce((a, c) => a + c.poles, 0);

/** 09a case 5's statement. */
export const NO_CHANGE_TEXT = 'No change in load; service unchanged';

export type LoadCalcFor = (input: LoadCalcInput, method: LoadCalcMethod) => LoadCalcResult;

/** The calc by the toggle: Off the standard method, On the optional method (220.83). */
export const loadCalcBy: LoadCalcFor = (input, method) =>
  method === 'optional' ? optionalLoadCalc(input) : standardLoadCalc(input);

export type CaseInputName = 'service_size' | 'open_spaces' | 'panel_spaces';

export type CaseError = LoadCalcError | { code: 'missing_case_input'; input: CaseInputName };

type Calc = Extract<LoadCalcResult, { ok: true }>;

export type LoadCalcCaseResult =
  | { ok: false; case: LoadCalcCase; errors: readonly CaseError[] }
  | {
      ok: true;
      case: 'circuits_added';
      calc: Calc;
      ampsPass: boolean;
      spaces: { open: number; needed: number; pass: boolean };
      pass: boolean;
    }
  | { ok: true; case: 'service_upgrade'; calc: Calc; nextServiceAmps: number | null }
  | { ok: true; case: 'subpanel_feeder'; calc: Calc; breakerAmps: number | null }
  | { ok: true; case: 'large_add'; calc: Calc; pass: boolean }
  | {
      ok: true;
      case: 'like_for_like';
      text: typeof NO_CHANGE_TEXT;
      spaces: { open: number; needed: number; pass: boolean };
      pass: boolean;
    };

export type LoadCalcCaseInput = {
  case: LoadCalcCase;
  method: LoadCalcMethod;
  /** The loads of the case: the dwelling (cases 1, 2, 4; case 1 with its new circuits), the subpanel's (case 3). */
  calc: LoadCalcInput;
  /** Case 1: the new circuits' poles. */
  newCircuits?: readonly { poles: 1 | 2 }[];
  /** Case 1: the existing panel's open spaces; case 5: the new panel's spaces. Null: not entered. */
  spaces?: number | null;
  /** Case 5: the existing circuits moved to the new panel. */
  existingCircuits?: readonly { poles: 1 | 2 }[];
};

/** One case worked out (09a "the five cases"). */
export function loadCalcCase(input: LoadCalcCaseInput): LoadCalcCaseResult {
  const k = input.case;
  if (k === 'like_for_like') {
    // No load calculation; the new panel's spaces against the existing circuits' spaces.
    if (input.spaces === null || input.spaces === undefined)
      return {
        ok: false,
        case: k,
        errors: [{ code: 'missing_case_input', input: 'panel_spaces' }],
      };
    const needed = spacesOf(input.existingCircuits ?? []);
    const pass = input.spaces >= needed;
    return {
      ok: true,
      case: k,
      text: NO_CHANGE_TEXT,
      spaces: { open: input.spaces, needed, pass },
      pass,
    };
  }
  const missing: CaseError[] = [];
  const needsService = k === 'circuits_added' || k === 'large_add';
  if (needsService && (input.calc.serviceAmps === null || input.calc.serviceAmps <= 0))
    missing.push({ code: 'missing_case_input', input: 'service_size' });
  if (k === 'circuits_added' && (input.spaces === null || input.spaces === undefined))
    missing.push({ code: 'missing_case_input', input: 'open_spaces' });
  const r = loadCalcBy(input.calc, input.method);
  if (!r.ok || missing.length > 0)
    return { ok: false, case: k, errors: [...(r.ok ? [] : r.errors), ...missing] };
  const service = input.calc.serviceAmps as number;
  const ampsPass = r.totalVa <= service * LOAD_CALC_VOLTS;
  switch (k) {
    case 'circuits_added': {
      const open = input.spaces as number;
      const needed = spacesOf(input.newCircuits ?? []);
      const spaces = { open, needed, pass: open >= needed };
      return { ok: true, case: k, calc: r, ampsPass, spaces, pass: ampsPass && spaces.pass };
    }
    case 'service_upgrade':
      return { ok: true, case: k, calc: r, nextServiceAmps: nextSize(r.totalVa, SERVICE_SIZES) };
    case 'subpanel_feeder':
      return {
        ok: true,
        case: k,
        calc: r,
        breakerAmps: nextSize(r.totalVa, breakerSizes(input.calc.edition)),
      };
    case 'large_add':
      return { ok: true, case: k, calc: r, pass: ampsPass };
  }
}
